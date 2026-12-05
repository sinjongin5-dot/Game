/**
 * 런 상태와 규칙 (순수 로직: 렌더링/DOM 의존 없음 → Node 시뮬레이터에서도 그대로 돈다).
 *
 * 모든 무작위는 「런 시드 + 노드 위치」에서 파생한 RNG를 쓴다. 그래서
 *  - 같은 시드로 같은 길을 가면 같은 적·보상·상점·이벤트 결과가 나오고
 *  - 저장/불러오기를 몇 번 해도 결과가 바뀌지 않는다 (세이브 스컴 방지).
 *
 * 화면 전환은 RunState.pending 하나로 표현한다. 세이브 파일에도 그대로 저장되므로
 * 어느 화면에서 종료해도 이어하기가 같은 화면에서 재개된다.
 */
import { Rng, formatSeed } from '../core/rng';
import { generateActMap, nextNodes, nodeAt, BOSS_ROW, MAP_ROWS, type ActMap, type MapNode } from './map';
import { getCharacter } from '../data/characters';
import { encounterPool, getEnemyDef, type EncounterKind, type EnemyDef } from '../data/enemies';
import { RELICS, getRelic, relicMods, type RelicRarity } from '../data/relics';
import { EVENTS, getEvent, type EventChoice, type Outcome } from '../data/events';
import { rollCardRewards, type RewardTier } from '../data/rewards';
import { getCardDef } from '../data/cards';
import type { Rarity } from '../engine/types';

export const ACTS = 3;
export const STARTING_GOLD = 99;
export const STARTING_BLANKS = 1;
/** 덱 최소 장수 (제거 불가 기준) */
export const MIN_DECK = 5;
/** 막을 넘어갈 때 회복하는 비율 (잃은 LP 기준) */
export const ACT_HEAL = 1;
export const REST_HEAL = 0.3;
export const REST_SHARDS = 2;
export const BLANK_PRICE = 90;
/** 듀얼 승리 후 그 듀얼에서 잃은 LP 중 회복하는 비율 (응급 정비) */
export const POST_DUEL_RECOVER = 0.5;

// ───────────────────────── 타입 ─────────────────────────

export type RewardItem =
  | { t: 'gold'; n: number; taken?: boolean }
  | { t: 'cards'; ids: string[]; taken?: boolean }
  | { t: 'shards'; n: number; taken?: boolean }
  | { t: 'blanks'; n: number; taken?: boolean }
  | { t: 'relic'; id: string; taken?: boolean }
  | { t: 'relicChoice'; ids: string[]; taken?: boolean };

export interface ShopItem {
  kind: 'card' | 'relic' | 'blank';
  id: string;
  price: number;
  sold: boolean;
  /** 특가 표시 */
  sale?: boolean;
}

export type Followup = { f: 'remove'; n: number } | { f: 'duplicate' } | { f: 'cardReward'; tier: 'normal' | 'elite' | 'boss' } | { f: 'fight'; tier: 'normal' | 'elite' };

export interface EventPending {
  k: 'event';
  id: string;
  /** 선택 결과 (null이면 아직 선택 전) */
  result: { choice: number; text: string; changes: string[] } | null;
  queue: Followup[];
}

export type BattleTier = EncounterKind;

export interface BattlePending {
  k: 'battle';
  tier: BattleTier;
  enemyId: string;
  enemyLp: number;
  /** 전투 RNG 키 (Battle floor 로 쓰인다) */
  floorKey: number;
  /** 보상 RNG 키 */
  key: string;
  /** 승리 후 보상을 받고 돌아갈 화면 (이벤트 듀얼) */
  resume?: EventPending;
}

export interface RewardPending {
  k: 'reward';
  title: string;
  items: RewardItem[];
  /** 모두 받은 뒤: 지도 / 막 클리어 / 이벤트로 복귀 */
  next: 'map' | 'actClear' | 'event';
  resume?: EventPending;
}

