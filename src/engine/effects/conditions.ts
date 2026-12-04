import type { BattleState, ConditionId, ConditionSpec, EffectCtx } from '../types';
import { other } from '../types';
import { ATTRIBUTES, TRIBES } from '../../data/attributes';
import { duelist, findMonster, monstersOf } from '../rules';
import { effectiveAtk } from '../stats';
import { triggerMonsterUid } from './triggerRef';

export interface ConditionInfo {
  id: ConditionId;
  /** 명사형 조건 문구 ("…이면"이 뒤에 붙는다) */
  text(spec: ConditionSpec): string;
  check(state: BattleState, ctx: EffectCtx, spec: ConditionSpec, rand: () => number): boolean;
}

const n = (s: ConditionSpec, d = 1) => s.n ?? d;

function triggerMon(state: BattleState, ctx: EffectCtx) {
  const uid = triggerMonsterUid(ctx.trigger);
  return uid !== null ? findMonster(state, uid) : null;
}

export const CONDITIONS: Record<ConditionId, ConditionInfo> = {
  graveMonstersAtLeast: {
    id: 'graveMonstersAtLeast',
    text: (s) => `내 묘지의 몬스터가 ${n(s, 3)}장 이상`,
    check: (st, c, s) => duelist(st, c.side).grave.filter((x) => x.def.kind === 'monster').length >= n(s, 3),
  },
  graveCardsAtLeast: {
    id: 'graveCardsAtLeast',
    text: (s) => `내 묘지의 카드가 ${n(s, 5)}장 이상`,
    check: (st, c, s) => duelist(st, c.side).grave.length >= n(s, 5),
  },
  handAtMost: {
    id: 'handAtMost',
    text: (s) => `내 패가 ${n(s, 2)}장 이하`,
    check: (st, c, s) => duelist(st, c.side).hand.length <= n(s, 2),
  },
  handAtLeast: {
    id: 'handAtLeast',
    text: (s) => `내 패가 ${n(s, 4)}장 이상`,
    check: (st, c, s) => duelist(st, c.side).hand.length >= n(s, 4),
  },
  lpAtMost: {
    id: 'lpAtMost',
    text: (s) => `내 LP가 ${n(s, 1000)} 이하`,
    check: (st, c, s) => duelist(st, c.side).lp <= n(s, 1000),
  },
  lpAtLeast: {
    id: 'lpAtLeast',
    text: (s) => `내 LP가 ${n(s, 3000)} 이상`,
    check: (st, c, s) => duelist(st, c.side).lp >= n(s, 3000),
  },
  lpBelowOpp: {
    id: 'lpBelowOpp',
    text: () => '내 LP가 상대보다 낮은 상태',
    check: (st, c) => duelist(st, c.side).lp < duelist(st, other(c.side)).lp,
  },
  myMonstersAtLeast: {
    id: 'myMonstersAtLeast',
    text: (s) => `내 몬스터가 ${n(s, 2)}체 이상`,
    check: (st, c, s) => monstersOf(st, c.side).length >= n(s, 2),
  },
  myMonstersAtMost: {
    id: 'myMonstersAtMost',
    text: (s) => `내 몬스터가 ${n(s, 1)}체 이하`,
    check: (st, c, s) => monstersOf(st, c.side).length <= n(s, 1),
  },
  oppMonstersAtLeast: {
    id: 'oppMonstersAtLeast',
    text: (s) => `상대 몬스터가 ${n(s, 2)}체 이상`,
    check: (st, c, s) => monstersOf(st, other(c.side)).length >= n(s, 2),
  },
  oppFieldEmpty: {
    id: 'oppFieldEmpty',
    text: () => '상대 몬스터 존이 빈 상태',
    check: (st, c) => monstersOf(st, other(c.side)).length === 0,
  },
  myFieldEmpty: {
    id: 'myFieldEmpty',
    text: () => '이 카드 외에 내 몬스터가 없는 상태',
    check: (st, c) => monstersOf(st, c.side).filter((m) => m.card.uid !== c.sourceUid).length === 0,
  },
  attributeOnField: {
    id: 'attributeOnField',
    text: (s) => `내 필드에 ${ATTRIBUTES[s.attr ?? 'fire'].name} 속성 몬스터가 있는 상태`,
    check: (st, c, s) => monstersOf(st, c.side).some((m) => m.card.def.attribute === (s.attr ?? 'fire')),
  },
  tribeCountAtLeast: {
    id: 'tribeCountAtLeast',
    text: (s) => `내 필드의 ${TRIBES[s.tribe ?? 'warrior'].name} 몬스터가 ${n(s, 2)}체 이상`,
    check: (st, c, s) => monstersOf(st, c.side).filter((m) => m.card.def.tribe === (s.tribe ?? 'warrior')).length >= n(s, 2),
  },
  cardsPlayedAtLeast: {
    id: 'cardsPlayedAtLeast',
    text: (s) => `이번 턴 사용한 카드가 ${n(s, 2)}장 이상`,
    check: (st, c, s) => duelist(st, c.side).cardsPlayedThisTurn >= n(s, 2),
  },
  turnAtLeast: {
    id: 'turnAtLeast',
    text: (s) => `${n(s, 3)}턴째 이후`,
    check: (st, _c, s) => st.turn >= n(s, 3),
  },
  triggerAtkAtLeast: {
    id: 'triggerAtkAtLeast',
    text: (s) => `그 몬스터의 ATK가 ${n(s, 1500)} 이상`,
    check: (st, c, s) => {
      const m = triggerMon(st, c);
      return !!m && effectiveAtk(st, m.mon) >= n(s, 1500);
    },
  },
  triggerAtkAtMost: {
    id: 'triggerAtkAtMost',
    text: (s) => `그 몬스터의 ATK가 ${n(s, 1500)} 이하`,
    check: (st, c, s) => {
      const m = triggerMon(st, c);
      return !!m && effectiveAtk(st, m.mon) <= n(s, 1500);
    },
  },
  triggerLevelAtLeast: {
    id: 'triggerLevelAtLeast',
    text: (s) => `그 몬스터의 레벨이 ${n(s, 5)} 이상`,
    check: (st, c, s) => {
      const m = triggerMon(st, c);
      return !!m && (m.mon.card.def.level ?? 0) >= n(s, 5);
    },
  },
  selfInAttack: {
    id: 'selfInAttack',
    text: () => '이 몬스터가 공격 표시인 상태',
    check: (st, c) => findMonster(st, c.sourceUid)?.mon.position === 'atk',
  },
  chance: {
    id: 'chance',
    text: (s) => `${n(s, 50)}% 확률`,
    check: (_st, _c, s, rand) => rand() * 100 < n(s, 50),
  },
};

export function conditionsText(conds: ConditionSpec[] | undefined): string {
  if (!conds || conds.length === 0) return '';
  const chance = conds.find((c) => c.id === 'chance');
  const rest = conds.filter((c) => c.id !== 'chance').map((c) => CONDITIONS[c.id].text(c));
  let out = '';
  if (rest.length > 0) out += rest.join('이고, ') + '이면, ';
  if (chance) out += `${chance.n ?? 50}% 확률로 `;
  return out;
}

export function checkConditions(
  state: BattleState,
  ctx: EffectCtx,
  conds: ConditionSpec[] | undefined,
  rand: () => number,
): boolean {
  if (!conds) return true;
  // 확률 조건은 다른 조건을 모두 만족한 뒤에만 굴린다 (RNG 소비 일관성)
  const ordered = [...conds].sort((a, b) => (a.id === 'chance' ? 1 : 0) - (b.id === 'chance' ? 1 : 0));
  for (const c of ordered) if (!CONDITIONS[c.id].check(state, ctx, c, rand)) return false;
  return true;
}
