/**
 * Battle — 전투 상태머신 + 액션 큐 해결기.
 *
 * 흐름:  명령(command) → 검증 → 액션을 큐에 적재 → step()으로 하나씩 해결 → VisualEvent 반환
 *        → 프레젠터가 연출을 끝내면 다음 step().
 * 로직은 동기·결정론적이다. 같은 시드 + 같은 명령 순서 = 같은 결과.
 */
import { Rng } from '../core/rng';
import { getCardDef } from '../data/cards';
import { getEnemyDef, type EnemyDef } from '../data/enemies';
import { ENEMY_LINES, PLAYER_LINES } from '../data/dialogue';
import { ActionQueue, type Action } from './actions';
import type { EngineCtx } from './context';
import type {
  AttackTarget,
  BattleState,
  CardDef,
  CardInst,
  ChainLink,
  DuelistState,
  EffectBlock,
  EffectCtx,
  GameEvent,
  MonsterState,
  Side,
  StatusId,
  TargetRef,
  TriggerId,
} from './types';
import { HAND_LIMIT, MONSTER_ZONES, ST_ZONES, other } from './types';
import type { VisualEvent } from './visual';
import {
  canChangePosition,
  canMonsterAttack,
  defaultSummonPosition,
  duelist,
  findMonster,
  findSpellTrap,
  freeMonsterZone,
  freeSTZone,
  hasKeyword,
  isValidAttackTarget,
  keywordValue,
  monstersOf,
  roundTo100,
  tributesRequired,
} from './rules';
import { battleCalc, effectiveDef } from './stats';
import { checkConditions } from './effects/conditions';
import { TARGETS, choiceForEffects, isChoiceValid, type ChoiceKind } from './effects/targets';
import { EFFECTS } from './effects/effects';
import { TRAP_WINDOW_FOR_EVENT } from './effects/triggers';
import {
  bestAttackTarget,
  buildIntent,
  chooseEnemyMove,
  enemyCanPlaceSummon,
  enemyStanceChanges,
  refreshPlayerAutoTargets,
} from './ai';

export interface PlayerSetup {
  name: string;
  lp: number;
  maxLp: number;
  energy: number;
  draw: number;
  deck: CardDef[];
}

/** 유물: 전투 중에는 보이지 않는 효과 원천으로 동작한다 (필드 카드와 같은 효과 엔진) */
export interface RelicSetup {
  id: string;
  name: string;
  blocks: EffectBlock[];
}

export interface BattleSetup {
  seed: string;
  floor: number;
  enemyId: string;
  enemyLp?: number;
  player: PlayerSetup;
  relics?: RelicSetup[];
}

export interface CommandResult {
  ok: boolean;
  reason?: string;
}

export interface PlayRequirement {
  ok: boolean;
  reason?: string;
  tributes: number;
  choice: { kind: ChoiceKind; filter?: import('./types').MonsterFilter } | null;
}

export interface PlayCommand {
  uid: number;
  target?: TargetRef;
  tributes?: number[];
  zone?: number;
}

/** 필드 위 카드의 효과가 발동하려면 소스가 필드에 있어야 하는 트리거 */
const NEEDS_ON_FIELD: Partial<Record<TriggerId, true>> = {
  onSummon: true,
  onAttack: true,
  onAttacked: true,
  onBattleWin: true,
  onTurnStart: true,
  onTurnEnd: true,
  onAllySummon: true,
  onAllyDestroyed: true,
  onDamaged: true,
};

const MAX_CHAIN = 8;
const MAX_ACTIONS_PER_TURN = 4000;

export class Battle implements EngineCtx {
  readonly state: BattleState;
  readonly rng: Rng;
  readonly enemyDef: EnemyDef;
  /** 전투 시작 대사 (보스는 컷씬에서 표시) */
  introLine: string | null = null;
  readonly queue = new ActionQueue();
  private pending: VisualEvent[] = [];
  private actionsThisTurn = 0;
  private frontBuffer: Action[] | null = null;
  /** 유물 효과 원천 (어느 존에도 없는 가상 카드) */
  private relicCards: CardInst[] = [];
  private relicIds = new Map<number, string>();

  constructor(setup: BattleSetup) {
    this.rng = new Rng(`${setup.seed}|battle|${setup.floor}|${setup.enemyId}`);
    this.enemyDef = getEnemyDef(setup.enemyId);
    const enemyLp = setup.enemyLp ?? this.enemyDef.lp;
    this.state = {
      turn: 0,
      halfTurn: 0,
      active: 'player',
      phase: 'setup',
      player: this.makeDuelist('player', setup.player.name, setup.player.lp, setup.player.maxLp, setup.player.energy, setup.player.draw),
      enemy: this.makeDuelist('enemy', this.enemyDef.name, enemyLp, enemyLp, 0, 0),
      enemyId: this.enemyDef.id,
      intent: null,
      moveHistory: [],
      enemyPhase: 1,
      chain: [],
      nextChainId: 1,
      resolving: [],
      pendingAttack: null,
      usage: {},
      nextUid: 1,
      winner: null,
      log: [],
      stats: { damageByCard: {}, playsByCard: {}, turns: 0 },
      floor: setup.floor,
      revealEnemySets: false,
    };
    // 덱 구성: 셔플 후 선수(innate) 카드는 맨 위로
    const deck = setup.player.deck.map((d) => this.newCard(d, 'player'));
    this.rng.shuffle(deck);
    const innate = deck.filter((c) => hasKeyword(c, 'innate'));
    const rest = deck.filter((c) => !hasKeyword(c, 'innate'));
    // deck[deck.length-1] 이 맨 위 (pop으로 드로우)
    this.state.player.deck = [...rest, ...innate];

    // 적 초기 필드 (연출 없이 배치)
    const sf = this.enemyDef.startField;
    if (sf) {
      for (const id of sf.monsters ?? []) {
        const z = freeMonsterZone(this.state.enemy);
        if (z >= 0) this.state.enemy.monsters[z] = this.makeMonster(this.newCard(id, 'enemy'), 'atk', -1);
      }
      for (const id of sf.sets ?? []) {
        const z = freeSTZone(this.state.enemy);
        if (z >= 0) this.state.enemy.spellTraps[z] = { card: this.newCard(id, 'enemy'), faceDown: true, setTurn: -1 };
      }
      if (sf.field) this.state.enemy.field = { card: this.newCard(sf.field, 'enemy'), faceDown: false, setTurn: -1 };
    }
    const intro = ENEMY_LINES[this.enemyDef.id]?.intro;
    if (intro?.length) {
      this.introLine = this.rng.pick(intro);
      // 보스는 등장 컷씬이 이 대사를 직접 보여준다 (중복 방지)
      if (this.enemyDef.tier !== 'boss') this.queue.pushBack({ t: 'speech', side: 'enemy', text: this.introLine });
    }
    this.queue.pushBack({ t: 'startTurn', side: 'player' });
    // 유물: 듀얼 시작 시 효과는 첫 드로우가 끝난 뒤 해결
    for (const r of setup.relics ?? []) {
      const card = this.newCard({ id: `relic:${r.id}`, name: r.name, kind: 'spell', cost: 0, rarity: 'common', pool: 'token', effects: r.blocks }, 'player');
      this.relicCards.push(card);
      this.relicIds.set(card.uid, r.id);
    }
    for (const c of this.relicCards) this.queue.pushBack(...this.effectActionsFor(c, 'player', 'onBattleStart', { e: 'turnStart', side: 'player' }));
  }

  // ───────────────────────── EngineCtx ─────────────────────────

  emit(ev: VisualEvent): void {
    this.pending.push(ev);
  }

  front(...a: Action[]): void {
    if (this.frontBuffer) this.frontBuffer.push(...a);
    else this.queue.pushFront(...a);
  }

  back(...a: Action[]): void {
    this.queue.pushBack(...a);
  }

  newCard(def: string | CardDef, owner: Side): CardInst {
    const d = typeof def === 'string' ? getCardDef(def) : def;
    return { uid: this.state.nextUid++, def: d, owner };
  }

  // ───────────────────────── 실행 ─────────────────────────

  idle(): boolean {
    return this.queue.length === 0;
  }

  isOver(): boolean {
    return this.state.winner !== null;
  }

  /** 플레이어 입력을 받을 수 있는 상태인가 */
  acceptingInput(): boolean {
    return this.idle() && !this.isOver() && this.state.active === 'player' && this.state.phase === 'main';
  }