export type Pending =
  | { k: 'map' }
  | BattlePending
  | RewardPending
  | { k: 'shop'; items: ShopItem[]; removalUsed: boolean }
  | { k: 'rest'; done: boolean; choice?: 'heal' | 'shards' | 'remove' }
  | EventPending
  | { k: 'treasure'; relicId: string | null; gold: number; opened: boolean }
  | { k: 'workshop' }
  | { k: 'over'; victory: boolean; killedBy?: string };

export interface RunStats {
  floors: number;
  battles: number;
  elites: number;
  rivals: number;
  bosses: number;
  events: number;
  goldEarned: number;
  goldSpent: number;
  cardsAdded: number;
  cardsRemoved: number;
  relics: number;
  damageTaken: number;
  turns: number;
}

export interface RunState {
  seed: string;
  characterId: string;
  act: number;
  map: ActMap;
  /** 현재 노드 (막 시작 시 null) */
  pos: { row: number; col: number } | null;
  /** 이번 막에서 지나온 노드 */
  path: { row: number; col: number }[];
  /** 런 전체에서 지나온 노드 수 */
  floor: number;
  lp: number;
  maxLp: number;
  gold: number;
  blanks: number;
  shards: number;
  deck: string[];
  relics: string[];
  /** 카드샵 카드 제거 횟수 (가격 상승) */
  removals: number;
  eventsSeen: string[];
  lastEnemy: string | null;
  stats: RunStats;
  pending: Pending;
  startedAt: number;
  /** 플레이 시간 (ms, 저장 시 누적) */
  playMs: number;
}

// ───────────────────────── 생성 ─────────────────────────

export function newRun(seed: string, characterId = 'inscriber'): RunState {
  const ch = getCharacter(characterId);
  const s = formatSeed(seed);
  return {
    seed: s,
    characterId,
    act: 1,
    map: generateActMap(s, 1),
    pos: null,
    path: [],
    floor: 0,
    lp: ch.lp,
    maxLp: ch.lp,
    gold: STARTING_GOLD,
    blanks: STARTING_BLANKS,
    shards: 0,
    deck: [...ch.starterDeck],
    relics: [],
    removals: 0,
    eventsSeen: [],
    lastEnemy: null,
    stats: { floors: 0, battles: 0, elites: 0, rivals: 0, bosses: 0, events: 0, goldEarned: 0, goldSpent: 0, cardsAdded: 0, cardsRemoved: 0, relics: 0, damageTaken: 0, turns: 0 },
    pending: { k: 'map' },
    startedAt: Date.now(),
    playMs: 0,
  };
}

const nodeKey = (run: RunState, row: number, col: number) => `${run.seed}|a${run.act}|r${row}|c${col}`;
const rngAt = (run: RunState, what: string, row = run.pos?.row ?? -1, col = run.pos?.col ?? -1) => new Rng(`${nodeKey(run, row, col)}|${what}`);

/** Battle 엔진에 넘기는 층 번호: 막마다 16칸씩 (보스 포함) */
export function floorKeyOf(act: number, row: number): number {
  return (act - 1) * (MAP_ROWS + 1) + row + 1;
}

// ───────────────────────── 지도 ─────────────────────────

export function currentNode(run: RunState): MapNode | null {
  return run.pos ? nodeAt(run.map, run.pos.row, run.pos.col) ?? null : null;
}

/** 지금 갈 수 있는 노드 */
export function availableNodes(run: RunState): MapNode[] {
  if (run.pending.k !== 'map') return [];
  if (!run.pos) return run.map.rows[0];
  if (run.pos.row >= MAP_ROWS - 1) return run.pos.row === BOSS_ROW ? [] : run.map.rows[BOSS_ROW];
  return nextNodes(run.map, run.pos.row, run.pos.col);
}

/** 노드에 들어간다. 성공하면 새 pending을 돌려준다 */
export function enterNode(run: RunState, row: number, col: number): Pending | null {
  const node = availableNodes(run).find((n) => n.row === row && n.col === col);
  if (!node) return null;
  run.pos = { row, col };
  run.path.push({ row, col });
  run.floor++;
  run.stats.floors++;
  run.pending = pendingFor(run, node);
  return run.pending;
}

