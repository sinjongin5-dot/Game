import type { EngineCtx } from '../context';
import type { EffectCtx, EffectId, EffectSpec, StatusId, TargetRef, TargetSpec } from '../types';
import { josa } from '../../core/josa';
import { STATUSES } from '../../data/keywords';
import { getCardDef } from '../../data/cards';
import { evalValue, valueText } from './values';

export interface EffectInfo {
  id: EffectId;
  /** 대상이 지정되지 않았을 때 기본 대상 */
  defaultTarget?: TargetSpec;
  /** 카드 텍스트 (tText = 대상 명사구) */
  text(spec: EffectSpec, tText: string): string;
  apply(eng: EngineCtx, ctx: EffectCtx, spec: EffectSpec, targets: TargetRef[]): void;
}

const V = (eng: EngineCtx, ctx: EffectCtx, spec: EffectSpec, d = 0) => evalValue(eng.state, ctx, spec.value, d);
const sign = (n: string) => (n.startsWith('-') ? n : `+${n}`);
const dur = (s: EffectSpec) => (s.duration === 'turn' ? ' (이번 턴)' : '');
const cardName = (id: string | undefined) => {
  if (!id) return '???';
  try {
    return getCardDef(id).name;
  } catch {
    return id;
  }
};

function monsters(targets: TargetRef[]): number[] {
  return targets.filter((t): t is { kind: 'monster'; uid: number } => t.kind === 'monster').map((t) => t.uid);
}

