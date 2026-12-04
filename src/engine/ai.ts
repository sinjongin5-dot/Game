/** 적 AI: 행동 계획(인텐트), 공격 대상 선택, 표시 형식 판단. 같은 함수로 플레이어 자동 대상도 계산한다. */
import type { Rng } from '../core/rng';
import type { EnemyDef, EnemyMove, EnemyStep } from '../data/enemies';
import { getCardDef } from '../data/cards';
import type { AttackTarget, BattleState, CardDef, IntentIcon, IntentPlan, IntentStep, MonsterState, Side } from './types';
import { canMonsterAttack, findMonster, freeMonsterZone, freeSTZone, monstersOf, tributesRequired, validAttackTargets } from './rules';
import { effectiveAtk, effectiveDef, predictBattle } from './stats';

// ───────────────────────── 공격 대상 선택 ─────────────────────────

/**
 * 가장 이득이 되는 공격 대상. 이득이 없으면 null(공격하지 않음).
 * aggressive=true 면 상호 파괴도 감수한다.
 */
export function bestAttackTarget(state: BattleState, side: Side, attacker: MonsterState, aggressive: boolean): AttackTarget | null {
  const options = validAttackTargets(state, side);
  let best: AttackTarget | null = null;
  let bestScore = 0;
  for (const opt of options) {
    if (opt.kind === 'direct') {
      const p = predictBattle(state, attacker, null, side);
      const score = 10000 + p.damageToDefenderLp;
      if (score > bestScore) {
        bestScore = score;
        best = opt;
      }
      continue;
    }
    const loc = findMonster(state, opt.uid);
    if (!loc) continue;
    const p = predictBattle(state, attacker, loc.mon, side);
    const victimValue = effectiveAtk(state, loc.mon) + effectiveDef(state, loc.mon) * 0.3 + (loc.mon.card.def.level ?? 1) * 100;
    const myValue = effectiveAtk(state, attacker) + (attacker.card.def.level ?? 1) * 100;
    let score = 0;
    if (p.defenderDies && !p.attackerDies) score = 5000 + victimValue + p.damageToDefenderLp;
    else if (p.defenderDies && p.attackerDies) score = aggressive && victimValue >= myValue * 0.9 ? 1000 + victimValue - myValue : 0;
    else score = 0;
    if (score > bestScore) {
      bestScore = score;
      best = opt;
    }
  }
  return best;
}

/** 현재 보드 기준 적 몬스터별 공격 예정 대상 (인텐트 화살표용) */
export function enemyAttackPreview(state: BattleState): { uid: number; target: AttackTarget }[] {
  const out: { uid: number; target: AttackTarget }[] = [];
  for (const m of monstersOf(state, 'enemy')) {
    if (m.position !== 'atk' || (m.statuses.seal ?? 0) > 0) continue;
    const t = bestAttackTarget(state, 'enemy', m, true);
    if (t) out.push({ uid: m.card.uid, target: t });
  }
  return out;
}

/** 플레이어 몬스터 자동 공격 대상 갱신 (직접 지정한 대상은 유효한 한 유지) */
export function refreshPlayerAutoTargets(state: BattleState): boolean {
  let changed = false;
  for (const m of monstersOf(state, 'player')) {
    const before = JSON.stringify(m.attackTarget);
    if (!canMonsterAttack(state, m)) {
      if (!m.targetLocked) m.attackTarget = null;
    } else if (m.targetLocked) {
      const valid =
        m.attackTarget === null ||
        validAttackTargets(state, 'player').some(
          (t) => t.kind === m.attackTarget!.kind && (t.kind === 'direct' || (m.attackTarget!.kind === 'monster' && t.uid === m.attackTarget!.uid)),
        );
      if (!valid) {
        m.targetLocked = false;
        m.attackTarget = bestAttackTarget(state, 'player', m, false);
      }
    } else {
      m.attackTarget = bestAttackTarget(state, 'player', m, false);
    }
    if (JSON.stringify(m.attackTarget) !== before) changed = true;
  }
  return changed;
}

// ───────────────────────── 행동 계획 ─────────────────────────

function stepFeasible(state: BattleState, step: EnemyStep, sim: { zonesUsed: number; stUsed: number }): boolean {
  const d = state.enemy;
  const def = getCardDef(step.card);
  if (step.do === 'summon') {
    const need = tributesRequired(def.level);
    const free = d.monsters.filter((m) => m === null).length - sim.zonesUsed;
    const have = monstersOf(state, 'enemy').length;
    if (need === 0) {
      if (free <= 0) return false;
      sim.zonesUsed++;
      return true;
    }
    if (have < need) return false;
    sim.zonesUsed += 1 - need;
    return true;
  }
  if (step.do === 'set' || (step.do === 'spell' && def.spellType === 'continuous')) {
    const free = d.spellTraps.filter((s) => s === null).length - sim.stUsed;
    if (free <= 0) return false;
    sim.stUsed++;
    return true;
  }
  return true;
}

export function moveFeasible(state: BattleState, move: EnemyMove): boolean {
  if (move.minTurn !== undefined && state.turn < move.minTurn) return false;
  for (const need of move.needs ?? []) {
    if (need === 'enemyMonster' && monstersOf(state, 'enemy').length === 0) return false;
    if (need === 'playerMonster' && monstersOf(state, 'player').length === 0) return false;
    if (need === 'freeST' && freeSTZone(state.enemy) < 0) return false;
  }
  const sim = { zonesUsed: 0, stUsed: 0 };
  return move.steps.some((s) => stepFeasible(state, s, sim));
}