function pendingFor(run: RunState, node: MapNode): Pending {
  switch (node.type) {
    case 'battle':
      return makeBattle(run, 'normal', node.row, node.col);
    case 'elite':
      return makeBattle(run, 'elite', node.row, node.col);
    case 'rival':
      return makeBattle(run, 'rival', node.row, node.col);
    case 'boss':
      return makeBattle(run, 'boss', node.row, node.col);
    case 'event':
      return makeEvent(run, node.row, node.col);
    case 'shop':
      return { k: 'shop', items: shopStock(run), removalUsed: false };
    case 'rest':
      return { k: 'rest', done: false };
    case 'workshop':
      return { k: 'workshop' };
    case 'treasure': {
      const rng = rngAt(run, 'treasure', node.row, node.col);
      const relicId = rollRelic(run, rng);
      return { k: 'treasure', relicId, gold: relicId ? rng.int(15, 30) : rng.int(90, 110), opened: false };
    }
  }
}

// ───────────────────────── 전투 ─────────────────────────

/** 적 LP: 현재 막보다 앞선 막의 적이 대신 나오면 막 차이만큼 강화. 일반 적은 막 초반엔 약하고 층이 오를수록 단단해진다 (80% → 115%) */
export function enemyLpFor(def: EnemyDef, act: number, row: number): number {
  const gap = Math.max(0, act - def.act);
  const mult = 1 + 0.35 * gap;
  const base = def.tier === 'normal' ? def.lp * (0.8 + row * 0.025) : def.lp;
  return Math.round((base * mult) / 50) * 50;
}

/** 이 막의 보스 (지도에서 미리 보여 준다) */
export function actBoss(run: RunState): EnemyDef {
  return new Rng(`${run.seed}|a${run.act}|boss`).pick(encounterPool(run.act, 'boss'));
}

function makeBattle(run: RunState, tier: BattleTier, row: number, col: number, key = nodeKey(run, row, col)): BattlePending {
  const rng = new Rng(`${key}|enemy`);
  const pool = encounterPool(run.act, tier);
  const def = tier === 'boss' ? actBoss(run) : rng.weighted(pool, (e) => (e.id === run.lastEnemy && pool.length > 1 ? 0.25 : 1));
  return { k: 'battle', tier, enemyId: def.id, enemyLp: enemyLpFor(def, run.act, row), floorKey: floorKeyOf(run.act, row), key };
}

/** 전투 화면에 넘길 플레이어 수치 */
export function playerBattleStats(run: RunState): { energy: number; draw: number } {
  const ch = getCharacter(run.characterId);
  const m = relicMods(run.relics);
  return { energy: Math.max(1, ch.energy + m.energy), draw: Math.max(1, ch.draw + m.draw) };
}

/** 듀얼 승리: LP 반영 → 보상 화면 */
export function winBattle(run: RunState, lpLeft: number, turns: number): RewardPending | null {
  const p = run.pending;
  if (p.k !== 'battle') return null;
  const m = relicMods(run.relics);
  run.stats.damageTaken += Math.max(0, run.lp - lpLeft);
  run.stats.turns += turns;
  run.stats.battles++;
  if (p.tier === 'elite') run.stats.elites++;
  if (p.tier === 'rival') run.stats.rivals++;
  if (p.tier === 'boss') run.stats.bosses++;
  run.lastEnemy = p.enemyId;
  const left = Math.max(1, lpLeft);
  const recovered = Math.round(Math.max(0, run.lp - left) * POST_DUEL_RECOVER);
  run.lp = Math.min(run.maxLp, left + recovered + m.postBattleHeal);
  const reward: RewardPending = {
    k: 'reward',
    title: `${getEnemyDef(p.enemyId).name} 격파`,
    items: battleRewards(run, p.tier, p.key),
    next: p.resume ? 'event' : p.tier === 'boss' ? 'actClear' : 'map',
    resume: p.resume,
  };
  run.pending = reward;
  return reward;
}

export function loseBattle(run: RunState, turns: number): void {
  const p = run.pending;
  if (p.k !== 'battle') return;
  run.stats.damageTaken += run.lp;
  run.stats.turns += turns;
  run.lp = 0;
  run.pending = { k: 'over', victory: false, killedBy: p.enemyId };
}

