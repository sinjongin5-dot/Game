/** 몬스터 유효 수치 계산: 기본치 + 영구/임시 보정 + 상시 효과(오라) + 종족 시너지 + 효과 피해 */
import type { BattleState, CardInst, EffectBlock, EffectCtx, MonsterState, Side } from './types';
import { other } from './types';
import { ATTRIBUTE_BONUS, TRIBE_SYNERGY, hasAdvantage } from '../data/attributes';
import { duelist, findMonster, monstersOf } from './rules';
import { checkConditions } from './effects/conditions';
import { TARGETS } from './effects/targets';
import { evalValue } from './effects/values';

let auraDepth = 0;

interface AuraSource {
  side: Side;
  card: CardInst;
  block: EffectBlock;
}

function auraSources(state: BattleState): AuraSource[] {
  const out: AuraSource[] = [];
  for (const side of ['player', 'enemy'] as const) {
    const d = duelist(state, side);
    const cards: CardInst[] = [];
    for (const m of d.monsters) if (m) cards.push(m.card);
    for (const s of d.spellTraps) if (s && !s.faceDown) cards.push(s.card);
    if (d.field && !d.field.faceDown) cards.push(d.field.card);
    for (const card of cards) {
      for (const block of card.def.effects) {
        if (block.trigger.id === 'continuous') out.push({ side, card, block });
      }
    }
  }
  return out;
}

function auraBonus(state: BattleState, mon: MonsterState): { atk: number; def: number } {
  if (auraDepth > 0) return { atk: 0, def: 0 };
  auraDepth++;
  try {
    let atk = 0;
    let def = 0;
    for (const src of auraSources(state)) {
      const ctx: EffectCtx = { side: src.side, sourceUid: src.card.uid, source: src.card };
      if (!checkConditions(state, ctx, src.block.conditions, () => 1)) continue;
      for (const eff of src.block.effects) {
        if (eff.id !== 'modAtk' && eff.id !== 'modDef' && eff.id !== 'modStats') continue;
        if (!eff.target) continue;
        const tinfo = TARGETS[eff.target.id];
        if (tinfo.random || tinfo.choice) continue;
        const refs = tinfo.resolve(state, ctx, eff.target, null);
        if (!refs.some((r) => r.kind === 'monster' && r.uid === mon.card.uid)) continue;
        const v = evalValue(state, ctx, eff.value);
        if (eff.id === 'modAtk') atk += v;
        else if (eff.id === 'modDef') def += v;
        else {
          atk += v;
          def += evalValue(state, ctx, eff.value2 ?? eff.value);
        }
      }
    }
    return { atk, def };
  } finally {
    auraDepth--;
  }
}

function sideOf(state: BattleState, mon: MonsterState): Side {
  return findMonster(state, mon.card.uid)?.side ?? mon.card.owner;
}

export function synergyBonus(state: BattleState, mon: MonsterState): { atk: number; def: number } {
  const tribe = mon.card.def.tribe;
  if (!tribe) return { atk: 0, def: 0 };
  const count = monstersOf(state, sideOf(state, mon)).filter((m) => m.card.def.tribe === tribe).length;
  if (count >= 3) return { ...TRIBE_SYNERGY.three };
  if (count >= 2) return { ...TRIBE_SYNERGY.two };
  return { atk: 0, def: 0 };
}

export function effectiveAtk(state: BattleState, mon: MonsterState): number {
  const base = mon.card.def.atk ?? 0;
  const aura = auraBonus(state, mon);
  const syn = synergyBonus(state, mon);
  return Math.max(0, base + mon.atkMod + mon.tempAtk + aura.atk + syn.atk);
}

/** 효과 피해를 뺀 현재 DEF */
export function effectiveDef(state: BattleState, mon: MonsterState): number {
  return Math.max(0, maxDef(state, mon) - mon.damage);
}