  /** 액션 하나를 해결하고 그 결과 연출 이벤트를 돌려준다 */
  step(): VisualEvent[] {
    const a = this.queue.shift();
    if (!a) return [];
    this.pending = [];
    this.actionsThisTurn++;
    if (this.actionsThisTurn > MAX_ACTIONS_PER_TURN) {
      this.queue.clear();
      this.state.chain = [];
      this.state.pendingAttack = null;
      this.emit({ v: 'message', text: '연쇄 반응이 과열되어 턴이 강제 종료되었습니다.', tone: 'warn' });
      this.state.log.push('[안전장치] 액션 한도 초과로 턴 강제 종료');
      const side = this.state.active;
      this.queue.pushBack({ t: 'endTurnCleanup', side }, { t: 'startTurn', side: other(side) });
      this.actionsThisTurn = 0;
      return this.pending;
    }
    this.resolve(a);
    if (!this.isOver() && refreshPlayerAutoTargets(this.state)) {
      // 화살표 갱신은 렌더러가 상태에서 직접 읽는다
    }
    return this.pending;
  }

  /** 헤드리스 실행: 큐가 빌 때까지 */
  runUntilIdle(): VisualEvent[] {
    const all: VisualEvent[] = [];
    let guard = 0;
    while (!this.idle()) {
      all.push(...this.step());
      if (++guard > 200000) throw new Error('runUntilIdle: 무한 루프 의심');
    }
    return all;
  }

  // ───────────────────────── 생성 헬퍼 ─────────────────────────

  private makeDuelist(side: Side, name: string, lp: number, maxLp: number, energy: number, draw: number): DuelistState {
    return {
      side,
      name,
      lp,
      maxLp,
      energy: 0,
      energyPerTurn: energy,
      drawPerTurn: draw,
      deck: [],
      hand: [],
      grave: [],
      banished: [],
      monsters: Array.from({ length: MONSTER_ZONES }, () => null),
      spellTraps: Array.from({ length: ST_ZONES }, () => null),
      field: null,
      statuses: {},
      cardsPlayedThisTurn: 0,
      drawPenalty: 0,
      energyNext: 0,
    };
  }

  private makeMonster(card: CardInst, position: 'atk' | 'def', summonedTurn: number): MonsterState {
    return {
      card,
      position,
      atkMod: 0,
      defMod: 0,
      tempAtk: 0,
      tempDef: 0,
      damage: 0,
      statuses: hasKeyword(card, 'stealth') ? { stealth: 2 } : {},
      summonedTurn,
      hasAttacked: false,
      positionChanged: false,
      attackTarget: null,
      targetLocked: false,
      reviveUsed: false,
      summonPlayedBefore: 0,
      age: 0,
    };
  }

  private log(msg: string): void {
    this.state.log.push(`[T${this.state.turn}] ${msg}`);
    if (this.state.log.length > 300) this.state.log.shift();
  }

  // ───────────────────────── 명령 (플레이어 입력) ─────────────────────────

  /** 카드 사용 가능 여부 + 필요한 추가 입력(제물, 대상) */
  playRequirement(uid: number): PlayRequirement {
    const fail = (reason: string): PlayRequirement => ({ ok: false, reason, tributes: 0, choice: null });
    if (!this.acceptingInput()) return fail('지금은 카드를 사용할 수 없습니다.');
    const p = this.state.player;
    const card = p.hand.find((c) => c.uid === uid);
    if (!card) return fail('패에 없는 카드입니다.');
    const def = card.def;
    if (hasKeyword(card, 'unplayable')) return fail('사용할 수 없는 카드입니다.');
    if (hasKeyword(card, 'unique') && this.state.usage[`U|${def.id}`]) return fail('「유일」 카드는 듀얼당 1번만 사용할 수 있습니다.');
    if (p.energy < def.cost) return fail('에너지가 부족합니다.');
    if (def.kind === 'monster') {
      const need = tributesRequired(def.level);
      const have = monstersOf(this.state, 'player').length;
      if (need > 0) {
        if (have < need) return fail(`제물이 ${need}체 필요합니다.`);
        return { ok: true, tributes: need, choice: null };
      }
      if (freeMonsterZone(p) < 0) return fail('몬스터 존이 가득 찼습니다.');
      return { ok: true, tributes: 0, choice: null };
    }
    if (def.kind === 'trap') {
      if (freeSTZone(p) < 0) return fail('마법·함정 존이 가득 찼습니다.');
      return { ok: true, tributes: 0, choice: null };
    }
    if (def.spellType === 'continuous' && freeSTZone(p) < 0) return fail('마법·함정 존이 가득 찼습니다.');
    // 여러 효과 슬롯(각인 카드)도 대상 선택은 하나: 발동 블록 전체에서 찾는다
    const choice = choiceForEffects(def.effects.filter((b) => b.trigger.id === 'onPlay').flatMap((b) => b.effects));
    if (choice) {
      const anyValid = this.allChoiceRefs().some((r) => isChoiceValid(this.state, 'player', choice, r));
      if (!anyValid) return fail('선택할 수 있는 대상이 없습니다.');
    }
    return { ok: true, tributes: 0, choice };
  }

  private allChoiceRefs(): TargetRef[] {
    const refs: TargetRef[] = [{ kind: 'duelist', side: 'enemy' }];
    for (const side of ['player', 'enemy'] as const) for (const m of monstersOf(this.state, side)) refs.push({ kind: 'monster', uid: m.card.uid });
    return refs;
  }

  isValidChoice(uid: number, ref: TargetRef): boolean {
    const req = this.playRequirement(uid);
    if (!req.ok || !req.choice) return false;
    return isChoiceValid(this.state, 'player', req.choice, ref);
  }

  playCard(cmd: PlayCommand): CommandResult {
    const req = this.playRequirement(cmd.uid);
    if (!req.ok) return { ok: false, reason: req.reason };
    const p = this.state.player;
    const card = p.hand.find((c) => c.uid === cmd.uid)!;
    const def = card.def;
    if (req.tributes > 0) {
      const tribs = cmd.tributes ?? [];
      const unique = new Set(tribs);
      if (unique.size !== req.tributes) return { ok: false, reason: `제물 ${req.tributes}체를 선택하세요.` };
      for (const t of unique) {
        const loc = findMonster(this.state, t);
        if (!loc || loc.side !== 'player') return { ok: false, reason: '잘못된 제물입니다.' };
      }
    }
    if (req.choice) {
      if (!cmd.target || !isChoiceValid(this.state, 'player', req.choice, cmd.target)) return { ok: false, reason: '대상을 선택하세요.' };
    }
    // 비용 지불 + 패에서 제거
    p.energy -= def.cost;
    p.hand = p.hand.filter((c) => c.uid !== card.uid);
    const playedBefore = p.cardsPlayedThisTurn;
    p.cardsPlayedThisTurn++;
    if (hasKeyword(card, 'unique')) this.state.usage[`U|${def.id}`] = 1;
    this.state.stats.playsByCard[def.id] = (this.state.stats.playsByCard[def.id] ?? 0) + 1;
    this.log(`플레이어: 「${def.name}」 사용`);
    const actions: Action[] = [];
    if (def.kind === 'monster') {
      const tribs = cmd.tributes ?? [];
      let zone = cmd.zone ?? -1;
      if (zone < 0 || (p.monsters[zone] && !tribs.includes(p.monsters[zone]!.card.uid))) {
        zone = freeMonsterZone(p);
        if (zone < 0 && tribs.length > 0) zone = findMonster(this.state, tribs[0])!.zone;
      }
      actions.push({ t: 'summon', side: 'player', card, zone, tributes: tribs, special: false, position: defaultSummonPosition(def), playedBefore });
    } else if (def.kind === 'trap') {
      let zone = cmd.zone ?? -1;
      if (zone < 0 || p.spellTraps[zone]) zone = freeSTZone(p);
      actions.push({ t: 'setCard', side: 'player', card, zone });
    } else {
      actions.push({ t: 'activateSpell', side: 'player', card, chosen: cmd.target, playedBefore });
    }
    this.queue.pushBack({ t: 'gainEnergy', side: 'player', n: 0 }, ...actions);
    return { ok: true };
  }

  changePosition(uid: number): CommandResult {
    if (!this.acceptingInput()) return { ok: false, reason: '지금은 할 수 없습니다.' };
    const loc = findMonster(this.state, uid);
    if (!loc || loc.side !== 'player') return { ok: false, reason: '내 몬스터가 아닙니다.' };
    if (!canChangePosition(loc.mon)) {
      return { ok: false, reason: (loc.mon.statuses.seal ?? 0) > 0 ? '봉인된 몬스터입니다.' : '이번 턴에는 이미 표시 형식을 바꿨습니다.' };
    }
    this.queue.pushBack({ t: 'changePosition', uid, position: 'toggle', free: false });
    return { ok: true };
  }