export function goldGain(run: RunState, n: number): number {
  const m = relicMods(run.relics);
  return Math.max(0, Math.round(n * (1 + m.goldMult)));
}

export function cardChoiceCount(run: RunState): number {
  return Math.max(1, Math.min(5, 3 + relicMods(run.relics).cardChoices));
}

function battleRewards(run: RunState, tier: BattleTier, key: string): RewardItem[] {
  const rng = new Rng(`${key}|loot`);
  const m = relicMods(run.relics);
  const pool = getCharacter(run.characterId).pool;
  const cardTier: RewardTier = tier === 'boss' ? 'boss' : tier === 'normal' ? 'normal' : 'elite';
  const gold = tier === 'boss' ? rng.int(95, 105) : tier === 'rival' ? rng.int(40, 50) : tier === 'elite' ? rng.int(25, 35) : rng.int(10, 20);
  const items: RewardItem[] = [{ t: 'gold', n: goldGain(run, gold) }];
  items.push({ t: 'cards', ids: rollCardRewards(key, pool, cardTier, cardChoiceCount(run)).map((c) => c.id) });
  const shards = (tier === 'normal' ? 1 : tier === 'elite' ? 2 : 3) + m.shardBonus;
  items.push({ t: 'shards', n: shards });
  const blanks = tier === 'normal' ? (rng.chance(0.3) ? 1 : 0) : 1;
  if (blanks) items.push({ t: 'blanks', n: blanks });
  if (tier === 'elite' || tier === 'rival') {
    const id = rollRelic(run, rng, tier === 'rival' ? 'uncommon' : undefined);
    if (id) items.push({ t: 'relic', id });
    else items[0] = { t: 'gold', n: goldGain(run, gold + 60) };
  }
  if (tier === 'boss') {
    const ids = rollBossRelics(run, rng, 3);
    if (ids.length) items.push({ t: 'relicChoice', ids });
  }
  return items;
}

// ───────────────────────── 보상 ─────────────────────────

export type RewardResult = 'ok' | 'invalid';

/** 보상 항목 받기 (cards: pick = 카드 id, relicChoice: pick = 유물 id) */
export function takeReward(run: RunState, index: number, pick?: string): RewardResult {
  const p = run.pending;
  if (p.k !== 'reward') return 'invalid';
  const it = p.items[index];
  if (!it || it.taken) return 'invalid';
  switch (it.t) {
    case 'gold':
      addGold(run, it.n);
      break;
    case 'shards':
      run.shards += it.n;
      break;
    case 'blanks':
      run.blanks += it.n;
      break;
    case 'relic':
      gainRelic(run, it.id);
      break;
    case 'cards':
      if (!pick || !it.ids.includes(pick)) return 'invalid';
      addCard(run, pick);
      break;
    case 'relicChoice':
      if (!pick || !it.ids.includes(pick)) return 'invalid';
      gainRelic(run, pick);
      break;
  }
  it.taken = true;
  return 'ok';
}

/** 보상 화면을 떠난다 (남은 보상은 버린다) */
export function finishReward(run: RunState): Pending {
  const p = run.pending;
  if (p.k !== 'reward') return p;
  if (p.next === 'event' && p.resume) run.pending = p.resume;
  else if (p.next === 'actClear') advanceAct(run);
  else run.pending = { k: 'map' };
  return run.pending;
}

/** 보스 격파 후: 다음 막으로, 마지막 막이면 런 승리 */
function advanceAct(run: RunState): void {
  if (run.act >= ACTS) {
    run.pending = { k: 'over', victory: true };
    return;
  }
  run.act++;
  run.map = generateActMap(run.seed, run.act);
  run.pos = null;
  run.path = [];
  run.lp = Math.min(run.maxLp, run.lp + Math.round((run.maxLp - run.lp) * ACT_HEAL));
  run.pending = { k: 'map' };
}

// ───────────────────────── 자원 ─────────────────────────

export function addGold(run: RunState, n: number): void {
  run.gold += n;
  if (n > 0) run.stats.goldEarned += n;
}

export function spendGold(run: RunState, n: number): boolean {
  if (run.gold < n) return false;
  run.gold -= n;
  run.stats.goldSpent += n;
  return true;
}