function consecutiveCount(history: string[], id: string): number {
  let n = 0;
  for (let i = history.length - 1; i >= 0 && history[i] === id; i--) n++;
  return n;
}

export function chooseEnemyMove(state: BattleState, def: EnemyDef, rng: Rng): EnemyMove | null {
  const ai = state.enemyPhase >= 2 && def.phase2 ? def.phase2.ai : def.ai;
  const moves = ai.moves;
  const byId = (id: string) => moves.find((m) => m.id === id);
  const opening = ai.opening ?? [];
  const idx = state.moveHistory.length;
  if (idx < opening.length) {
    const m = byId(opening[idx]);
    if (m && moveFeasible(state, m)) return m;
  }
  if (ai.pattern === 'sequence') {
    const offset = Math.max(0, idx - opening.length);
    for (let i = 0; i < moves.length; i++) {
      const m = moves[(offset + i) % moves.length];
      if (moveFeasible(state, m)) return m;
    }
    return null;
  }
  const candidates = moves.filter(
    (m) => moveFeasible(state, m) && (m.maxRepeat === undefined || consecutiveCount(state.moveHistory, m.id) < m.maxRepeat),
  );
  if (candidates.length === 0) {
    const any = moves.filter((m) => moveFeasible(state, m));
    return any.length ? rng.pick(any) : null;
  }
  return rng.weighted(candidates, (m) => m.weight ?? 1);
}

export function spellIcon(def: CardDef): { icon: IntentIcon; value?: number } {
  if (def.spellType === 'field') return { icon: 'field' };
  for (const b of def.effects) {
    for (const e of b.effects) {
      const v = typeof e.value === 'number' ? e.value : undefined;
      if (e.id === 'damage') return { icon: 'attack', value: v };
      if (e.id === 'destroy') return { icon: 'destroy' };
      if ((e.id === 'modAtk' || e.id === 'modStats') && (v ?? 0) > 0) return { icon: 'buff', value: v };
      if ((e.id === 'modAtk' || e.id === 'modStats') && (v ?? 0) < 0) return { icon: 'debuff', value: v };
      if (e.id === 'setStatus') return { icon: 'debuff' };
      if (e.id === 'heal') return { icon: 'heal', value: v };
    }
  }
  return { icon: 'unknown' };
}

export function buildIntent(move: EnemyMove): IntentPlan {
  const steps: IntentStep[] = move.steps.map((s) => {
    const def = getCardDef(s.card);
    if (s.do === 'summon') {
      return { kind: 'summon', cardId: s.card, icon: 'summon', label: `${def.name} 소환`, value: def.atk, position: s.position ?? 'atk' };
    }
    if (s.do === 'set') return { kind: 'set', cardId: s.card, icon: 'trap', label: '카드 1장 세팅' };
    const si = spellIcon(def);
    return { kind: 'spell', cardId: s.card, icon: si.icon, label: `「${def.name}」 발동`, value: si.value };
  });
  return { moveId: move.id, label: move.label, steps };
}

/** 적 턴 종료 시 표시 형식 조정: 이길 수 없는 공격 표시 몬스터는 수비로, 이길 수 있는 수비 몬스터는 공격으로 */
export function enemyStanceChanges(state: BattleState): { uid: number; position: 'atk' | 'def' }[] {
  const changes: { uid: number; position: 'atk' | 'def' }[] = [];
  const playerMons = monstersOf(state, 'player');
  const strongestPlayer = playerMons.reduce((mx, m) => Math.max(mx, m.position === 'atk' ? effectiveAtk(state, m) : 0), 0);
  for (const m of monstersOf(state, 'enemy')) {
    if ((m.statuses.seal ?? 0) > 0) continue;
    const atk = effectiveAtk(state, m);
    const def = effectiveDef(state, m);
    if (m.position === 'atk') {
      const threatened = strongestPlayer > atk;
      const canWinSomething = bestAttackTarget(state, 'enemy', m, true) !== null;
      if (threatened && !canWinSomething && def > atk) changes.push({ uid: m.card.uid, position: 'def' });
    } else {
      const wouldWin = playerMons.length === 0 || (atk >= strongestPlayer && atk > def);
      if (wouldWin) changes.push({ uid: m.card.uid, position: 'atk' });
    }
  }
  return changes;
}

export function pickTributes(state: BattleState, side: Side, n: number): number[] {
  return monstersOf(state, side)
    .slice()
    .sort((a, b) => effectiveAtk(state, a) - effectiveAtk(state, b))
    .slice(0, n)
    .map((m) => m.card.uid);
}

export function enemyCanPlaceSummon(state: BattleState, def: CardDef): { ok: boolean; tributes: number[] } {
  const need = tributesRequired(def.level);
  if (need === 0) return { ok: freeMonsterZone(state.enemy) >= 0, tributes: [] };
  const mons = monstersOf(state, 'enemy');
  if (mons.length < need) return { ok: false, tributes: [] };
  return { ok: true, tributes: pickTributes(state, 'enemy', need) };
}