  /** 공격 대상 지정 (계획 단계 — 즉시 상태에 반영, 연출 없음) */
  setAttackTarget(uid: number, target: AttackTarget | null): CommandResult {
    if (!this.acceptingInput()) return { ok: false, reason: '지금은 할 수 없습니다.' };
    const loc = findMonster(this.state, uid);
    if (!loc || loc.side !== 'player') return { ok: false, reason: '내 몬스터가 아닙니다.' };
    if (!canMonsterAttack(this.state, loc.mon)) {
      if (loc.mon.position !== 'atk') return { ok: false, reason: '수비 표시 몬스터는 공격할 수 없습니다.' };
      if ((loc.mon.statuses.seal ?? 0) > 0) return { ok: false, reason: '봉인된 몬스터는 공격할 수 없습니다.' };
      return { ok: false, reason: '이번 턴에 소환된 몬스터는 공격할 수 없습니다. (속공 제외)' };
    }
    if (target && !isValidAttackTarget(this.state, 'player', target)) {
      return { ok: false, reason: target.kind === 'direct' ? '상대 필드에 몬스터가 있어 직접 공격할 수 없습니다.' : '그 몬스터는 공격할 수 없습니다.' };
    }
    loc.mon.attackTarget = target;
    loc.mon.targetLocked = true;
    return { ok: true };
  }

  endTurn(): CommandResult {
    if (!this.acceptingInput()) return { ok: false, reason: '지금은 턴을 종료할 수 없습니다.' };
    this.state.phase = 'battle';
    this.queue.pushBack({ t: 'battlePhase', side: 'player' }, { t: 'endTurn', side: 'player' }, { t: 'startTurn', side: 'enemy' });
    return { ok: true };
  }

  // ───────────────────────── 디버그 명령 ─────────────────────────

  debug(action: Action): void {
    this.queue.pushBack(action);
  }

  // ───────────────────────── 트리거 디스패치 ─────────────────────────

  private fieldCards(side: Side): CardInst[] {
    const d = duelist(this.state, side);
    const out: CardInst[] = [];
    for (const m of d.monsters) if (m) out.push(m.card);
    for (const s of d.spellTraps) if (s && !s.faceDown) out.push(s.card);
    if (d.field && !d.field.faceDown) out.push(d.field.card);
    if (side === 'player') out.push(...this.relicCards);
    return out;
  }

  private isOnField(uid: number): boolean {
    if (this.relicIds.has(uid)) return true;
    if (findMonster(this.state, uid)) return true;
    const st = findSpellTrap(this.state, uid);
    return !!st && !st.st.faceDown;
  }

  private effectActionsFor(card: CardInst, side: Side, trig: TriggerId, ev: GameEvent, extra?: Partial<EffectCtx>): Action[] {
    const out: Action[] = [];
    card.def.effects.forEach((block, i) => {
      if (block.trigger.id !== trig) return;
      const ctx: EffectCtx = { side, sourceUid: card.uid, source: card, trigger: ev, ...extra };
      out.push({ t: 'resolveEffect', block, ctx, blockKey: `${card.uid}:${i}` });
    });
    return out;
  }

  private dispatch(ev: GameEvent): void {
    const acts: Action[] = [];
    switch (ev.e) {
      case 'summoned': {
        const loc = findMonster(this.state, ev.uid);
        if (loc) acts.push(...this.effectActionsFor(loc.mon.card, ev.side, 'onSummon', ev, { playedBefore: loc.mon.summonPlayedBefore }));
        for (const c of this.fieldCards(ev.side)) if (c.uid !== ev.uid) acts.push(...this.effectActionsFor(c, ev.side, 'onAllySummon', ev));
        break;
      }
      case 'destroyed': {
        acts.push(...this.effectActionsFor(ev.card, ev.side, 'onDestroyed', ev));
        if (ev.card.def.kind === 'monster') {
          for (const c of this.fieldCards(ev.side)) acts.push(...this.effectActionsFor(c, ev.side, 'onAllyDestroyed', ev));
        }
        break;
      }
      case 'tributed':
        acts.push(...this.effectActionsFor(ev.card, ev.side, 'onTributed', ev));
        break;
      case 'attackDeclared': {
        const a = findMonster(this.state, ev.attackerUid);
        if (a) acts.push(...this.effectActionsFor(a.mon.card, ev.side, 'onAttack', ev));
        if (ev.target.kind === 'monster') {
          const d = findMonster(this.state, ev.target.uid);
          if (d) acts.push(...this.effectActionsFor(d.mon.card, d.side, 'onAttacked', ev));
        }
        break;
      }
      case 'turnStart':
        for (const c of this.fieldCards(ev.side)) acts.push(...this.effectActionsFor(c, ev.side, 'onTurnStart', ev));
        break;
      case 'turnEnd':
        for (const c of this.fieldCards(ev.side)) acts.push(...this.effectActionsFor(c, ev.side, 'onTurnEnd', ev));
        break;
      case 'damaged':
        for (const c of this.fieldCards(ev.side)) acts.push(...this.effectActionsFor(c, ev.side, 'onDamaged', ev));
        break;
      case 'battleWon': {
        const a = findMonster(this.state, ev.uid);
        if (a) acts.push(...this.effectActionsFor(a.mon.card, ev.side, 'onBattleWin', ev));
        break;
      }
      case 'spellActivated':
      case 'trapActivated':
        break;
    }
    // 함정 창(체인)이 먼저 열리고, 그 다음 유발 효과가 해결된다
    const window = TRAP_WINDOW_FOR_EVENT[ev.e];
    const chainId = ev.e === 'spellActivated' || ev.e === 'trapActivated' ? ev.chainId : undefined;
    if (window) this.front({ t: 'respond', responder: other(ev.side), ev, chainId }, ...acts);
    else if (acts.length) this.front(...acts);
  }

  /** responder 쪽에서 ev에 반응할 수 있는 첫 번째 세트 함정 */
  private chainLinks(chainId: number | undefined): ChainLink[] {
    if (chainId === undefined) return [];
    return this.state.chain.filter((l) => l.chainId === chainId);
  }

  private findResponder(responder: Side, ev: GameEvent, chainId: number | undefined): { uid: number; blockIndex: number } | null {
    const trig = TRAP_WINDOW_FOR_EVENT[ev.e];
    if (!trig) return null;
    const d = duelist(this.state, responder);
    for (const s of d.spellTraps) {
      if (!s || !s.faceDown || s.card.def.kind !== 'trap') continue;
      if (s.setTurn >= this.state.halfTurn) continue; // 세팅한 턴에는 발동 불가
      const idx = s.card.def.effects.findIndex((b) => b.trigger.id === trig);
      if (idx < 0) continue;
      const block = s.card.def.effects[idx];
      const ctx: EffectCtx = { side: responder, sourceUid: s.card.uid, source: s.card, trigger: ev };
      // 확률 조건은 발동 판정에서 굴리지 않는다 (해결 시 판정)
      const condsNoChance = block.conditions?.filter((c) => c.id !== 'chance');
      if (!checkConditions(this.state, ctx, condsNoChance, () => 0)) continue;
      // 무효 계열은 무효로 할 체인이 있어야 의미가 있다
      if (block.effects.some((e) => e.id === 'negate') && this.chainLinks(chainId).length === 0) continue;
      if (block.effects.some((e) => e.id === 'negateAttack') && !this.state.pendingAttack) continue;
      return { uid: s.card.uid, blockIndex: idx };
    }
    return null;
  }

  // ───────────────────────── 액션 해결 ─────────────────────────