export function addCard(run: RunState, id: string): void {
  run.deck.push(id);
  run.stats.cardsAdded++;
}

export function canRemoveCard(run: RunState): boolean {
  return run.deck.length > MIN_DECK;
}

export function removeCardAt(run: RunState, index: number): boolean {
  if (!canRemoveCard(run) || index < 0 || index >= run.deck.length) return false;
  run.deck.splice(index, 1);
  run.stats.cardsRemoved++;
  return true;
}

export function healLp(run: RunState, n: number): number {
  const before = run.lp;
  run.lp = Math.min(run.maxLp, run.lp + Math.max(0, n));
  return run.lp - before;
}

export function gainRelic(run: RunState, id: string): void {
  if (run.relics.includes(id)) return;
  const r = getRelic(id);
  run.relics.push(id);
  run.stats.relics++;
  if (r.mods?.maxLp) {
    run.maxLp = Math.max(1, run.maxLp + r.mods.maxLp);
    run.lp = Math.min(run.lp, run.maxLp);
  }
  const p = r.onPickup;
  if (p?.gold) addGold(run, p.gold);
  if (p?.heal) healLp(run, p.heal);
  if (p?.blanks) run.blanks += p.blanks;
  if (p?.shards) run.shards += p.shards;
}

// ───────────────────────── 유물 추첨 ─────────────────────────

const RELIC_WEIGHTS: Partial<Record<RelicRarity, number>> = { common: 50, uncommon: 33, rare: 17 };

/** 보유하지 않은 일반/고급/희귀 유물 하나. 남은 것이 없으면 null */
export function rollRelic(run: RunState, rng: Rng, rarity?: 'common' | 'uncommon' | 'rare', exclude: string[] = []): string | null {
  const free = RELICS.filter((r) => RELIC_WEIGHTS[r.rarity] && !run.relics.includes(r.id) && !exclude.includes(r.id));
  if (!free.length) return null;
  const want = rarity ?? rng.weighted(['common', 'uncommon', 'rare'] as const, (x) => RELIC_WEIGHTS[x] ?? 0);
  const exact = free.filter((r) => r.rarity === want);
  return rng.pick(exact.length ? exact : free).id;
}

function rollBossRelics(run: RunState, rng: Rng, n: number): string[] {
  const free = rng.shuffle(RELICS.filter((r) => r.rarity === 'boss' && !run.relics.includes(r.id)).map((r) => r.id));
  return free.slice(0, n);
}

// ───────────────────────── 카드샵 ─────────────────────────

const CARD_PRICE: Record<Rarity, [number, number]> = { common: [45, 55], rare: [68, 80], super: [105, 120], ultra: [150, 170], secret: [220, 240] };
const RELIC_PRICE: Record<RelicRarity, [number, number]> = { common: [140, 160], uncommon: [185, 210], rare: [245, 275], shop: [165, 185], boss: [300, 320] };

export function shopDiscount(run: RunState): number {
  return Math.min(0.6, relicMods(run.relics).shopDiscount);
}

const discounted = (run: RunState, price: number) => Math.max(1, Math.round(price * (1 - shopDiscount(run))));

function shopStock(run: RunState): ShopItem[] {
  const rng = rngAt(run, 'shop');
  const pool = getCharacter(run.characterId).pool;
  const items: ShopItem[] = [];
  const cards = rollCardRewards(`${nodeKey(run, run.pos?.row ?? -1, run.pos?.col ?? -1)}|shop`, pool, 'shop', 6);
  const saleIdx = rng.int(0, Math.max(0, cards.length - 1));
  cards.forEach((c, i) => {
    const [lo, hi] = CARD_PRICE[c.rarity];
    let price = rng.int(lo, hi);
    if (i === saleIdx) price = Math.round(price / 2);
    items.push({ kind: 'card', id: c.id, price: discounted(run, price), sold: false, sale: i === saleIdx });
  });
  const taken: string[] = [];
  for (let i = 0; i < 2; i++) {
    const id = rollRelic(run, rng, undefined, taken);
    if (!id) break;
    taken.push(id);
    const [lo, hi] = RELIC_PRICE[getRelic(id).rarity];
    items.push({ kind: 'relic', id, price: discounted(run, rng.int(lo, hi)), sold: false });
  }
  const shopRelics = RELICS.filter((r) => r.rarity === 'shop' && !run.relics.includes(r.id));
  if (shopRelics.length) {
    const r = rng.pick(shopRelics);
    const [lo, hi] = RELIC_PRICE.shop;
    items.push({ kind: 'relic', id: r.id, price: discounted(run, rng.int(lo, hi)), sold: false });
  }
  items.push({ kind: 'blank', id: 'blank', price: discounted(run, BLANK_PRICE + rng.int(-5, 5)), sold: false });
  return items;
}

