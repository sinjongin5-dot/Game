import type { Rng } from '../../core/rng';
import type { BattleState, EffectCtx, MonsterFilter, MonsterState, TargetId, TargetRef, TargetSpec } from '../types';
import { other } from '../types';
import { ATTRIBUTES, TRIBES } from '../../data/attributes';
import { findMonster, isTargetable, monstersOf, setCardsOf } from '../rules';
import { effectiveAtk } from '../stats';
import { triggerMonsterUid } from './triggerRef';

/** 플레이어가 직접 골라야 하는 대상 종류 */
export type ChoiceKind = 'enemyMonster' | 'allyMonster' | 'enemyAny';

export interface TargetInfo {
  id: TargetId;
  /** 명사구 (조사 없이) */
  text(spec: TargetSpec): string;
  choice?: ChoiceKind;
  /** 대상 지정(은신에 막힘) 여부 */
  targeting?: boolean;
  /** 무작위 요소가 있는가 (오라 계산에 쓸 수 없음) */
  random?: boolean;
  resolve(state: BattleState, ctx: EffectCtx, spec: TargetSpec, rng: Rng | null): TargetRef[];
}

export function filterText(f: MonsterFilter | undefined): string {
  if (!f) return '';
  const parts: string[] = [];
  if (f.maxAtk !== undefined) parts.push(`ATK ${f.maxAtk} 이하의`);
  if (f.minAtk !== undefined) parts.push(`ATK ${f.minAtk} 이상의`);
  if (f.position) parts.push(f.position === 'atk' ? '공격 표시' : '수비 표시');
  if (f.attribute) parts.push(`${ATTRIBUTES[f.attribute].name} 속성`);
  if (f.tribe) parts.push(TRIBES[f.tribe].name);
  return parts.length ? parts.join(' ') + ' ' : '';
}

export function matchesFilter(state: BattleState, m: MonsterState, f: MonsterFilter | undefined): boolean {
  if (!f) return true;
  if (f.attribute && m.card.def.attribute !== f.attribute) return false;
  if (f.tribe && m.card.def.tribe !== f.tribe) return false;
  if (f.position && m.position !== f.position) return false;
  const atk = f.maxAtk !== undefined || f.minAtk !== undefined ? effectiveAtk(state, m) : 0;
  if (f.maxAtk !== undefined && atk > f.maxAtk) return false;
  if (f.minAtk !== undefined && atk < f.minAtk) return false;
  return true;
}

const mref = (m: MonsterState): TargetRef => ({ kind: 'monster', uid: m.card.uid });

function pool(state: BattleState, ctx: EffectCtx, side: 'ally' | 'enemy', spec: TargetSpec, targeting: boolean): MonsterState[] {
  const s = side === 'ally' ? ctx.side : other(ctx.side);
  return monstersOf(state, s).filter(
    (m) => matchesFilter(state, m, spec.filter) && (!targeting || side === 'ally' || isTargetable(m)),
  );
}

function strongest(state: BattleState, list: MonsterState[]): MonsterState | null {
  let best: MonsterState | null = null;
  let bv = -1;
  for (const m of list) {
    const v = effectiveAtk(state, m);
    if (v > bv) {
      bv = v;
      best = m;
    }
  }
  return best;
}

function weakest(state: BattleState, list: MonsterState[]): MonsterState | null {
  let best: MonsterState | null = null;
  let bv = Infinity;
  for (const m of list) {
    const v = effectiveAtk(state, m);
    if (v < bv) {
      bv = v;
      best = m;
    }
  }
  return best;
}

function chosenOr(
  state: BattleState,
  ctx: EffectCtx,
  valid: (r: TargetRef) => boolean,
  fallback: () => TargetRef[],
): TargetRef[] {
  if (ctx.chosen) return valid(ctx.chosen) ? [ctx.chosen] : [];
  void state;
  return fallback();
}