  private resolve(a: Action): void {
    const st = this.state;
    switch (a.t) {
      // ── 턴 진행 ──
      case 'startTurn': {
        st.active = a.side;
        st.halfTurn++;
        this.actionsThisTurn = 0;
        if (a.side === 'player') {
          st.turn++;
          st.stats.turns = st.turn;
        }
        for (const k of Object.keys(st.usage)) if (k.startsWith('T|')) delete st.usage[k];
        const d = duelist(st, a.side);
        d.cardsPlayedThisTurn = 0;
        for (const m of monstersOf(st, a.side)) {
          m.hasAttacked = false;
          m.positionChanged = false;
        }
        this.emit({ v: 'turnBanner', side: a.side, turn: st.turn });
        const regen: Action[] = [];
        for (const m of monstersOf(st, a.side)) {
          const r = keywordValue(m.card, 'regen');
          if (r > 0) regen.push({ t: 'healLp', side: a.side, amount: r * 100 });
        }
        if (a.side === 'player') {
          st.phase = 'main';
          d.energy = Math.max(0, d.energyPerTurn + d.energyNext);
          d.energyNext = 0;
          this.emit({ v: 'energy', side: 'player', value: d.energy });
          const n = Math.max(0, d.drawPerTurn - d.drawPenalty);
          d.drawPenalty = 0;
          for (const m of monstersOf(st, 'player')) {
            if (m.targetLocked && m.attackTarget) continue;
            m.targetLocked = false;
          }
          this.front({ t: 'draw', side: 'player', n }, ...regen, { t: 'trigger', ev: { e: 'turnStart', side: 'player' } }, { t: 'planEnemy' });
        } else {
          st.phase = 'enemyTurn';
          this.front(
            ...regen,
            { t: 'trigger', ev: { e: 'turnStart', side: 'enemy' } },
            { t: 'enemyAct' },
            { t: 'battlePhase', side: 'enemy' },
            { t: 'endTurn', side: 'enemy' },
            { t: 'startTurn', side: 'player' },
          );
        }
        this.log(`${a.side === 'player' ? '플레이어' : '적'} 턴 시작`);
        break;
      }
      case 'endTurn': {
        st.phase = 'end';
        this.front({ t: 'trigger', ev: { e: 'turnEnd', side: a.side } }, { t: 'endTurnCleanup', side: a.side });
        break;
      }
      case 'endTurnCleanup': {
        const d = duelist(st, a.side);
        if (a.side === 'enemy') {
          for (const ch of enemyStanceChanges(st)) this.front({ t: 'changePosition', uid: ch.uid, position: ch.position, free: true });
        }
        if (a.side === 'player') {
          const discard: number[] = [];
          const keep: CardInst[] = [];
          for (const c of d.hand) {
            if (hasKeyword(c, 'ethereal')) {
              d.banished.push(c);
              this.emit({ v: 'move', side: 'player', uid: c.uid, to: 'banished' });
            } else if (hasKeyword(c, 'sticky')) {
              keep.push(c);
              this.front({ t: 'damageLp', side: 'player', amount: 200, isCost: true });
              this.emit({ v: 'message', text: `「${c.def.name}」 고착 — LP 200 손실`, tone: 'bad' });
            } else if (hasKeyword(c, 'retain')) keep.push(c);
            else {
              d.grave.push(c);
              discard.push(c.uid);
            }
          }
          d.hand = keep;
          if (discard.length) this.emit({ v: 'discard', side: 'player', uids: discard });
        }
        // 이번 턴 한정 보정 해제 (양측)
        for (const side of ['player', 'enemy'] as const) {
          for (const m of monstersOf(st, side)) {
            if (m.tempAtk || m.tempDef) {
              const da = -m.tempAtk;
              const dd = -m.tempDef;
              m.tempAtk = 0;
              m.tempDef = 0;
              this.emit({ v: 'stat', uid: m.card.uid, atkDelta: da, defDelta: dd });
            }
          }
        }
        // 필드 수명 (자괴)
        for (const m of monstersOf(st, a.side)) {
          m.age++;
          const doom = keywordValue(m.card, 'doom');
          if (doom > 0 && m.age >= doom) {
            this.emit({ v: 'message', text: `「${m.card.def.name}」 자괴!`, tone: 'bad' });
            this.front({ t: 'destroy', uid: m.card.uid, byBattle: false }, { t: 'checkDeaths' });
          }
        }
        for (const sz of [...d.spellTraps, d.field]) {
          if (!sz || sz.faceDown) continue;
          sz.age = (sz.age ?? 0) + 1;
          const doom = keywordValue(sz.card, 'doom');
          if (doom > 0 && sz.age >= doom) {
            this.emit({ v: 'message', text: `「${sz.card.def.name}」 자괴!`, tone: 'bad' });
            this.front({ t: 'destroySet', uid: sz.card.uid });
          }
        }
        // 상태 감소 (주인의 턴 종료 시)
        for (const m of monstersOf(st, a.side)) {
          for (const k of Object.keys(m.statuses) as (keyof typeof m.statuses)[]) {
            const v = (m.statuses[k] ?? 0) - 1;
            if (v <= 0) delete m.statuses[k];
            else m.statuses[k] = v;
            this.emit({ v: 'status', target: { kind: 'monster', uid: m.card.uid }, status: k, value: Math.max(0, v) });
          }
        }
        for (const k of Object.keys(d.statuses) as (keyof typeof d.statuses)[]) {
          const v = (d.statuses[k] ?? 0) - 1;
          if (v <= 0) delete d.statuses[k];
          else d.statuses[k] = v;
          this.emit({ v: 'status', target: { kind: 'duelist', side: a.side }, status: k, value: Math.max(0, v) });
        }
        break;
      }
      case 'battlePhase': {
        st.phase = a.side === 'player' ? 'battle' : 'enemyTurn';
        const attackers = duelist(st, a.side).monsters.filter((m): m is MonsterState => m !== null);
        const acts: Action[] = attackers.map((m) => ({ t: 'queuedAttack', side: a.side, uid: m.card.uid }) as Action);
        this.front(...acts);
        break;
      }
      case 'queuedAttack': {
        const loc = findMonster(st, a.uid);
        if (!loc || loc.side !== a.side) break;
        const mon = loc.mon;
        if (!canMonsterAttack(st, mon)) break;
        let target: AttackTarget | null = null;
        if (a.side === 'player') {
          target = mon.attackTarget;
          if (target && !isValidAttackTarget(st, 'player', target)) target = bestAttackTarget(st, 'player', mon, false);
        } else {
          target = bestAttackTarget(st, 'enemy', mon, true);
        }
        if (!target) break;
        this.front({ t: 'declareAttack', side: a.side, attackerUid: a.uid, target });
        break;
      }
      case 'enemyAct':
        this.resolveEnemyAct();
        break;
      case 'bossPhase':
        this.resolveBossPhase();
        break;
      case 'planEnemy': {
        const move = chooseEnemyMove(st, this.enemyDef, this.rng);
        st.intent = move ? buildIntent(move) : { moveId: 'idle', label: '관망', steps: [] };
        this.emit({ v: 'intent' });
        break;
      }
      case 'enemyStance':
        for (const ch of enemyStanceChanges(st)) this.front({ t: 'changePosition', uid: ch.uid, position: ch.position, free: true });
        break;

      // ── 카드 이동 ──
      case 'draw': {
        const acts: Action[] = [];
        for (let i = 0; i < a.n; i++) acts.push({ t: 'drawOne', side: a.side });
        this.front(...acts);
        break;
      }
      case 'drawOne': {
        const d = duelist(st, a.side);
        if (d.deck.length === 0) {
          if (d.grave.length === 0) {
            this.emit({ v: 'message', text: '덱과 묘지가 모두 비었다!', tone: 'warn' });
            break;
          }
          d.deck = this.rng.shuffle(d.grave.splice(0));
          this.emit({ v: 'reshuffle', side: a.side, count: d.deck.length });
        }
        const c = d.deck.pop()!;
        if (d.hand.length >= HAND_LIMIT) {
          d.grave.push(c);
          this.emit({ v: 'burn', side: a.side, uid: c.uid });
        } else {
          d.hand.push(c);
          this.emit({ v: 'draw', side: a.side, uid: c.uid });
        }
        break;
      }
      case 'addToHand': {
        const d = duelist(st, a.side);
        for (let i = 0; i < a.count; i++) {
          const c = this.newCard(a.cardId, a.side);
          if (d.hand.length >= HAND_LIMIT) {
            d.grave.push(c);
            this.emit({ v: 'burn', side: a.side, uid: c.uid });
          } else {
            d.hand.push(c);
            this.emit({ v: 'draw', side: a.side, uid: c.uid });
          }
        }
        break;
      }
      case 'addToDeck': {
        const d = duelist(st, a.side);
        for (let i = 0; i < a.count; i++) {
          const c = this.newCard(a.cardId, a.side);
          d.deck.splice(this.rng.int(0, d.deck.length), 0, c);
        }
        this.emit({ v: 'message', text: `덱에 「${getCardDef(a.cardId).name}」 ${a.count}장이 섞였다.`, tone: 'bad' });
        break;
      }
      case 'mill': {
        const d = duelist(st, a.side);
        for (let i = 0; i < a.n && d.deck.length > 0; i++) {
          const c = d.deck.pop()!;
          d.grave.push(c);
          this.emit({ v: 'move', side: a.side, uid: c.uid, to: 'grave' });
        }
        break;
      }
      case 'discardHand':
        break;

      // ── 카드 사용 ──
      case 'summon':
        this.resolveSummon(a);
        break;
      case 'tribute': {
        const loc = findMonster(st, a.uid);
        if (!loc) break;
        this.removeMonster(loc.side, loc.zone, 'grave');
        this.emit({ v: 'tribute', side: loc.side, uid: a.uid });
        this.front({ t: 'trigger', ev: { e: 'tributed', side: loc.side, card: loc.mon.card } });
        break;
      }
      case 'setCard': {
        const d = duelist(st, a.side);
        let zone = a.zone;
        if (zone < 0 || d.spellTraps[zone]) zone = freeSTZone(d);
        if (zone < 0) {
          d.grave.push(a.card);
          this.emit({ v: 'message', text: '세팅할 자리가 없다!', tone: 'warn' });
          break;
        }
        d.spellTraps[zone] = { card: a.card, faceDown: true, setTurn: st.halfTurn };
        this.emit({ v: 'set', side: a.side, uid: a.card.uid, zone });
        this.log(`${a.side === 'player' ? '플레이어' : '적'}: 카드 세팅`);
        break;
      }
      case 'activateSpell':
        this.resolveActivateSpell(a.side, a.card, a.chosen, a.playedBefore);
        break;
      case 'cleanupResolving': {
        const idx = st.resolving.findIndex((c) => c.uid === a.uid);
        if (idx >= 0) {
          const [c] = st.resolving.splice(idx, 1);
          this.sendToGraveOrBanish(c);
        }
        break;
      }

      // ── 체인 / 트리거 ──
      case 'trigger':
        this.dispatch(a.ev);
        break;
      case 'respond': {
        if (a.chainId !== undefined && this.chainLinks(a.chainId).length >= MAX_CHAIN) {
          this.front({ t: 'resolveChain', chainId: a.chainId });
          break;
        }
        const r = this.findResponder(a.responder, a.ev, a.chainId);
        if (r) this.front({ t: 'activateTrap', side: a.responder, uid: r.uid, blockIndex: r.blockIndex, ev: a.ev, chainId: a.chainId });
        else if (a.chainId !== undefined && this.chainLinks(a.chainId).length > 0) this.front({ t: 'resolveChain', chainId: a.chainId });
        break;
      }
      case 'activateTrap': {
        const loc = findSpellTrap(st, a.uid);
        if (!loc || !loc.st.faceDown) break;
        loc.st.faceDown = false;
        const card = loc.st.card;
        const chainId = a.chainId ?? st.nextChainId++;
        const chainIndex = this.chainLinks(chainId).length + 1;
        const link: ChainLink = {
          chainId,
          side: a.side,
          card,
          blockIndex: a.blockIndex,
          ctx: { side: a.side, sourceUid: card.uid, source: card, trigger: a.ev, chainIndex, chainId },
          negated: false,
          kind: 'trap',
        };
        st.chain.push(link);
        this.emit({ v: 'activate', side: a.side, uid: card.uid, kind: 'trap' });
        this.emit({ v: 'chainAdd', index: chainIndex, side: a.side, uid: card.uid, name: card.def.name });
        if (a.side === 'enemy') {
          const lines = ENEMY_LINES[this.enemyDef.id]?.trap;
          if (lines?.length && this.rng.chance(0.6)) this.emit({ v: 'speech', side: 'enemy', text: this.rng.pick(lines) });
        } else if (this.rng.chance(0.5)) {
          this.emit({ v: 'speech', side: 'player', text: this.rng.pick(PLAYER_LINES.trap) });
        }
        this.log(`${a.side === 'player' ? '플레이어' : '적'}: 함정 「${card.def.name}」 발동 (체인 ${chainIndex})`);
        this.front({ t: 'trigger', ev: { e: 'trapActivated', side: a.side, uid: card.uid, chainId } });
        break;
      }
      case 'resolveChain': {
        const links = this.chainLinks(a.chainId);
        const link = links[links.length - 1];
        if (!link) {
          if (st.chain.length === 0) this.emit({ v: 'chainClear' });
          break;
        }
        // 해결을 시작하는 링크는 체인에서 꺼낸다 (아래 링크는 무효 대상 판정을 위해 남는다)
        st.chain.splice(st.chain.indexOf(link), 1);
        this.emit({ v: 'chainResolve', index: link.ctx.chainIndex ?? 1, negated: link.negated });
        const block = link.blockIndex >= 0 ? link.card.def.effects[link.blockIndex] : null;
        const finish: Action = { t: 'finishLink', side: link.side, uid: link.card.uid, kind: link.kind, negated: link.negated, chainId: link.chainId };
        if (!link.negated && block) {
          // 같은 발동 타이밍의 효과 블록은 모두 이 링크에서 순서대로 해결된다 (각인 카드의 다중 슬롯)
          const acts: Action[] = [];
          link.card.def.effects.forEach((b, i) => {
            if (i === link.blockIndex || (i > link.blockIndex && b.trigger.id === block.trigger.id)) {
              acts.push({ t: 'resolveEffect', block: b, ctx: link.ctx, blockKey: `${link.card.uid}:${i}` });
            }
          });
          this.front(...acts, finish);
        } else {
          this.front(finish);
        }
        break;
      }
      case 'finishLink': {
        if (a.kind === 'spell') {
          const r = st.resolving.findIndex((c) => c.uid === a.uid);
          if (r >= 0) {
            const [c] = st.resolving.splice(r, 1);
            this.sendToGraveOrBanish(c);
          } else if (a.negated) {
            this.removeSpellTrap(a.uid);
          }
        } else {
          const loc = findSpellTrap(st, a.uid);
          if (loc && (loc.st.card.def.trapType !== 'continuous' || a.negated)) this.removeSpellTrap(a.uid);
        }
        if (this.chainLinks(a.chainId).length > 0) this.front({ t: 'resolveChain', chainId: a.chainId });
        else if (st.chain.length === 0) this.emit({ v: 'chainClear' });
        break;
      }
      case 'resolveEffect':
        this.resolveEffectBlock(a.block, a.ctx, a.blockKey);
        break;

      // ── 전투 ──
      case 'declareAttack': {
        const loc = findMonster(st, a.attackerUid);
        if (!loc || loc.side !== a.side) break;
        loc.mon.hasAttacked = true;
        if (loc.mon.statuses.stealth) {
          delete loc.mon.statuses.stealth;
          this.emit({ v: 'status', target: { kind: 'monster', uid: a.attackerUid }, status: 'stealth', value: 0 });
        }
        st.pendingAttack = { side: a.side, attackerUid: a.attackerUid, target: a.target, negated: false };
        this.emit({ v: 'attackDeclare', side: a.side, attacker: a.attackerUid, target: a.target });
        this.front({ t: 'trigger', ev: { e: 'attackDeclared', side: a.side, attackerUid: a.attackerUid, target: a.target } }, { t: 'performAttack' });
        break;
      }
      case 'performAttack':
        this.resolvePerformAttack();
        break;

      // ── 원시 효과 ──
      case 'damageLp': {
        const d = duelist(st, a.side);
        let amount = a.amount;
        if (!a.isCost && (d.statuses.vulnerable ?? 0) > 0) amount *= 1.5;
        amount = roundTo100(amount);
        if (amount <= 0) break;
        const from = d.lp;
        d.lp = Math.max(0, d.lp - amount);
        this.emit({ v: 'lp', side: a.side, from, to: d.lp, source: a.sourceUid });
        if (a.side === 'enemy' && a.sourceDefId) st.stats.damageByCard[a.sourceDefId] = (st.stats.damageByCard[a.sourceDefId] ?? 0) + (from - d.lp);
        this.log(`${a.side === 'player' ? '플레이어' : '적'} LP ${from} → ${d.lp}`);
        if (this.checkWin()) break;
        if (a.side === 'enemy') this.checkBossPhase();
        if (!a.isCost) this.front({ t: 'trigger', ev: { e: 'damaged', side: a.side, amount } });
        break;
      }
      case 'healLp': {
        const d = duelist(st, a.side);
        const from = d.lp;
        d.lp = Math.min(d.maxLp, d.lp + a.amount);
        if (d.lp !== from) this.emit({ v: 'lp', side: a.side, from, to: d.lp });
        break;
      }
      case 'damageMonster': {
        const loc = findMonster(st, a.uid);
        if (!loc) break;
        loc.mon.damage += a.amount;
        this.emit({ v: 'monsterDamage', uid: a.uid, amount: a.amount, source: a.sourceUid });
        if (loc.side === 'enemy' && a.sourceDefId) st.stats.damageByCard[a.sourceDefId] = (st.stats.damageByCard[a.sourceDefId] ?? 0) + a.amount;
        if (effectiveDef(st, loc.mon) <= 0) this.front({ t: 'destroy', uid: a.uid, byBattle: false });
        break;
      }
      case 'destroy':
        this.resolveDestroy(a.uid, a.byBattle);
        break;
      case 'destroySet': {
        const loc = findSpellTrap(st, a.uid);
        if (!loc) break;
        this.emit({ v: 'destroy', side: loc.side, uid: a.uid, byBattle: false });
        this.removeSpellTrap(a.uid);
        this.front({ t: 'trigger', ev: { e: 'destroyed', side: loc.side, card: loc.st.card, byBattle: false } });
        break;
      }
      case 'banish': {
        const loc = findMonster(st, a.uid);
        if (!loc) break;
        this.emit({ v: 'destroy', side: loc.side, uid: a.uid, byBattle: false });
        this.removeMonster(loc.side, loc.zone, 'banished');
        break;
      }
      case 'bounce': {
        const loc = findMonster(st, a.uid);
        if (!loc) break;
        const d = duelist(st, loc.side);
        d.monsters[loc.zone] = null;
        const c = loc.mon.card;
        if (c.def.pool === 'token') {
          this.emit({ v: 'destroy', side: loc.side, uid: c.uid, byBattle: false });
        } else if (loc.side === 'player' && d.hand.length < HAND_LIMIT) {
          d.hand.push(c);
          this.emit({ v: 'move', side: loc.side, uid: c.uid, to: 'hand' });
        } else if (loc.side === 'player') {
          d.grave.push(c);
          this.emit({ v: 'move', side: loc.side, uid: c.uid, to: 'grave' });
        } else {
          // 적은 패가 없다: 되돌려진 카드는 퇴장
          this.emit({ v: 'move', side: loc.side, uid: c.uid, to: 'hand' });
        }
        break;
      }
      case 'modStat': {
        const loc = findMonster(st, a.uid);
        if (!loc) break;
        if (a.duration === 'turn') {
          loc.mon.tempAtk += a.atk;
          loc.mon.tempDef += a.def;
        } else {
          loc.mon.atkMod += a.atk;
          loc.mon.defMod += a.def;
        }
        this.emit({ v: 'stat', uid: a.uid, atkDelta: a.atk, defDelta: a.def });
        break;
      }
      case 'setStatus': {
        if (a.target.kind === 'monster') {
          const loc = findMonster(st, a.target.uid);
          if (!loc) break;
          loc.mon.statuses[a.status] = Math.max(loc.mon.statuses[a.status] ?? 0, a.turns);
          if (a.status === 'seal') {
            loc.mon.attackTarget = null;
          }
        } else if (a.target.kind === 'duelist') {
          const d = duelist(st, a.target.side);
          d.statuses[a.status] = Math.max(d.statuses[a.status] ?? 0, a.turns);
        } else break;
        this.emit({ v: 'status', target: a.target, status: a.status, value: a.turns });
        break;
      }
      case 'gainEnergy': {
        const d = duelist(st, a.side);
        d.energy += a.n;
        this.emit({ v: 'energy', side: a.side, value: d.energy });
        break;
      }
      case 'repair': {
        const loc = findMonster(st, a.uid);
        if (!loc || loc.mon.damage <= 0) break;
        const amt = Math.min(loc.mon.damage, a.amount);
        loc.mon.damage -= amt;
        this.emit({ v: 'monsterRepair', uid: a.uid, amount: amt });
        break;
      }
      case 'changePosition': {
        const loc = findMonster(st, a.uid);
        if (!loc) break;
        const next = a.position === 'toggle' ? (loc.mon.position === 'atk' ? 'def' : 'atk') : a.position;
        if (next === loc.mon.position) break;
        loc.mon.position = next;
        if (!a.free) loc.mon.positionChanged = true;
        if (next === 'def') {
          loc.mon.attackTarget = null;
          loc.mon.targetLocked = false;
        }
        this.emit({ v: 'position', uid: a.uid, position: next });
        break;
      }
      case 'summonToken': {
        const acts: Action[] = [];
        const d = duelist(st, a.side);
        let free = d.monsters.filter((m) => m === null).length;
        for (let i = 0; i < a.count && free > 0; i++, free--) {
          acts.push({ t: 'summon', side: a.side, card: this.newCard(a.cardId, a.side), zone: -1, tributes: [], special: true, position: 'atk' });
        }
        this.front(...acts);
        break;
      }
      case 'revive': {
        const d = duelist(st, a.side);
        const acts: Action[] = [];
        let free = d.monsters.filter((m) => m === null).length;
        const candidates = d.grave.filter((c) => c.def.kind === 'monster').sort((x, y) => (y.def.atk ?? 0) - (x.def.atk ?? 0));
        for (let i = 0; i < a.count && free > 0 && i < candidates.length; i++, free--) {
          const c = candidates[i];
          d.grave.splice(d.grave.indexOf(c), 1);
          acts.push({ t: 'summon', side: a.side, card: c, zone: -1, tributes: [], special: true, position: 'atk' });
        }
        if (acts.length === 0) this.emit({ v: 'message', text: '묘지에 되살릴 몬스터가 없다.', tone: 'warn' });
        this.front(...acts);
        break;
      }
      case 'energyNext':
        duelist(st, a.side).energyNext += a.n;
        this.emit({ v: 'message', text: `다음 턴 에너지 ${a.n > 0 ? '+' : ''}${a.n}`, tone: a.n > 0 ? 'good' : 'bad' });
        break;
      case 'recover': {
        const d = duelist(st, a.side);
        for (let i = 0; i < a.count; i++) {
          let idx = -1;
          for (let k = d.grave.length - 1; k >= 0; k--) {
            if (d.grave[k].def.kind === 'monster') {
              idx = k;
              break;
            }
          }
          if (idx < 0 || d.hand.length >= HAND_LIMIT) break;
          const [c] = d.grave.splice(idx, 1);
          d.hand.push(c);
          this.emit({ v: 'move', side: a.side, uid: c.uid, to: 'hand' });
          this.log(`「${c.def.name}」 묘지에서 회수`);
        }
        break;
      }
      case 'cleanse': {
        const bad: StatusId[] = ['seal', 'vulnerable', 'weak'];
        const d = duelist(st, a.side);
        for (const m of monstersOf(st, a.side)) {
          for (const k of bad) {
            if (m.statuses[k]) {
              delete m.statuses[k];
              this.emit({ v: 'status', target: { kind: 'monster', uid: m.card.uid }, status: k, value: 0 });
            }
          }
        }
        for (const k of bad) {
          if (d.statuses[k]) {
            delete d.statuses[k];
            this.emit({ v: 'status', target: { kind: 'duelist', side: a.side }, status: k, value: 0 });
          }
        }
        this.emit({ v: 'message', text: '정화!', tone: 'good' });
        break;
      }
      case 'discardRandom': {
        const d = duelist(st, a.side);
        const uids: number[] = [];
        for (let i = 0; i < a.n; i++) {
          const pool = d.hand.filter((c) => !hasKeyword(c, 'sticky'));
          if (pool.length === 0) break;
          const c = this.rng.pick(pool);
          d.hand.splice(d.hand.indexOf(c), 1);
          d.grave.push(c);
          uids.push(c.uid);
        }
        if (uids.length) this.emit({ v: 'discard', side: a.side, uids });
        break;
      }
      case 'banishGrave': {
        const d = duelist(st, a.side);
        for (let i = 0; i < a.n && d.grave.length > 0; i++) {
          const c = d.grave.shift()!;
          d.banished.push(c);
          this.emit({ v: 'move', side: a.side, uid: c.uid, to: 'banished' });
        }
        break;
      }
      case 'drawPenalty':
        duelist(st, a.side).drawPenalty += a.n;
        this.emit({ v: 'message', text: `다음 턴 드로우 -${a.n}`, tone: 'bad' });
        break;
      case 'checkDeaths':
        for (const side of ['player', 'enemy'] as const) {
          for (const m of monstersOf(st, side)) if (m.damage > 0 && effectiveDef(st, m) <= 0) this.front({ t: 'destroy', uid: m.card.uid, byBattle: false });
        }
        break;
      case 'message':
        this.emit({ v: 'message', text: a.text, tone: a.tone });
        break;
      case 'speech':
        this.emit({ v: 'speech', side: a.side, text: a.text });
        break;

      // ── 디버그 ──
      case 'debugAddToHand':
        this.front({ t: 'addToHand', side: 'player', cardId: a.cardId, count: 1 });
        break;
      case 'debugEnemySummon': {
        const z = freeMonsterZone(st.enemy);
        if (z < 0) {
          this.emit({ v: 'message', text: '적 몬스터 존이 가득 찼습니다.', tone: 'warn' });
          break;
        }
        this.front({ t: 'summon', side: 'enemy', card: this.newCard(a.cardId, 'enemy'), zone: z, tributes: [], special: true, position: 'atk' });
        break;
      }
      case 'debugSetLp': {
        const d = duelist(st, a.side);
        const from = d.lp;
        d.lp = Math.max(0, Math.round(a.lp / 100) * 100);
        d.maxLp = Math.max(d.maxLp, d.lp);
        this.emit({ v: 'lp', side: a.side, from, to: d.lp });
        this.checkWin();
        break;
      }
    }
  }