export function removalPrice(run: RunState): number {
  return discounted(run, 75 + 25 * run.removals);
}

export function buyShopItem(run: RunState, index: number): string | null {
  const p = run.pending;
  if (p.k !== 'shop') return '상점이 아니다';
  const it = p.items[index];
  if (!it || it.sold) return '이미 팔렸다';
  if (it.kind === 'relic' && run.relics.includes(it.id)) return '이미 가진 유물이다';
  if (!spendGold(run, it.price)) return '골드가 모자라다';
  it.sold = true;
  if (it.kind === 'card') addCard(run, it.id);
  else if (it.kind === 'relic') gainRelic(run, it.id);
  else run.blanks++;
  return null;
}

export function shopRemoveCard(run: RunState, deckIndex: number): string | null {
  const p = run.pending;
  if (p.k !== 'shop') return '상점이 아니다';
  if (p.removalUsed) return '이 상점에서는 이미 카드를 처분했다';
  if (!canRemoveCard(run)) return `덱은 ${MIN_DECK}장보다 적어질 수 없다`;
  const price = removalPrice(run);
  if (run.gold < price) return '골드가 모자라다';
  if (!removeCardAt(run, deckIndex)) return '제거할 수 없다';
  spendGold(run, price);
  run.removals++;
  p.removalUsed = true;
  return null;
}

// ───────────────────────── 휴식처 ─────────────────────────

export function restHealAmount(run: RunState): number {
  const m = relicMods(run.relics);
  if (m.restHealDisabled) return 0;
  return Math.round(run.maxLp * (REST_HEAL + m.restHealBonus));
}

export function restAction(run: RunState, choice: 'heal' | 'shards' | 'remove', deckIndex?: number): string | null {
  const p = run.pending;
  if (p.k !== 'rest' || p.done) return '이미 쉬었다';
  if (choice === 'heal') {
    if (relicMods(run.relics).restHealDisabled) return '「과부하 심장」 때문에 쉴 수 없다';
    healLp(run, restHealAmount(run));
  } else if (choice === 'shards') {
    run.shards += REST_SHARDS;
  } else {
    if (deckIndex === undefined || !removeCardAt(run, deckIndex)) return `덱은 ${MIN_DECK}장보다 적어질 수 없다`;
  }
  p.done = true;
  p.choice = choice;
  return null;
}

// ───────────────────────── 보물 ─────────────────────────

export function openTreasure(run: RunState): boolean {
  const p = run.pending;
  if (p.k !== 'treasure' || p.opened) return false;
  p.opened = true;
  if (p.relicId) gainRelic(run, p.relicId);
  const g = goldGain(run, p.gold);
  addGold(run, g);
  // 열린 뒤에는 실제로 받은 금액을 남긴다 (결과 표시·이어하기용)
  p.gold = g;
  return true;
}

// ───────────────────────── 이벤트 ─────────────────────────

function makeEvent(run: RunState, row: number, col: number): EventPending {
  const rng = rngAt(run, 'event', row, col);
  let pool = EVENTS.filter((e) => e.acts.includes(run.act) && !run.eventsSeen.includes(e.id));
  if (!pool.length) pool = EVENTS.filter((e) => e.acts.includes(run.act));
  const ev = rng.pick(pool);
  run.eventsSeen.push(ev.id);
  run.stats.events++;
  return { k: 'event', id: ev.id, result: null, queue: [] };
}

