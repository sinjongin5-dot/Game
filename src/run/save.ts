/**
 * 세이브/로드 (localStorage).
 *  - 런 세이브: 진행 중인 런 하나. 화면이 바뀔 때마다 자동 저장. 런이 끝나면 지운다.
 *  - 프로필: 메타 진행(통산 기록, 최고 기록, 최근 런 기록). 런이 끝날 때 갱신.
 * 두 파일 모두 버전 번호를 가진다. 옛 버전은 MIGRATIONS 로 순서대로 올리고,
 * 이 빌드보다 새 버전이면 덮어쓰지 않도록 거부한다.
 *
 * 전투 도중 저장된 런은 그 전투의 처음부터 다시 시작한다 (전투 RNG가 시드로 고정되어 같은 듀얼이 재현된다).
 */
import type { RunState } from './runState';
import { MIN_DECK } from './runState';
import type { Recipe } from '../inscription/recipe';
import { recipeOf, registerInscribed, isInscribedId } from '../inscription/registry';
import { hasCardDef } from '../data/cards';
import { hasRelic } from '../data/relics';
import { getEnemyDef } from '../data/enemies';

export const RUN_SAVE_VERSION = 1;
export const PROFILE_VERSION = 1;
const RUN_KEY = 'blankduel.run';
const PROFILE_KEY = 'blankduel.profile';

interface RunSaveFile {
  v: number;
  savedAt: number;
  run: RunState;
  /** 덱의 각인 카드 레시피 (도감에서 지워져도 런은 복원되도록 함께 저장) */
  inscribed: Record<string, Recipe>;
}

// ───────────────────────── 저장소 ─────────────────────────

interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

const memory = new Map<string, string>();
const memoryKV: KV = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => void memory.set(k, v),
  removeItem: (k) => void memory.delete(k),
};

function kv(): KV {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* 사생활 보호 모드 등 */
  }
  return memoryKV;
}

// ───────────────────────── 마이그레이션 ─────────────────────────

type Json = Record<string, unknown>;

/**
 * MIGRATIONS[n]: 버전 n → n+1 변환. 세이브 형식을 바꿀 때 버전을 올리고 여기에 변환 함수를 추가한다.
 * (현재 형식이 첫 버전이라 아직 변환할 옛 형식이 없다.)
 */
const RUN_MIGRATIONS: Record<number, (d: Json) => Json> = {};

function migrate(d: Json, current: number, table: Record<number, (d: Json) => Json>): Json | null {
  let v = typeof d.v === 'number' ? d.v : 0;
  if (v > current) return null;
  while (v < current) {
    const step = table[v];
    if (!step) return null;
    d = step(d);
    v = d.v as number;
  }
  return d;
}

// ───────────────────────── 런 세이브 ─────────────────────────

export function serializeRun(run: RunState): string {
  const inscribed: Record<string, Recipe> = {};
  for (const id of run.deck) {
    if (!isInscribedId(id) || inscribed[id]) continue;
    const r = recipeOf(id);
    if (r) inscribed[id] = r;
  }
  const file: RunSaveFile = { v: RUN_SAVE_VERSION, savedAt: Date.now(), run, inscribed };
  return JSON.stringify(file);
}

export type LoadResult = { ok: true; run: RunState; savedAt: number; notes: string[] } | { ok: false; reason: string };

/** 세이브 문자열 → 런. 각인 카드를 다시 등록하고, 지금 빌드에 없는 카드·유물은 걸러 낸다 */
export function deserializeRun(text: string): LoadResult {
  let raw: Json;
  try {
    raw = JSON.parse(text) as Json;
  } catch {
    return { ok: false, reason: '세이브 파일이 손상되었다' };
  }
  if (typeof raw.v === 'number' && raw.v > RUN_SAVE_VERSION) return { ok: false, reason: '더 새로운 버전의 게임에서 만든 세이브다' };
  const d = migrate(raw, RUN_SAVE_VERSION, RUN_MIGRATIONS);
  if (!d) return { ok: false, reason: '변환할 수 없는 옛 세이브다' };
  const file = d as unknown as RunSaveFile;
  const run = file.run;
  if (!run || typeof run.seed !== 'string' || !Array.isArray(run.deck) || !run.map || !run.pending || typeof run.lp !== 'number') {
    return { ok: false, reason: '세이브 내용이 올바르지 않다' };
  }
  const notes: string[] = [];
  // 각인 카드 복원: 규칙이 바뀌어 id가 달라졌으면 덱의 id도 바꿔 준다
  const remap = new Map<string, string>();
  for (const [id, recipe] of Object.entries(file.inscribed ?? {})) {
    try {
      const def = registerInscribed(recipe);
      if (def.id !== id) remap.set(id, def.id);
    } catch {
      notes.push(`각인 카드 「${recipe?.name ?? id}」를 복원하지 못했다`);
    }
  }
  run.deck = run.deck.map((id) => remap.get(id) ?? id).filter((id) => {
    if (hasCardDef(id)) return true;
    notes.push(`알 수 없는 카드(${id})를 덱에서 뺐다`);
    return false;
  });
  if (run.deck.length < MIN_DECK) return { ok: false, reason: '덱을 복원할 수 없다' };
  run.relics = run.relics.filter((id) => {
    if (hasRelic(id)) return true;
    notes.push(`알 수 없는 유물(${id})을 뺐다`);
    return false;
  });
  // 진행 중 화면 검증: 참조하는 적·카드가 사라졌으면 지도로 되돌린다
  const p = run.pending;
  try {
    if (p.k === 'battle') getEnemyDef(p.enemyId);
    if (p.k === 'reward') for (const it of p.items) if (it.t === 'cards') it.ids = it.ids.filter(hasCardDef);
    if (p.k === 'shop') p.items = p.items.filter((it) => (it.kind === 'card' ? hasCardDef(it.id) : it.kind === 'relic' ? hasRelic(it.id) : true));
  } catch {
    notes.push('진행 중이던 화면을 복원할 수 없어 지도로 돌아왔다');
    run.pending = { k: 'map' };
  }
  return { ok: true, run, savedAt: file.savedAt ?? 0, notes };
}