  // ───────────────────────── 세부 해결기 ─────────────────────────

  private resolveSummon(a: Extract<Action, { t: 'summon' }>): void {
    const st = this.state;
    const d = duelist(st, a.side);
    const tribEvents: Action[] = [];
    let zone = a.zone;
    for (const t of a.tributes) {
      const loc = findMonster(st, t);
      if (!loc || loc.side !== a.side) continue;
      this.removeMonster(a.side, loc.zone, 'grave');
      this.emit({ v: 'tribute', side: a.side, uid: t });
      tribEvents.push({ t: 'trigger', ev: { e: 'tributed', side: a.side, card: loc.mon.card } });
      if (zone < 0) zone = loc.zone;
    }
    if (zone < 0 || d.monsters[zone]) zone = freeMonsterZone(d);
    if (zone < 0) {
      if (a.card.def.pool !== 'token') d.grave.push(a.card);
      this.emit({ v: 'message', text: '몬스터 존이 가득 차 소환에 실패했다!', tone: 'warn' });
      return;
    }
    const mon = this.makeMonster(a.card, a.position, st.halfTurn);
    mon.summonPlayedBefore = a.playedBefore ?? 0;
    d.monsters[zone] = mon;
    this.emit({ v: 'summon', side: a.side, uid: a.card.uid, zone, level: a.card.def.level ?? 1, special: a.special });
    if (a.position === 'def') this.emit({ v: 'position', uid: a.card.uid, position: 'def' });
    this.log(`${a.side === 'player' ? '플레이어' : '적'}: 「${a.card.def.name}」 소환`);
    if (a.side === 'player' && (a.card.def.level ?? 0) >= 7) {
      this.emit({ v: 'speech', side: 'player', text: this.rng.pick(PLAYER_LINES.bigSummon) });
    }
    this.front(...tribEvents, { t: 'trigger', ev: { e: 'summoned', side: a.side, uid: a.card.uid } });
  }