/** 선택지를 고를 수 없는 이유 (가능하면 null) */
export function choiceBlocked(run: RunState, c: EventChoice): string | null {
  const r = c.require;
  if (!r) return null;
  if (r.gold !== undefined && run.gold < r.gold) return `골드 ${r.gold} 필요`;
  if (r.lpAbove !== undefined && run.lp <= r.lpAbove) return `LP ${r.lpAbove} 초과 필요`;
  if (r.blanks !== undefined && run.blanks < r.blanks) return `백지 카드 ${r.blanks}장 필요`;
  if (r.shards !== undefined && run.shards < r.shards) return `각인 파편 ${r.shards} 필요`;
  if (r.deckMin !== undefined && run.deck.length < r.deckMin) return `덱 ${r.deckMin}장 이상 필요`;
  return null;
}

/** 이벤트 선택지 결정. 즉시 효과를 적용하고 후속 단계(카드 선택·보상·듀얼)를 큐에 넣는다 */
export function chooseEvent(run: RunState, choiceIndex: number): string | null {
  const p = run.pending;
  if (p.k !== 'event' || p.result) return '이미 선택했다';
  const def = getEvent(p.id);
  const c = def.choices[choiceIndex];
  if (!c) return '없는 선택지';
  const blocked = choiceBlocked(run, c);
  if (blocked) return blocked;
  const rng = rngAt(run, `eventroll|${choiceIndex}`);
  const branch = c.branches.length === 1 ? c.branches[0] : rng.weighted(c.branches, (b) => b.w);
  const changes = applyOutcomes(run, branch.outcomes, rng, p.queue);
  p.result = { choice: choiceIndex, text: branch.text, changes };
  return null;
}

/** 결과 목록 적용 → 화면에 보여 줄 변화 요약 */
export function applyOutcomes(run: RunState, outs: Outcome[], rng: Rng, queue: Followup[]): string[] {
  const ch: string[] = [];
  for (const o of outs) {
    switch (o.o) {
      case 'gold': {
        const n = o.n > 0 ? goldGain(run, o.n) : o.n;
        if (n >= 0) addGold(run, n);
        else {
          const lose = Math.min(run.gold, -n);
          run.gold -= lose;
          run.stats.goldSpent += lose;
        }
        ch.push(`골드 ${n >= 0 ? '+' : ''}${n}`);
        break;
      }
      case 'lp':
        if (o.n >= 0) ch.push(`LP +${healLp(run, o.n)}`);
        else {
          const before = run.lp;
          run.lp = Math.max(1, run.lp + o.n);
          run.stats.damageTaken += before - run.lp;
          ch.push(`LP -${before - run.lp}`);
        }
        break;
      case 'healPct':
        ch.push(`LP +${healLp(run, Math.round(run.maxLp * o.pct))}`);
        break;
      case 'maxLp':
        run.maxLp = Math.max(1, run.maxLp + o.n);
        if (o.n > 0) run.lp += o.n;
        run.lp = Math.min(run.lp, run.maxLp);
        ch.push(`최대 LP ${o.n >= 0 ? '+' : ''}${o.n}`);
        break;
      case 'blanks':
        run.blanks += o.n;
        ch.push(`백지 카드 +${o.n}`);
        break;
      case 'shards':
        run.shards += o.n;
        ch.push(`각인 파편 +${o.n}`);
        break;
      case 'relic': {
        const id = rollRelic(run, rng, o.rarity);
        if (id) {
          gainRelic(run, id);
          ch.push(`유물 「${getRelic(id).name}」`);
        } else {
          const g = goldGain(run, 60);
          addGold(run, g);
          ch.push(`골드 +${g}`);
        }
        break;
      }
      case 'card':
        addCard(run, o.id);
        ch.push(`카드 「${getCardDef(o.id).name}」`);
        break;
      case 'curse':
        run.deck.push(o.id);
        ch.push(`저주 「${getCardDef(o.id).name}」`);
        break;
      case 'remove':
        queue.push({ f: 'remove', n: o.n });
        break;
      case 'duplicate':
        queue.push({ f: 'duplicate' });
        break;
      case 'cardReward':
        queue.push({ f: 'cardReward', tier: o.tier });
        break;
      case 'fight':
        queue.push({ f: 'fight', tier: o.tier });
        break;
    }
  }
  return ch;
}