export const TARGETS: Record<TargetId, TargetInfo> = {
  self: {
    id: 'self',
    text: () => '이 몬스터',
    resolve: (st, c) => (findMonster(st, c.sourceUid) ? [{ kind: 'monster', uid: c.sourceUid }] : []),
  },
  me: { id: 'me', text: () => '나', resolve: (_s, c) => [{ kind: 'duelist', side: c.side }] },
  opp: { id: 'opp', text: () => '상대', resolve: (_s, c) => [{ kind: 'duelist', side: other(c.side) }] },
  allyMonsters: {
    id: 'allyMonsters',
    text: (s) => `내 ${filterText(s.filter)}몬스터 전체`,
    resolve: (st, c, s) => pool(st, c, 'ally', s, false).map(mref),
  },
  otherAllyMonsters: {
    id: 'otherAllyMonsters',
    text: (s) => `이 카드 외의 내 ${filterText(s.filter)}몬스터 전체`,
    resolve: (st, c, s) => pool(st, c, 'ally', s, false).filter((m) => m.card.uid !== c.sourceUid).map(mref),
  },
  enemyMonsters: {
    id: 'enemyMonsters',
    text: (s) => `상대 ${filterText(s.filter)}몬스터 전체`,
    resolve: (st, c, s) => pool(st, c, 'enemy', s, false).map(mref),
  },
  allMonsters: {
    id: 'allMonsters',
    text: (s) => `필드의 ${filterText(s.filter)}몬스터 전체`,
    resolve: (st, c, s) => [...pool(st, c, 'ally', s, false), ...pool(st, c, 'enemy', s, false)].map(mref),
  },
  chosenEnemyMonster: {
    id: 'chosenEnemyMonster',
    text: (s) => `선택한 상대 ${filterText(s.filter)}몬스터 1체`,
    choice: 'enemyMonster',
    targeting: true,
    resolve: (st, c, s) => {
      const list = pool(st, c, 'enemy', s, true);
      return chosenOr(
        st,
        c,
        (r) => r.kind === 'monster' && list.some((m) => m.card.uid === r.uid),
        () => {
          const m = strongest(st, list);
          return m ? [mref(m)] : [];
        },
      );
    },
  },
  chosenAllyMonster: {
    id: 'chosenAllyMonster',
    text: (s) => `선택한 내 ${filterText(s.filter)}몬스터 1체`,
    choice: 'allyMonster',
    targeting: true,
    resolve: (st, c, s) => {
      const list = pool(st, c, 'ally', s, true);
      return chosenOr(
        st,
        c,
        (r) => r.kind === 'monster' && list.some((m) => m.card.uid === r.uid),
        () => {
          const m = strongest(st, list);
          return m ? [mref(m)] : [];
        },
      );
    },
  },
  chosenEnemyAny: {
    id: 'chosenEnemyAny',
    text: () => '선택한 상대 몬스터 1체 또는 상대',
    choice: 'enemyAny',
    targeting: true,
    resolve: (st, c, s) => {
      const list = pool(st, c, 'enemy', s, true);
      return chosenOr(
        st,
        c,
        (r) =>
          (r.kind === 'duelist' && r.side === other(c.side)) ||
          (r.kind === 'monster' && list.some((m) => m.card.uid === r.uid)),
        () => [{ kind: 'duelist', side: other(c.side) }],
      );
    },
  },
  randomEnemyMonster: {
    id: 'randomEnemyMonster',
    text: (s) => `무작위 상대 ${filterText(s.filter)}몬스터 1체`,
    targeting: true,
    random: true,
    resolve: (st, c, s, rng) => {
      const list = pool(st, c, 'enemy', s, true);
      if (list.length === 0) return [];
      return [mref(rng ? rng.pick(list) : list[0])];
    },
  },
  strongestEnemyMonster: {
    id: 'strongestEnemyMonster',
    text: (s) => `ATK가 가장 높은 상대 ${filterText(s.filter)}몬스터`,
    targeting: true,
    resolve: (st, c, s) => {
      const m = strongest(st, pool(st, c, 'enemy', s, true));
      return m ? [mref(m)] : [];
    },
  },
  weakestEnemyMonster: {
    id: 'weakestEnemyMonster',
    text: (s) => `ATK가 가장 낮은 상대 ${filterText(s.filter)}몬스터`,
    targeting: true,
    resolve: (st, c, s) => {
      const m = weakest(st, pool(st, c, 'enemy', s, true));
      return m ? [mref(m)] : [];
    },
  },
  strongestAllyMonster: {
    id: 'strongestAllyMonster',
    text: (s) => `ATK가 가장 높은 내 ${filterText(s.filter)}몬스터`,
    resolve: (st, c, s) => {
      const m = strongest(st, pool(st, c, 'ally', s, false));
      return m ? [mref(m)] : [];
    },
  },
  weakestAllyMonster: {
    id: 'weakestAllyMonster',
    text: (s) => `ATK가 가장 낮은 내 ${filterText(s.filter)}몬스터`,
    resolve: (st, c, s) => {
      const m = weakest(st, pool(st, c, 'ally', s, false));
      return m ? [mref(m)] : [];
    },
  },
  weakestOtherAlly: {
    id: 'weakestOtherAlly',
    text: (s) => `이 카드 외의 ATK가 가장 낮은 내 ${filterText(s.filter)}몬스터`,
    resolve: (st, c, s) => {
      const m = weakest(st, pool(st, c, 'ally', s, false).filter((x) => x.card.uid !== c.sourceUid));
      return m ? [mref(m)] : [];
    },
  },
  triggerMonster: {
    id: 'triggerMonster',
    text: () => '그 몬스터',
    resolve: (st, c) => {
      const uid = triggerMonsterUid(c.trigger);
      return uid !== null && findMonster(st, uid) ? [{ kind: 'monster', uid }] : [];
    },
  },
  randomEnemySetCard: {
    id: 'randomEnemySetCard',
    text: () => '상대가 세팅한 카드 1장(무작위)',
    random: true,
    resolve: (st, c, _s, rng) => {
      const list = setCardsOf(st, other(c.side));
      if (list.length === 0) return [];
      const pick = rng ? rng.pick(list) : list[0];
      return [{ kind: 'setCard', uid: pick.card.uid }];
    },
  },
  enemySetCards: {
    id: 'enemySetCards',
    text: () => '상대가 세팅한 카드 전부',
    resolve: (st, c) => setCardsOf(st, other(c.side)).map((s) => ({ kind: 'setCard' as const, uid: s.card.uid })),
  },
  chainBelow: {
    id: 'chainBelow',
    text: () => '그 발동',
    resolve: () => [],
  },
};

/** 블록 효과들 중 플레이어 선택이 필요한 대상 종류 */
export function choiceForEffects(effects: { target?: TargetSpec }[]): { kind: ChoiceKind; filter?: MonsterFilter } | null {
  for (const e of effects) {
    if (!e.target) continue;
    const info = TARGETS[e.target.id];
    if (info.choice) return { kind: info.choice, filter: e.target.filter };
  }
  return null;
}

/** UI용: 선택 가능한 대상인지 */
export function isChoiceValid(
  state: BattleState,
  side: 'player' | 'enemy',
  choice: { kind: ChoiceKind; filter?: MonsterFilter },
  ref: TargetRef,
): boolean {
  if (ref.kind === 'duelist') return choice.kind === 'enemyAny' && ref.side === other(side);
  if (ref.kind !== 'monster') return false;
  const loc = findMonster(state, ref.uid);
  if (!loc) return false;
  const wantSide = choice.kind === 'allyMonster' ? side : other(side);
  if (loc.side !== wantSide) return false;
  if (wantSide !== side && !isTargetable(loc.mon)) return false;
  return matchesFilter(state, loc.mon, choice.filter);
}