  private resolveActivateSpell(side: Side, card: CardInst, chosen: TargetRef | undefined, playedBefore: number): void {
    const st = this.state;
    const d = duelist(st, side);
    const def = card.def;
    if (def.spellType === 'field') {
      if (d.field) {
        const old = d.field.card;
        d.field = null;
        this.emit({ v: 'destroy', side, uid: old.uid, byBattle: false });
        this.sendToGraveOrBanish(old);
      }
      d.field = { card, faceDown: false, setTurn: st.halfTurn };
    } else if (def.spellType === 'continuous') {
      const z = freeSTZone(d);
      if (z < 0) {
        d.grave.push(card);
        this.emit({ v: 'message', text: '마법·함정 존이 가득 찼다!', tone: 'warn' });
        return;
      }
      d.spellTraps[z] = { card, faceDown: false, setTurn: st.halfTurn };
    } else {
      st.resolving.push(card);
    }
    this.emit({ v: 'activate', side, uid: card.uid, kind: 'spell' });
    const blockIndex = def.effects.findIndex((b) => b.trigger.id === 'onPlay');
    const chainId = st.nextChainId++;
    const link: ChainLink = {
      chainId,
      side,
      card,
      blockIndex,
      ctx: { side, sourceUid: card.uid, source: card, chosen, chainIndex: 1, chainId, playedBefore },
      negated: false,
      kind: 'spell',
    };
    st.chain.push(link);
    this.emit({ v: 'chainAdd', index: 1, side, uid: card.uid, name: def.name });
    this.log(`${side === 'player' ? '플레이어' : '적'}: 마법 「${def.name}」 발동`);
    this.front({ t: 'trigger', ev: { e: 'spellActivated', side, uid: card.uid, chainId } });
  }