/** 이벤트 후속: 덱에서 카드를 고르는 단계인지 */
export function eventPickStep(run: RunState): Followup | null {
  const p = run.pending;
  if (p.k !== 'event' || !p.result) return null;
  const f = p.queue[0];
  if (!f) return null;
  if (f.f === 'remove' && !canRemoveCard(run)) {
    p.queue.shift();
    return eventPickStep(run);
  }
  return f.f === 'remove' || f.f === 'duplicate' ? f : null;
}

/** 덱 카드 선택 적용 (제거/복제) */
export function eventPick(run: RunState, deckIndex: number): string | null {
  const f = eventPickStep(run);
  const p = run.pending;
  if (!f || p.k !== 'event') return '선택 단계가 아니다';
  if (deckIndex < 0 || deckIndex >= run.deck.length) return '없는 카드';
  const name = getCardDef(run.deck[deckIndex]).name;
  if (f.f === 'remove') {
    if (!removeCardAt(run, deckIndex)) return `덱은 ${MIN_DECK}장보다 적어질 수 없다`;
    p.result!.changes.push(`「${name}」 제거`);
    if (f.n > 1) f.n--;
    else p.queue.shift();
  } else if (f.f === 'duplicate') {
    addCard(run, run.deck[deckIndex]);
    p.result!.changes.push(`「${name}」 복제`);
    p.queue.shift();
  }
  return null;
}

/** 덱 선택을 건너뛴다 */
export function eventSkipPick(run: RunState): void {
  const p = run.pending;
  if (p.k === 'event' && eventPickStep(run)) p.queue.shift();
}

/** 이벤트 진행: 다음 후속 단계(보상/듀얼)로, 없으면 지도로 */
export function eventContinue(run: RunState): Pending {
  const p = run.pending;
  if (p.k !== 'event' || !p.result) return p;
  if (eventPickStep(run)) return p;
  const f = p.queue.shift();
  if (!f) {
    run.pending = { k: 'map' };
    return run.pending;
  }
  const resume: EventPending = { ...p, queue: [...p.queue] };
  const pos = run.pos ?? { row: 0, col: 0 };
  if (f.f === 'cardReward') {
    const pool = getCharacter(run.characterId).pool;
    const key = `${nodeKey(run, pos.row, pos.col)}|evcards|${p.queue.length}`;
    run.pending = { k: 'reward', title: getEvent(p.id).title, items: [{ t: 'cards', ids: rollCardRewards(key, pool, f.tier, cardChoiceCount(run)).map((c) => c.id) }], next: 'event', resume };
  } else if (f.f === 'fight') {
    const b = makeBattle(run, f.tier, pos.row, pos.col, `${nodeKey(run, pos.row, pos.col)}|evfight`);
    b.resume = resume;
    run.pending = b;
  }
  return run.pending;
}

// ───────────────────────── 각인소 / 공통 ─────────────────────────

/** 노드 화면(상점·휴식·보물·이벤트·각인소)을 떠나 지도로 */
export function leaveNode(run: RunState): void {
  const k = run.pending.k;
  if (k === 'shop' || k === 'rest' || k === 'treasure' || k === 'workshop' || k === 'event') run.pending = { k: 'map' };
}

/** 각인소 비용 (유물 할인 반영, 최소 1) */
export function workshopCosts(run: RunState): { new: number; modify: number; unbind: number; fuse: number } {
  const d = relicMods(run.relics).workshopDiscount;
  return { new: 1, modify: Math.max(1, 2 - d), unbind: Math.max(1, 4 - d), fuse: Math.max(1, 3 - d) };
}

/** 런 점수 (결과 화면·최고 기록) */
export function runScore(run: RunState, victory: boolean): number {
  const s = run.stats;
  return s.floors * 5 + s.elites * 25 + s.rivals * 40 + s.bosses * 100 + s.relics * 10 + Math.floor(s.goldEarned / 10) + (victory ? 500 : 0) + (run.act - 1) * 50;
}

