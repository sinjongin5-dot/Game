/**
 * 로직 → 화면 이벤트. 엔진은 액션 하나를 해결할 때마다 VisualEvent 묶음을 내보내고,
 * 프레젠터(렌더러)가 연출을 끝낼 때까지 다음 액션은 실행되지 않는다.
 * 헤드리스(시뮬레이터)에서는 이벤트를 그냥 버린다.
 */
import type { AttackTarget, Side, StatusId, TargetRef } from './types';

export type BattleOutcome =
  | 'defenderDestroyed'
  | 'attackerDestroyed'
  | 'bothDestroyed'
  | 'bounce'
  | 'direct'
  | 'stalemate';

export type VisualEvent =
  | { v: 'turnBanner'; side: Side; turn: number }
  | { v: 'draw'; side: Side; uid: number }
  | { v: 'reshuffle'; side: Side; count: number }
  | { v: 'burn'; side: Side; uid: number }
  | { v: 'energy'; side: Side; value: number }
  | { v: 'summon'; side: Side; uid: number; zone: number; level: number; special: boolean }
  | { v: 'tribute'; side: Side; uid: number }
  | { v: 'set'; side: Side; uid: number; zone: number }
  | { v: 'activate'; side: Side; uid: number; kind: 'spell' | 'trap' }
  | { v: 'chainAdd'; index: number; side: Side; uid: number; name: string }
  | { v: 'chainResolve'; index: number; negated: boolean }
  | { v: 'chainClear' }
  | { v: 'effect'; side: Side; uid: number }
  | { v: 'relic'; id: string; name: string }
  | { v: 'attackDeclare'; side: Side; attacker: number; target: AttackTarget }
  | { v: 'attackNegated'; attacker: number }
  | {
      v: 'battle';
      side: Side;
      attacker: number;
      target: AttackTarget;
      atkVal: number;
      defVal: number;
      outcome: BattleOutcome;
    }
  | { v: 'lp'; side: Side; from: number; to: number; source?: number }
  | { v: 'monsterDamage'; uid: number; amount: number; source?: number }
  | { v: 'monsterRepair'; uid: number; amount: number }
  | { v: 'destroy'; side: Side; uid: number; byBattle: boolean }
  | { v: 'revived'; side: Side; uid: number }
  | { v: 'move'; side: Side; uid: number; to: 'grave' | 'banished' | 'hand' | 'deck' }
  | { v: 'stat'; uid: number; atkDelta: number; defDelta: number }
  | { v: 'status'; target: TargetRef; status: StatusId; value: number }
  | { v: 'position'; uid: number; position: 'atk' | 'def' }
  | { v: 'discard'; side: Side; uids: number[] }
  | { v: 'message'; text: string; tone: 'info' | 'warn' | 'good' | 'bad' }
  | { v: 'speech'; side: Side; text: string }
  | { v: 'intent' }
  | { v: 'phase'; phase: number; title: string }
  | { v: 'gameOver'; winner: Side };

export interface Presenter {
  present(events: VisualEvent[]): Promise<void>;
}

/** 헤드리스 프레젠터: 아무것도 그리지 않는다. */
export const NullPresenter: Presenter = {
  present: () => Promise.resolve(),
};