  private resolveEffectBlock(block: EffectBlock, ctx: EffectCtx, blockKey?: string): void {
    const st = this.state;
    if (NEEDS_ON_FIELD[block.trigger.id] && !this.isOnField(ctx.sourceUid)) return;
    if (block.limit && blockKey) {
      const key = (block.limit === 'oncePerTurn' ? 'T|' : 'D|') + blockKey;
      if ((st.usage[key] ?? 0) >= 1) return;
      if (!checkConditions(st, ctx, block.conditions, () => this.rng.next())) return;
      st.usage[key] = 1;
    } else if (!checkConditions(st, ctx, block.conditions, () => this.rng.next())) {
      if (block.conditions?.length) this.emit({ v: 'message', text: `「${ctx.source.def.name}」 조건 불충족`, tone: 'info' });
      return;
    }
    const relicId = this.relicIds.get(ctx.sourceUid);
    if (relicId) this.emit({ v: 'relic', id: relicId, name: ctx.source.def.name });
    else this.emit({ v: 'effect', side: ctx.side, uid: ctx.sourceUid });
    const repeatable = block.trigger.id === 'onPlay' || block.trigger.id === 'onSummon';
    const reps = repeatable && hasKeyword(ctx.source, 'chain') && (ctx.playedBefore ?? 0) > 0 ? 2 : 1;
    if (reps > 1) this.emit({ v: 'message', text: '연쇄! 효과가 한 번 더 발동한다!', tone: 'good' });
    const collected: Action[] = [];
    this.frontBuffer = collected;
    try {
      for (let r = 0; r < reps; r++) {
        for (const spec of block.effects) {
          const info = EFFECTS[spec.id];
          const tspec = spec.target ?? info.defaultTarget;
          const targets: TargetRef[] = tspec ? TARGETS[tspec.id].resolve(st, ctx, tspec, this.rng) : [];
          info.apply(this, ctx, spec, targets);
        }
      }
    } finally {
      this.frontBuffer = null;
    }
    if (collected.length) this.queue.pushFront(...collected);
  }

  private resolvePerformAttack(): void {
    const st = this.state;
    const pa = st.pendingAttack;
    st.pendingAttack = null;
    if (!pa || pa.negated) return;
    const aLoc = findMonster(st, pa.attackerUid);
    if (!aLoc || aLoc.side !== pa.side || aLoc.mon.position !== 'atk') return;
    const attacker = aLoc.mon;
    const atkSide = pa.side;
    const defSide = other(atkSide);
    if (pa.target.kind === 'direct') {
      if (!isValidAttackTarget(st, atkSide, { kind: 'direct' })) {
        this.emit({ v: 'message', text: '상대 필드에 몬스터가 나타나 공격이 취소되었다!', tone: 'info' });
        return;
      }
      const calc = battleCalc(st, attacker, null);
      this.emit({ v: 'battle', side: atkSide, attacker: attacker.card.uid, target: pa.target, atkVal: calc.atkVal, defVal: 0, outcome: 'direct' });
      this.front({ t: 'damageLp', side: defSide, amount: calc.atkVal, sourceUid: attacker.card.uid, sourceDefId: attacker.card.def.id });
      return;
    }
    const dLoc = findMonster(st, pa.target.uid);
    if (!dLoc || dLoc.side !== defSide) {
      this.emit({ v: 'message', text: '공격 대상이 사라졌다!', tone: 'info' });
      return;
    }
    const defender = dLoc.mon;
    const calc = battleCalc(st, attacker, defender);
    const A = calc.atkVal;
    const D = calc.defVal;
    const pierce = hasKeyword(attacker.card, 'pierce');
    const acts: Action[] = [];
    let outcome: import('./visual').BattleOutcome = 'stalemate';
    let defenderDies = false;
    let attackerDies = false;
    if (defender.position === 'atk') {
      if (A > D) {
        outcome = 'defenderDestroyed';
        defenderDies = true;
        acts.push({ t: 'damageLp', side: defSide, amount: A - D, sourceUid: attacker.card.uid, sourceDefId: attacker.card.def.id });
      } else if (A < D) {
        outcome = 'attackerDestroyed';
        attackerDies = true;
        acts.push({ t: 'damageLp', side: atkSide, amount: D - A, sourceUid: defender.card.uid, sourceDefId: defender.card.def.id });
      } else if (A > 0) {
        outcome = 'bothDestroyed';
        defenderDies = true;
        attackerDies = true;
      }
    } else {
      if (A > D) {
        outcome = 'defenderDestroyed';
        defenderDies = true;
        if (pierce) acts.push({ t: 'damageLp', side: defSide, amount: A - D, sourceUid: attacker.card.uid, sourceDefId: attacker.card.def.id });
      } else if (A < D) {
        outcome = 'bounce';
        acts.push({ t: 'damageLp', side: atkSide, amount: D - A, sourceUid: defender.card.uid, sourceDefId: defender.card.def.id });
      }
    }
    this.emit({ v: 'battle', side: atkSide, attacker: attacker.card.uid, target: pa.target, atkVal: A, defVal: D, outcome });
    this.log(`전투: ${attacker.card.def.name}(${A}) → ${defender.card.def.name}(${D}) : ${outcome}`);
    if (defenderDies) acts.push({ t: 'destroy', uid: defender.card.uid, byBattle: true });
    if (attackerDies) acts.push({ t: 'destroy', uid: attacker.card.uid, byBattle: true });
    if (hasKeyword(defender.card, 'reflect') && !attackerDies) {
      const half = roundTo100(effectiveDef(st, defender) / 2);
      if (half > 0) acts.push({ t: 'damageMonster', uid: attacker.card.uid, amount: half, sourceUid: defender.card.uid, sourceDefId: defender.card.def.id });
    }
    if (defenderDies && !attackerDies) acts.push({ t: 'trigger', ev: { e: 'battleWon', side: atkSide, uid: attacker.card.uid } });
    this.front(...acts);
  }

