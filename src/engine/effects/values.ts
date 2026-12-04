import type { BattleState, EffectCtx, ValueSource, ValueSpec } from '../types';
import { other } from '../types';
import { duelist, findMonster, monstersOf, setCardsOf } from '../rules';
import { effectiveAtk } from '../stats';
import { triggerMonsterUid } from './triggerRef';

export const VALUE_SOURCE_TEXT: Record<ValueSource, string> = {
  graveMonsters: '내 묘지의 몬스터 수',
  graveCards: '내 묘지의 카드 수',
  myMonsters: '내 몬스터 수',
  oppMonsters: '상대 몬스터 수',
  handSize: '내 패의 수',
  cardsPlayedThisTurn: '이번 턴 사용한 카드 수',
  triggerAtk: '그 몬스터의 ATK',
  selfAtk: '이 몬스터의 ATK',
  banished: '내 제외 존의 카드 수',
  oppSetCards: '상대가 세팅한 카드 수',
};

export function sourceValue(state: BattleState, ctx: EffectCtx, src: ValueSource): number {
  const me = duelist(state, ctx.side);
  switch (src) {
    case 'graveMonsters':
      return me.grave.filter((c) => c.def.kind === 'monster').length;
    case 'graveCards':
      return me.grave.length;
    case 'myMonsters':
      return monstersOf(state, ctx.side).length;
    case 'oppMonsters':
      return monstersOf(state, other(ctx.side)).length;
    case 'handSize':
      return me.hand.length;
    case 'cardsPlayedThisTurn':
      return me.cardsPlayedThisTurn;
    case 'triggerAtk': {
      const uid = triggerMonsterUid(ctx.trigger);
      const loc = uid !== null ? findMonster(state, uid) : null;
      return loc ? effectiveAtk(state, loc.mon) : 0;
    }
    case 'selfAtk': {
      const loc = findMonster(state, ctx.sourceUid);
      return loc ? effectiveAtk(state, loc.mon) : 0;
    }
    case 'banished':
      return me.banished.length;
    case 'oppSetCards':
      return setCardsOf(state, other(ctx.side)).length;
  }
}

export function evalValue(state: BattleState, ctx: EffectCtx, v: ValueSpec | undefined, fallback = 0): number {
  if (v === undefined) return fallback;
  if (typeof v === 'number') return v;
  let total = (v.base ?? 0) + sourceValue(state, ctx, v.per) * v.x;
  if (v.max !== undefined) total = Math.min(total, v.max);
  return Math.max(0, total);
}

export function valueText(v: ValueSpec | undefined, fallback = 0): string {
  if (v === undefined) return String(fallback);
  if (typeof v === 'number') return String(v);
  const core = `${VALUE_SOURCE_TEXT[v.per]}×${v.x}`;
  const withBase = v.base ? `${v.base}+${core}` : core;
  return v.max !== undefined ? `${withBase}(최대 ${v.max})` : withBase;
}
