/**
 * 헤드리스 자동 플레이어. 밸런스 시뮬레이터와 디버그 "자동 진행"에서 사용한다.
 * 실제 플레이어와 똑같이 Battle의 공개 명령(playCard / changePosition / endTurn)만 사용한다.
 */
import type { Battle } from '../engine/battle';
import type { CardInst, TargetRef } from '../engine/types';
import { findMonster, monstersOf, tributesRequired } from '../engine/rules';
import { effectiveAtk, effectiveDef } from '../engine/stats';
import { bestAttackTarget } from '../engine/ai';
import { isChoiceValid } from '../engine/effects/targets';

function cardScore(b: Battle, c: CardInst): number {
  const d = c.def;
  const st = b.state;
  if (d.kind === 'monster') {
    let s = (d.atk ?? 0) + (d.def ?? 0) * 0.4 + (d.level ?? 1) * 80;
    const need = tributesRequired(d.level);
    if (need > 0) {
      const weakest = monstersOf(st, 'player')
        .map((m) => effectiveAtk(st, m) + effectiveDef(st, m) * 0.4)
        .sort((x, y) => x - y)
        .slice(0, need)
        .reduce((a, v) => a + v, 0);
      s -= weakest * 1.1;
    }
    return s;
  }
  if (d.kind === 'trap') return 900 + (d.trapType === 'counter' ? -300 : 0);
  let s = 700;
  // 드로우 가치는 '뽑은 카드를 이번 턴에 쓸 수 있는가'에 달려 있다 (턴 종료 시 패는 버려짐)
  const energyAfter = st.player.energy - d.cost;
  for (const blk of d.effects) {
    for (const e of blk.effects) {
      if (e.id === 'draw') {
        const n = typeof e.value === 'number' ? e.value : 1;
        s += energyAfter <= 0 ? -400 : 250 + 300 * Math.min(n, energyAfter + (d.cost === 0 ? 1 : 0));
      }
      if (e.id === 'damage') {
        const v = typeof e.value === 'number' ? e.value : 400;
        if (e.target?.id === 'enemyMonsters') {
          // 전체 피해: 실제로 맞을 몬스터 수와 처치 수로 평가
          const foes = monstersOf(st, 'enemy');
          const kills = foes.filter((m) => effectiveDef(st, m) <= v).length;
          s += foes.length === 0 ? -2000 : v * 0.5 * foes.length + kills * 700 - 600;
        } else s += v;
      }
      if (e.id === 'destroy') s += 1500;
      if (e.id === 'gainEnergy') s += 1000;
      if (e.id === 'heal') s += st.player.lp < 2000 ? 900 : 100;
      if (e.id === 'revive') s += st.player.grave.some((g) => g.def.kind === 'monster') ? 1200 : -2000;
      if (e.id === 'modAtk' && monstersOf(st, 'player').length === 0) s -= 2000;
    }
  }
  return s;
}

function chooseTarget(b: Battle, c: CardInst): TargetRef | undefined {
  const req = b.playRequirement(c.uid);
  if (!req.choice) return undefined;
  const st = b.state;
  const refs: TargetRef[] = [];
  if (req.choice.kind === 'allyMonster') {
    for (const m of monstersOf(st, 'player')) refs.push({ kind: 'monster', uid: m.card.uid });
  } else {
    for (const m of monstersOf(st, 'enemy')) refs.push({ kind: 'monster', uid: m.card.uid });
    if (req.choice.kind === 'enemyAny') refs.push({ kind: 'duelist', side: 'enemy' });
  }
  const valid = refs.filter((r) => isChoiceValid(st, 'player', req.choice!, r));
  if (valid.length === 0) return undefined;
  // 데미지 카드: 처치 가능한 몬스터 우선, 아니면 상대 LP
  const dmg = c.def.effects.flatMap((x) => x.effects).find((e) => e.id === 'damage');
  if (dmg && typeof dmg.value === 'number') {
    const killable = valid
      .filter((r) => r.kind === 'monster')
      .map((r) => findMonster(st, (r as { uid: number }).uid)!)
      .filter((l) => effectiveDef(st, l.mon) <= (dmg.value as number))
      .sort((x, y) => effectiveAtk(st, y.mon) - effectiveAtk(st, x.mon));
    if (killable.length) return { kind: 'monster', uid: killable[0].mon.card.uid };
    const lp = valid.find((r) => r.kind === 'duelist');
    if (lp) return lp;
  }
  // 그 외: ATK가 가장 높은 몬스터
  const mons = valid
    .filter((r) => r.kind === 'monster')
    .map((r) => findMonster(st, (r as { uid: number }).uid)!)
    .sort((x, y) => effectiveAtk(st, y.mon) - effectiveAtk(st, x.mon));
  if (mons.length) return { kind: 'monster', uid: mons[0].mon.card.uid };
  return valid[0];
}

function chooseTributes(b: Battle, n: number): number[] {
  const st = b.state;
  return monstersOf(st, 'player')
    .slice()
    .sort((x, y) => effectiveAtk(st, x) - effectiveAtk(st, y))
    .slice(0, n)
    .map((m) => m.card.uid);
}

/**
 * 플레이어 턴 1회분의 명령을 낸다. 명령 하나를 낼 때마다 yield 한다.
 * 호출자는 yield 마다 큐를 비워야 한다 (동기: runUntilIdle / 비동기: 연출 재생).
 */
export function* autoPlaySteps(b: Battle): Generator<void, void, void> {
  let guard = 0;
  while (b.acceptingInput() && guard++ < 30) {
    const hand = b.state.player.hand.filter((c) => b.playRequirement(c.uid).ok);
    if (hand.length === 0) break;
    const scored = hand.map((c) => ({ c, s: cardScore(b, c) })).filter((x) => x.s > 0).sort((x, y) => y.s - x.s);
    if (scored.length === 0) break;
    const pick = scored[0].c;
    const req = b.playRequirement(pick.uid);
    const res = b.playCard({
      uid: pick.uid,
      target: chooseTarget(b, pick),
      tributes: req.tributes > 0 ? chooseTributes(b, req.tributes) : undefined,
    });
    if (!res.ok) break;
    yield;
  }
  // 표시 형식: 이길 수 없는 공격 표시 몬스터는 수비로, 유리하면 공격으로
  if (b.acceptingInput()) {
    const st = b.state;
    const enemyMax = monstersOf(st, 'enemy').reduce((mx, m) => Math.max(mx, m.position === 'atk' ? effectiveAtk(st, m) : 0), 0);
    for (const m of monstersOf(st, 'player')) {
      if (m.positionChanged || m.hasAttacked || (m.statuses.seal ?? 0) > 0) continue;
      const atk = effectiveAtk(st, m);
      const def = effectiveDef(st, m);
      if (m.position === 'atk' && atk < enemyMax && def > atk && !bestAttackTarget(st, 'player', m, false)) {
        if (b.changePosition(m.card.uid).ok) yield;
      } else if (m.position === 'def' && (atk >= enemyMax || monstersOf(st, 'enemy').length === 0) && atk > 0) {
        if (b.changePosition(m.card.uid).ok) yield;
      }
    }
  }
  if (b.acceptingInput()) {
    b.endTurn();
    yield;
  }
}

export function autoPlayTurnSync(b: Battle): void {
  for (const _ of autoPlaySteps(b)) b.runUntilIdle();
}

export async function autoPlayTurn(b: Battle, drain: () => Promise<void>): Promise<void> {
  for (const _ of autoPlaySteps(b)) await drain();
}