export function saveRun(run: RunState): boolean {
  try {
    kv().setItem(RUN_KEY, serializeRun(run));
    return true;
  } catch (e) {
    console.warn('[save] 런 저장 실패', e);
    return false;
  }
}

export function hasRunSave(): boolean {
  return !!kv().getItem(RUN_KEY);
}

/** 이어하기 미리보기용 요약 (덱 복원 없이) */
export function peekRunSave(): { seed: string; act: number; floor: number; lp: number; maxLp: number; gold: number; savedAt: number } | null {
  const raw = kv().getItem(RUN_KEY);
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as RunSaveFile;
    if (typeof d.v === 'number' && d.v > RUN_SAVE_VERSION) return null;
    const r = d.run;
    return { seed: r.seed, act: r.act, floor: r.floor, lp: r.lp, maxLp: r.maxLp, gold: r.gold, savedAt: d.savedAt ?? 0 };
  } catch {
    return null;
  }
}

export function loadRun(): LoadResult {
  const raw = kv().getItem(RUN_KEY);
  if (!raw) return { ok: false, reason: '저장된 런이 없다' };
  return deserializeRun(raw);
}

export function clearRunSave(): void {
  kv().removeItem(RUN_KEY);
}

// ───────────────────────── 프로필 (메타 진행) ─────────────────────────

export interface RunRecord {
  seed: string;
  characterId: string;
  victory: boolean;
  act: number;
  floor: number;
  score: number;
  /** 패배한 상대 (승리면 null) */
  killedBy: string | null;
  endedAt: number;
  playMs: number;
}

export interface Profile {
  v: number;
  runs: number;
  wins: number;
  bestScore: number;
  bestFloor: number;
  bestAct: number;
  totalPlayMs: number;
  totalGold: number;
  bossesDefeated: number;
  history: RunRecord[];
}

const PROFILE_MIGRATIONS: Record<number, (d: Json) => Json> = {};
const MAX_HISTORY = 20;

function emptyProfile(): Profile {
  return { v: PROFILE_VERSION, runs: 0, wins: 0, bestScore: 0, bestFloor: 0, bestAct: 0, totalPlayMs: 0, totalGold: 0, bossesDefeated: 0, history: [] };
}

export function loadProfile(): Profile {
  const raw = kv().getItem(PROFILE_KEY);
  if (!raw) return emptyProfile();
  try {
    const d = migrate(JSON.parse(raw) as Json, PROFILE_VERSION, PROFILE_MIGRATIONS);
    if (!d) return emptyProfile();
    return { ...emptyProfile(), ...(d as unknown as Profile) };
  } catch {
    return emptyProfile();
  }
}

function saveProfile(p: Profile): void {
  try {
    kv().setItem(PROFILE_KEY, JSON.stringify(p));
  } catch (e) {
    console.warn('[save] 프로필 저장 실패', e);
  }
}

/** 런 종료 기록. 같은 런을 두 번 기록하지 않도록 seed+startedAt 으로 막는다 */
export function recordRunEnd(run: RunState, victory: boolean, score: number, killedBy: string | null): Profile {
  const p = loadProfile();
  const last = p.history[0];
  const endedAt = Date.now();
  if (last && last.seed === run.seed && last.endedAt >= run.startedAt) return p;
  p.runs++;
  if (victory) p.wins++;
  p.bestScore = Math.max(p.bestScore, score);
  p.bestFloor = Math.max(p.bestFloor, run.floor);
  p.bestAct = Math.max(p.bestAct, run.act);
  p.totalPlayMs += run.playMs;
  p.totalGold += run.stats.goldEarned;
  p.bossesDefeated += run.stats.bosses;
  p.history.unshift({ seed: run.seed, characterId: run.characterId, victory, act: run.act, floor: run.floor, score, killedBy, endedAt, playMs: run.playMs });
  p.history = p.history.slice(0, MAX_HISTORY);
  saveProfile(p);
  return p;
}
