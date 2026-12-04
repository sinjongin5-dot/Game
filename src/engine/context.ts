import type { Rng } from '../core/rng';
import type { Action } from './actions';
import type { BattleState, CardDef, CardInst, Side } from './types';
import type { VisualEvent } from './visual';

/** 효과 해결기가 엔진에 접근하는 유일한 통로 */
export interface EngineCtx {
  readonly state: BattleState;
  readonly rng: Rng;
  emit(ev: VisualEvent): void;
  front(...a: Action[]): void;
  back(...a: Action[]): void;
  newCard(def: string | CardDef, owner: Side): CardInst;
}