export const EFFECTS: Record<EffectId, EffectInfo> = {
  damage: {
    id: 'damage',
    defaultTarget: { id: 'opp' },
    text: (s, t) => `${t}에게 ${valueText(s.value)} 피해`,
    apply: (eng, ctx, s, targets) => {
      const amount = V(eng, ctx, s);
      if (amount <= 0) return;
      for (const t of targets) {
        if (t.kind === 'monster') eng.front({ t: 'damageMonster', uid: t.uid, amount, sourceUid: ctx.sourceUid, sourceDefId: ctx.source.def.id });
        else if (t.kind === 'duelist') eng.front({ t: 'damageLp', side: t.side, amount, sourceUid: ctx.sourceUid, sourceDefId: ctx.source.def.id });
      }
    },
  },
  heal: {
    id: 'heal',
    defaultTarget: { id: 'me' },
    text: (s, t) => (t === '나' ? `LP ${valueText(s.value)} 회복` : `${t}의 LP ${valueText(s.value)} 회복`),
    apply: (eng, ctx, s, targets) => {
      const amount = V(eng, ctx, s);
      for (const t of targets) {
        if (t.kind === 'duelist') eng.front({ t: 'healLp', side: t.side, amount });
        else if (t.kind === 'monster') eng.front({ t: 'repair', uid: t.uid, amount });
      }
    },
  },
  draw: {
    id: 'draw',
    defaultTarget: { id: 'me' },
    text: (s, t) => (t === '나' ? `카드 ${valueText(s.value, 1)}장 드로우` : `${t}는 카드 ${valueText(s.value, 1)}장 드로우`),
    apply: (eng, ctx, s, targets) => {
      const n = V(eng, ctx, s, 1);
      for (const t of targets) if (t.kind === 'duelist' && t.side === 'player') eng.front({ t: 'draw', side: t.side, n });
    },
  },
  destroy: {
    id: 'destroy',
    text: (_s, t) => `${josa(t, '을/를')} 파괴`,
    apply: (eng, _ctx, _s, targets) => {
      for (const t of targets) {
        if (t.kind === 'monster') eng.front({ t: 'destroy', uid: t.uid, byBattle: false });
        else if (t.kind === 'setCard') eng.front({ t: 'destroySet', uid: t.uid });
      }
    },
  },
  modAtk: {
    id: 'modAtk',
    defaultTarget: { id: 'self' },
    text: (s, t) => `${t}의 ATK ${sign(valueText(s.value))}${dur(s)}`,
    apply: (eng, ctx, s, targets) => {
      const v = V(eng, ctx, s);
      for (const uid of monsters(targets)) eng.front({ t: 'modStat', uid, atk: v, def: 0, duration: s.duration ?? 'permanent' });
    },
  },
  modDef: {
    id: 'modDef',
    defaultTarget: { id: 'self' },
    text: (s, t) => `${t}의 DEF ${sign(valueText(s.value))}${dur(s)}`,
    apply: (eng, ctx, s, targets) => {
      const v = V(eng, ctx, s);
      for (const uid of monsters(targets)) eng.front({ t: 'modStat', uid, atk: 0, def: v, duration: s.duration ?? 'permanent' });
    },
  },
  modStats: {
    id: 'modStats',
    defaultTarget: { id: 'self' },
    text: (s, t) => {
      const a = sign(valueText(s.value));
      const d = sign(valueText(s.value2 ?? s.value));
      return a === d ? `${t}의 ATK/DEF ${a}${dur(s)}` : `${t}의 ATK ${a} / DEF ${d}${dur(s)}`;
    },
    apply: (eng, ctx, s, targets) => {
      const a = V(eng, ctx, s);
      const d = evalValue(eng.state, ctx, s.value2 ?? s.value);
      for (const uid of monsters(targets)) eng.front({ t: 'modStat', uid, atk: a, def: d, duration: s.duration ?? 'permanent' });
    },
  },
  setStatus: {
    id: 'setStatus',
    text: (s, t) => `${t}에게 ${STATUSES[s.status ?? 'seal'].name} ${valueText(s.value, 1)} 부여`,
    apply: (eng, ctx, s, targets) => {
      const turns = V(eng, ctx, s, 1);
      const status: StatusId = s.status ?? 'seal';
      for (const t of targets) if (t.kind !== 'setCard') eng.front({ t: 'setStatus', target: t, status, turns });
    },
  },
  gainEnergy: {
    id: 'gainEnergy',
    text: (s) => `에너지 +${valueText(s.value, 1)}`,
    apply: (eng, ctx, s) => eng.front({ t: 'gainEnergy', side: ctx.side, n: V(eng, ctx, s, 1) }),
  },
  negateAttack: {
    id: 'negateAttack',
    text: () => '그 공격을 무효로 한다',
    apply: (eng) => {
      const pa = eng.state.pendingAttack;
      if (pa && !pa.negated) {
        pa.negated = true;
        eng.emit({ v: 'attackNegated', attacker: pa.attackerUid });
      }
    },
  },
  negate: {
    id: 'negate',
    text: () => '그 발동을 무효로 하고 파괴한다',
    apply: (eng, ctx) => {
      // 같은 체인에서 바로 아래 링크
      const link = eng.state.chain.find((l) => l.chainId === ctx.chainId && l.ctx.chainIndex === (ctx.chainIndex ?? 0) - 1);
      if (link && !link.negated) {
        link.negated = true;
        eng.emit({ v: 'message', text: `「${link.card.def.name}」 무효!`, tone: 'warn' });
      }
    },
  },
  bounce: {
    id: 'bounce',
    text: (_s, t) => `${josa(t, '을/를')} 주인의 패로 되돌린다`,
    apply: (eng, _c, _s, targets) => {
      for (const uid of monsters(targets)) eng.front({ t: 'bounce', uid });
    },
  },
  summonToken: {
    id: 'summonToken',
    text: (s) => `「${cardName(s.card)}」 ${s.count ?? 1}체를 특수 소환`,
    apply: (eng, ctx, s) => {
      if (s.card) eng.front({ t: 'summonToken', side: ctx.side, cardId: s.card, count: s.count ?? 1 });
    },
  },
  revive: {
    id: 'revive',
    text: (s) => `내 묘지에서 ATK가 가장 높은 몬스터 ${s.count ?? 1}체를 특수 소환`,
    apply: (eng, ctx, s) => eng.front({ t: 'revive', side: ctx.side, count: s.count ?? 1 }),
  },
  addToHand: {
    id: 'addToHand',
    text: (s) => `「${cardName(s.card)}」 ${s.count ?? 1}장을 패에 넣는다`,
    apply: (eng, ctx, s) => {
      if (s.card && ctx.side === 'player') eng.front({ t: 'addToHand', side: ctx.side, cardId: s.card, count: s.count ?? 1 });
    },
  },
  addCurse: {
    id: 'addCurse',
    defaultTarget: { id: 'opp' },
    text: (s, t) => `${t === '나' ? '내' : t} 덱에 「${cardName(s.card)}」 ${s.count ?? 1}장을 섞는다`,
    apply: (eng, _ctx, s, targets) => {
      if (!s.card) return;
      for (const t of targets) {
        if (t.kind === 'duelist' && t.side === 'player') eng.front({ t: 'addToDeck', side: t.side, cardId: s.card, count: s.count ?? 1 });
      }
    },
  },
  loseLp: {
    id: 'loseLp',
    text: (s) => `LP ${valueText(s.value)} 지불`,
    apply: (eng, ctx, s) => eng.front({ t: 'damageLp', side: ctx.side, amount: V(eng, ctx, s), isCost: true }),
  },
  repair: {
    id: 'repair',
    defaultTarget: { id: 'allyMonsters' },
    text: (s, t) => `${t}의 DEF 피해를 ${valueText(s.value)} 회복`,
    apply: (eng, ctx, s, targets) => {
      const v = V(eng, ctx, s);
      for (const uid of monsters(targets)) eng.front({ t: 'repair', uid, amount: v });
    },
  },
  changePosition: {
    id: 'changePosition',
    text: (s, t) =>
      s.position === 'def'
        ? `${josa(t, '을/를')} 수비 표시로 바꾼다`
        : s.position === 'atk'
          ? `${josa(t, '을/를')} 공격 표시로 바꾼다`
          : `${t}의 표시 형식을 바꾼다`,
    apply: (eng, _c, s, targets) => {
      for (const uid of monsters(targets)) eng.front({ t: 'changePosition', uid, position: s.position ?? 'toggle', free: true });
    },
  },
  banish: {
    id: 'banish',
    text: (_s, t) => `${josa(t, '을/를')} 제외`,
    apply: (eng, _c, _s, targets) => {
      for (const uid of monsters(targets)) eng.front({ t: 'banish', uid });
    },
  },
  mill: {
    id: 'mill',
    text: (s) => `내 덱 위에서 ${valueText(s.value, 1)}장을 묘지로 보낸다`,
    apply: (eng, ctx, s) => eng.front({ t: 'mill', side: ctx.side, n: V(eng, ctx, s, 1) }),
  },
  drain: {
    id: 'drain',
    defaultTarget: { id: 'opp' },
    text: (s) => `상대에게 ${valueText(s.value)} 피해를 주고, 그만큼 LP 회복`,
    apply: (eng, ctx, s) => {
      const amount = V(eng, ctx, s);
      if (amount <= 0) return;
      eng.front(
        { t: 'damageLp', side: ctx.side === 'player' ? 'enemy' : 'player', amount, sourceUid: ctx.sourceUid, sourceDefId: ctx.source.def.id },
        { t: 'healLp', side: ctx.side, amount },
      );
    },
  },
  recover: {
    id: 'recover',
    text: (s) => `내 묘지에서 가장 최근에 놓인 몬스터 카드 ${s.count ?? 1}장을 패에 넣는다`,
    apply: (eng, ctx, s) => eng.front({ t: 'recover', side: ctx.side, count: s.count ?? 1 }),
  },
  cleanse: {
    id: 'cleanse',
    text: () => '내 몬스터와 나에게 걸린 봉인·취약·약화를 모두 해제',
    apply: (eng, ctx) => eng.front({ t: 'cleanse', side: ctx.side }),
  },
  energyNext: {
    id: 'energyNext',
    text: (s) => {
      const v = valueText(s.value, 1);
      return v.startsWith('-') ? `다음 내 턴 에너지 ${v}` : `다음 내 턴 에너지 +${v}`;
    },
    apply: (eng, ctx, s) => {
      const n = typeof s.value === 'number' ? s.value : V(eng, ctx, s, 1);
      if (n !== 0) eng.front({ t: 'energyNext', side: ctx.side, n });
    },
  },
  drawNext: {
    id: 'drawNext',
    text: (s) => `다음 내 턴 드로우 +${valueText(s.value, 1)}`,
    apply: (eng, ctx, s) => eng.front({ t: 'drawPenalty', side: ctx.side, n: -V(eng, ctx, s, 1) }),
  },
  discardRandom: {
    id: 'discardRandom',
    text: (s) => `내 패에서 무작위로 ${valueText(s.value, 1)}장을 버린다`,
    apply: (eng, ctx, s) => eng.front({ t: 'discardRandom', side: ctx.side, n: V(eng, ctx, s, 1) }),
  },
  banishGrave: {
    id: 'banishGrave',
    text: (s) => `내 묘지에서 가장 오래된 카드 ${valueText(s.value, 1)}장을 제외`,
    apply: (eng, ctx, s) => eng.front({ t: 'banishGrave', side: ctx.side, n: V(eng, ctx, s, 1) }),
  },
  drawPenalty: {
    id: 'drawPenalty',
    defaultTarget: { id: 'me' },
    text: (s, t) => `${t === '나' ? '' : `${t}의 `}다음 턴 드로우 -${valueText(s.value, 1)}`,
    apply: (eng, ctx, s, targets) => {
      for (const t of targets) if (t.kind === 'duelist') eng.front({ t: 'drawPenalty', side: t.side, n: V(eng, ctx, s, 1) });
    },
  },
};
