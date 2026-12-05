/** 상태 조회용 순수 헬퍼. 상태를 바꾸지 않는다. */
import type {
  BattleState,
  CardInst,
  DuelistState,
  KeywordId,
  MonsterState,
  Side,
  SpellTrapState,
} from './types';
import { other } from './types';

export function duelist(state: BattleState, side: Side): DuelistState {
  return side === 'player' ? state.player : state.enemy;
}

export interface MonsterLoc {
  side: Side;
  zone: number;
  mon: MonsterState;
}

export function findMonster(state: BattleState, uid: number): MonsterLoc | null {
  for (const side of ['player', 'enemy'] as const) {
    const d = duelist(state, side);
    for (let z = 0; z < d.monsters.length; z++) {
      const m = d.monsters[z];
      if (m && m.card.uid === uid) return { side, zone: z, mon: m };
    }
  }
  return null;
}

export interface STLoc {
  side: Side;
  zone: number | 'field';
  st: SpellTrapState;
}

export function findSpellTrap(state: BattleState, uid: number): STLoc | null {
  for (const side of ['player', 'enemy'] as const) {
    const d = duelist(state, side);
    for (let z = 0; z < d.spellTraps.length; z++) {
      const s = d.spellTraps[z];
      if (s && s.card.uid === uid) return { side, zone: z, st: s };
    }
    if (d.field && d.field.card.uid === uid) return { side, zone: 'field', st: d.field };
  }
  return null;
}

export type CardZone = 'deck' | 'hand' | 'grave' | 'banished' | 'monster' | 'spellTrap' | 'field' | 'resolving';

export function locateCard(state: BattleState, uid: number): { side: Side; zone: CardZone; card: CardInst } | null {
  for (const side of ['player', 'enemy'] as const) {
    const d = duelist(state, side);
    const lists: [CardZone, CardInst[]][] = [
      ['hand', d.hand],
      ['deck', d.deck],
      ['grave', d.grave],
      ['banished', d.banished],
    ];
    for (const [zone, list] of lists) {
      const c = list.find((x) => x.uid === uid);
      if (c) return { side, zone, card: c };
    }
    for (const m of d.monsters) if (m && m.card.uid === uid) return { side, zone: 'monster', card: m.card };
    for (const s of d.spellTraps) if (s && s.card.uid === uid) return { side, zone: 'spellTrap', card: s.card };
    if (d.field && d.field.card.uid === uid) return { side, zone: 'field', card: d.field.card };
  }
  const r = state.resolving.find((c) => c.uid === uid);
  if (r) return { side: r.owner, zone: 'resolving', card: r };
  return null;
}

export function hasKeyword(card: CardInst, id: KeywordId): boolean {
  return !!card.def.keywords?.some((k) => k.id === id);
}

export function keywordValue(card: CardInst, id: KeywordId): number {
  return card.def.keywords?.find((k) => k.id === id)?.n ?? 0;
}

export function monstersOf(state: BattleState, side: Side): MonsterState[] {
  return duelist(state, side).monsters.filter((m): m is MonsterState => m !== null);
}

export function freeMonsterZone(d: DuelistState): number {
  return d.monsters.findIndex((m) => m === null);
}

export function freeSTZone(d: DuelistState): number {
  return d.spellTraps.findIndex((s) => s === null);
}

export function tributesRequired(level: number | undefined): number {
  const lv = level ?? 1;
  if (lv >= 7) return 2;
  if (lv >= 5) return 1;
  return 0;
}

export function isTargetable(mon: MonsterState): boolean {
  return !(mon.statuses.stealth && mon.statuses.stealth > 0);
}

/** 공격 가능 여부 (대상 존재 여부와 무관) */
export function canMonsterAttack(state: BattleState, mon: MonsterState): boolean {
  if (mon.position !== 'atk') return false;
  if (mon.hasAttacked) return false;
  if ((mon.statuses.seal ?? 0) > 0) return false;
  if (hasKeyword(mon.card, 'shackled')) return false;
  const summonedThisTurn = mon.summonedTurn === state.halfTurn;
  if (summonedThisTurn && !hasKeyword(mon.card, 'haste')) return false;
  return true;
}

/** side 쪽 몬스터가 공격할 수 있는 대상 목록 */
export function validAttackTargets(state: BattleState, side: Side): ({ kind: 'direct' } | { kind: 'monster'; uid: number })[] {
  const foes = monstersOf(state, other(side)).filter(isTargetable);
  const guards = foes.filter((m) => hasKeyword(m.card, 'guard'));
  if (guards.length > 0) return guards.map((m) => ({ kind: 'monster' as const, uid: m.card.uid }));
  if (foes.length === 0) return [{ kind: 'direct' }];
  return foes.map((m) => ({ kind: 'monster' as const, uid: m.card.uid }));
}

export function isValidAttackTarget(
  state: BattleState,
  side: Side,
  target: { kind: 'direct' } | { kind: 'monster'; uid: number },
): boolean {
  return validAttackTargets(state, side).some(
    (t) => t.kind === target.kind && (t.kind === 'direct' || (target.kind === 'monster' && t.uid === target.uid)),
  );
}

export function canChangePosition(mon: MonsterState): boolean {
  if (mon.positionChanged) return false;
  if ((mon.statuses.seal ?? 0) > 0) return false;
  if (mon.hasAttacked) return false;
  return true;
}

export function roundTo100(x: number): number {
  if (x <= 0) return 0;
  return Math.max(100, Math.round(x / 100) * 100);
}

export function setCardsOf(state: BattleState, side: Side): SpellTrapState[] {
  return duelist(state, side).spellTraps.filter((s): s is SpellTrapState => s !== null && s.faceDown);
}

/** 소환 시 기본 표시 형식: 수비력이 공격력보다 확실히 높은 몬스터는 수비 표시 (같은 턴에 자유롭게 변경 가능) */
export function defaultSummonPosition(def: { atk?: number; def?: number; keywords?: { id: string }[] }): 'atk' | 'def' {
  const atk = def.atk ?? 0;
  const dv = def.def ?? 0;
  if (dv >= atk + 500) return 'def';
  if (def.keywords?.some((k) => k.id === 'guard') && dv > atk) return 'def';
  return 'atk';
}