/** 효과 피해를 빼기 전 DEF */
export function maxDef(state: BattleState, mon: MonsterState): number {
  const base = mon.card.def.def ?? 0;
  const aura = auraBonus(state, mon);
  const syn = synergyBonus(state, mon);
  return Math.max(0, base + mon.defMod + mon.tempDef + aura.def + syn.def);
}

function round100(x: number): number {
  return Math.max(0, Math.round(x / 100) * 100);
}

export interface BattleCalc {
  atkVal: number;
  defVal: number;
  defenderPosition: 'atk' | 'def' | 'direct';
  atkAdvantage: boolean;
  defAdvantage: boolean;
}

/** 전투 수치 계산 (속성 상성, 약화, 취약 반영) */
export function battleCalc(state: BattleState, attacker: MonsterState, defender: MonsterState | null): BattleCalc {
  let atkVal = effectiveAtk(state, attacker);
  if ((attacker.statuses.weak ?? 0) > 0) atkVal *= 0.7;
  if (!defender) {
    return { atkVal: round100(atkVal), defVal: 0, defenderPosition: 'direct', atkAdvantage: false, defAdvantage: false };
  }
  const atkAdvantage = hasAdvantage(attacker.card.def.attribute, defender.card.def.attribute);
  const defAdvantage = hasAdvantage(defender.card.def.attribute, attacker.card.def.attribute);
  if (atkAdvantage) atkVal += ATTRIBUTE_BONUS;
  let defVal = defender.position === 'atk' ? effectiveAtk(state, defender) : effectiveDef(state, defender);
  if (defAdvantage) defVal += ATTRIBUTE_BONUS;
  if ((defender.statuses.vulnerable ?? 0) > 0) defVal *= 0.7;
  if ((attacker.statuses.vulnerable ?? 0) > 0) atkVal *= 0.7;
  return {
    atkVal: round100(atkVal),
    defVal: round100(defVal),
    defenderPosition: defender.position,
    atkAdvantage,
    defAdvantage,
  };
}

export type PredictedOutcome = {
  attackerDies: boolean;
  defenderDies: boolean;
  damageToDefenderLp: number;
  damageToAttackerLp: number;
};

/** 예상 전투 결과 (UI 미리보기 + AI 판단용). 함정/효과는 고려하지 않는다. */
export function predictBattle(state: BattleState, attacker: MonsterState, defender: MonsterState | null, attackerSide: Side): PredictedOutcome {
  const calc = battleCalc(state, attacker, defender);
  const defSide = other(attackerSide);
  const lpMul = (side: Side) => ((duelist(state, side).statuses.vulnerable ?? 0) > 0 ? 1.5 : 1);
  if (!defender) {
    return { attackerDies: false, defenderDies: false, damageToDefenderLp: round100(calc.atkVal * lpMul(defSide)), damageToAttackerLp: 0 };
  }
  const pierce = !!attacker.card.def.keywords?.some((k) => k.id === 'pierce');
  const A = calc.atkVal;
  const D = calc.defVal;
  if (defender.position === 'atk') {
    if (A > D) return { attackerDies: false, defenderDies: true, damageToDefenderLp: round100((A - D) * lpMul(defSide)), damageToAttackerLp: 0 };
    if (A < D) return { attackerDies: true, defenderDies: false, damageToDefenderLp: 0, damageToAttackerLp: round100((D - A) * lpMul(attackerSide)) };
    return { attackerDies: A > 0, defenderDies: A > 0, damageToDefenderLp: 0, damageToAttackerLp: 0 };
  }
  if (A > D) return { attackerDies: false, defenderDies: true, damageToDefenderLp: pierce ? round100((A - D) * lpMul(defSide)) : 0, damageToAttackerLp: 0 };
  if (A < D) return { attackerDies: false, defenderDies: false, damageToDefenderLp: 0, damageToAttackerLp: round100((D - A) * lpMul(attackerSide)) };
  return { attackerDies: false, defenderDies: false, damageToDefenderLp: 0, damageToAttackerLp: 0 };
}