  private resolveDestroy(uid: number, byBattle: boolean): void {
    const st = this.state;
    const loc = findMonster(st, uid);
    if (!loc) return;
    const mon = loc.mon;
    if (hasKeyword(mon.card, 'revive') && !mon.reviveUsed) {
      mon.reviveUsed = true;
      mon.damage = 0;
      mon.tempAtk = 0;
      mon.tempDef = 0;
      mon.statuses = {};
      mon.atkMod = -Math.round((mon.card.def.atk ?? 0) / 200) * 100;
      mon.defMod = -Math.round((mon.card.def.def ?? 0) / 200) * 100;
      this.emit({ v: 'revived', side: loc.side, uid });
      this.log(`「${mon.card.def.name}」 부활!`);
      return;
    }
    this.emit({ v: 'destroy', side: loc.side, uid, byBattle });
    this.removeMonster(loc.side, loc.zone, hasKeyword(mon.card, 'exhaust') ? 'banished' : 'grave');
    this.log(`「${mon.card.def.name}」 파괴`);
    if (loc.side === 'enemy' && byBattle) {
      // 적 대사: 위기
      const d = st.enemy;
      if (d.lp <= d.maxLp * 0.3 && this.rng.chance(0.3)) {
        const lines = ENEMY_LINES[this.enemyDef.id]?.lowLp;
        if (lines?.length) this.emit({ v: 'speech', side: 'enemy', text: this.rng.pick(lines) });
      }
    }
    this.front({ t: 'trigger', ev: { e: 'destroyed', side: loc.side, card: mon.card, byBattle } });
  }

  private resolveEnemyAct(): void {
    const st = this.state;
    const plan = st.intent;
    if (!plan) return;
    st.moveHistory.push(plan.moveId);
    const acts: Action[] = [];
    let summonedSomething = false;
    // 시뮬레이션용 가상 점유 (같은 행동 안에서 여러 소환/세팅)
    const zonesTaken = new Set<number>();
    const stTaken = new Set<number>();
    for (const step of plan.steps) {
      const def = getCardDef(step.cardId);
      if (step.kind === 'summon') {
        const place = enemyCanPlaceSummon(st, def);
        let zone = -1;
        if (place.ok && place.tributes.length === 0) {
          zone = st.enemy.monsters.findIndex((m, i) => m === null && !zonesTaken.has(i));
          if (zone < 0) place.ok = false;
        }
        if (!place.ok) {
          acts.push({ t: 'message', text: `${this.enemyDef.name}의 「${def.name}」 소환 실패!`, tone: 'good' });
          continue;
        }
        if (zone >= 0) zonesTaken.add(zone);
        if (!summonedSomething) {
          const lines = ENEMY_LINES[this.enemyDef.id]?.summon;
          if (lines?.length) acts.push({ t: 'speech', side: 'enemy', text: this.rng.pick(lines) });
        }
        summonedSomething = true;
        acts.push({
          t: 'summon',
          side: 'enemy',
          card: this.newCard(def, 'enemy'),
          zone,
          tributes: place.tributes,
          special: false,
          position: step.position ?? 'atk',
        });
      } else if (step.kind === 'set') {
        const z = st.enemy.spellTraps.findIndex((s, i) => s === null && !stTaken.has(i));
        if (z < 0) continue;
        stTaken.add(z);
        acts.push({ t: 'setCard', side: 'enemy', card: this.newCard(def, 'enemy'), zone: z });
      } else {
        if (def.spellType === 'continuous') {
          const z = st.enemy.spellTraps.findIndex((s, i) => s === null && !stTaken.has(i));
          if (z < 0) continue;
          stTaken.add(z);
        }
        acts.push({ t: 'activateSpell', side: 'enemy', card: this.newCard(def, 'enemy'), playedBefore: 0 });
      }
    }
    this.front(...acts);
  }

  private removeMonster(side: Side, zone: number, to: 'grave' | 'banished'): void {
    const d = duelist(this.state, side);
    const m = d.monsters[zone];
    if (!m) return;
    d.monsters[zone] = null;
    if (m.card.def.pool === 'token') return;
    if (to === 'grave') d.grave.push(m.card);
    else d.banished.push(m.card);
  }

  private removeSpellTrap(uid: number): void {
    const loc = findSpellTrap(this.state, uid);
    if (!loc) return;
    const d = duelist(this.state, loc.side);
    if (loc.zone === 'field') d.field = null;
    else d.spellTraps[loc.zone] = null;
    this.sendToGraveOrBanish(loc.st.card);
  }

  private sendToGraveOrBanish(card: CardInst): void {
    if (card.def.pool === 'token') return;
    const d = duelist(this.state, card.owner);
    if (hasKeyword(card, 'exhaust')) {
      d.banished.push(card);
      this.emit({ v: 'move', side: card.owner, uid: card.uid, to: 'banished' });
    } else {
      d.grave.push(card);
      this.emit({ v: 'move', side: card.owner, uid: card.uid, to: 'grave' });
    }
  }

  /** 보스 LP가 임계치 이하로 떨어지면 2페이즈 전환을 예약 */
  private checkBossPhase(): void {
    const st = this.state;
    const p2 = this.enemyDef.phase2;
    if (!p2 || st.enemyPhase >= 2 || st.winner) return;
    if (st.enemy.lp > st.enemy.maxLp * p2.threshold) return;
    st.enemyPhase = 2;
    this.front({ t: 'bossPhase' });
  }

  private resolveBossPhase(): void {
    const st = this.state;
    const p2 = this.enemyDef.phase2;
    if (!p2 || st.winner) return;
    st.moveHistory = [];
    this.log(`보스 페이즈 2: ${p2.title}`);
    this.emit({ v: 'phase', phase: 2, title: p2.title });
    const acts: Action[] = [];
    const line = ENEMY_LINES[this.enemyDef.id]?.phase;
    if (line?.length) acts.push({ t: 'speech', side: 'enemy', text: this.rng.pick(line) });
    const taken = new Set<number>();
    for (const id of p2.onEnter ?? []) {
      const zone = st.enemy.monsters.findIndex((m, i) => m === null && !taken.has(i));
      if (zone < 0) break;
      taken.add(zone);
      acts.push({ t: 'summon', side: 'enemy', card: this.newCard(getCardDef(id), 'enemy'), zone, tributes: [], special: true, position: 'atk' });
    }
    // 내 턴 도중이면 새 AI 기준으로 다음 행동을 다시 예고
    if (st.active === 'player') acts.push({ t: 'planEnemy' });
    this.front(...acts);
  }

  private checkWin(): boolean {
    const st = this.state;
    if (st.winner) return true;
    let winner: Side | null = null;
    if (st.enemy.lp <= 0) winner = 'player';
    else if (st.player.lp <= 0) winner = 'enemy';
    if (!winner) return false;
    st.winner = winner;
    st.phase = 'over';
    st.chain = [];
    st.pendingAttack = null;
    this.queue.clear();
    const lines = ENEMY_LINES[this.enemyDef.id];
    if (winner === 'player' && lines?.defeat.length) this.emit({ v: 'speech', side: 'enemy', text: this.rng.pick(lines.defeat) });
    if (winner === 'enemy' && lines?.victory.length) this.emit({ v: 'speech', side: 'enemy', text: this.rng.pick(lines.victory) });
    this.emit({ v: 'gameOver', winner });
    this.log(winner === 'player' ? '플레이어 승리!' : '플레이어 패배…');
    return true;
  }
}
