/**
 * 액션 큐. 모든 효과는 액션으로 표현되어 큐에 쌓이고, 하나씩 해결된다.
 * pushFront는 넣은 순서를 유지한 채 맨 앞에 끼워넣는다(즉시 처리되어야 하는 후속 효과).
 */
import type {
  AttackTarget,
  CardInst,
  EffectBlock,
  EffectCtx,
  GameEvent,
  Side,
  StatusId,
  TargetRef,
} from './types';

export type Action =
  // 턴 진행
  | { t: 'startTurn'; side: Side }
  | { t: 'endTurn'; side: Side }
  | { t: 'endTurnCleanup'; side: Side }
  | { t: 'battlePhase'; side: Side }
  | { t: 'enemyAct' }
  | { t: 'planEnemy' }
  | { t: 'bossPhase' }
  | { t: 'enemyStance' }
  // 카드 이동
  | { t: 'draw'; side: Side; n: number }
  | { t: 'drawOne'; side: Side }
  | { t: 'discardHand'; side: Side }
  | { t: 'addToHand'; side: Side; cardId: string; count: number }
  | { t: 'addToDeck'; side: Side; cardId: string; count: number }
  | { t: 'mill'; side: Side; n: number }
  // 카드 사용
  | {
      t: 'summon';
      side: Side;
      card: CardInst;
      zone: number;
      tributes: number[];
      special: boolean;
      position: 'atk' | 'def';
      playedBefore?: number;
    }
  | { t: 'tribute'; side: Side; uid: number }
  | { t: 'setCard'; side: Side; card: CardInst; zone: number }
  | { t: 'activateSpell'; side: Side; card: CardInst; chosen?: TargetRef; playedBefore: number }
  | { t: 'cleanupResolving'; uid: number }
  // 체인 / 트리거
  | { t: 'trigger'; ev: GameEvent }
  | { t: 'respond'; responder: Side; ev: GameEvent; chainId?: number }
  | { t: 'activateTrap'; side: Side; uid: number; blockIndex: number; ev: GameEvent; chainId?: number }
  | { t: 'resolveChain'; chainId: number }
  | { t: 'finishLink'; side: Side; uid: number; kind: 'spell' | 'trap'; negated: boolean; chainId: number }
  | { t: 'resolveEffect'; block: EffectBlock; ctx: EffectCtx; blockKey?: string }
  // 전투
  | { t: 'queuedAttack'; side: Side; uid: number }
  | { t: 'declareAttack'; side: Side; attackerUid: number; target: AttackTarget }
  | { t: 'performAttack' }
  // 원시 효과
  | { t: 'damageLp'; side: Side; amount: number; sourceUid?: number; sourceDefId?: string; isCost?: boolean }
  | { t: 'healLp'; side: Side; amount: number }
  | { t: 'damageMonster'; uid: number; amount: number; sourceUid?: number; sourceDefId?: string }
  | { t: 'destroy'; uid: number; byBattle: boolean }
  | { t: 'destroySet'; uid: number }
  | { t: 'banish'; uid: number }
  | { t: 'bounce'; uid: number }
  | { t: 'modStat'; uid: number; atk: number; def: number; duration: 'turn' | 'permanent' }
  | { t: 'setStatus'; target: TargetRef; status: StatusId; turns: number }
  | { t: 'gainEnergy'; side: Side; n: number }
  | { t: 'repair'; uid: number; amount: number }
  | { t: 'changePosition'; uid: number; position: 'atk' | 'def' | 'toggle'; free: boolean }
  | { t: 'summonToken'; side: Side; cardId: string; count: number }
  | { t: 'revive'; side: Side; count: number }
  | { t: 'drawPenalty'; side: Side; n: number }
  | { t: 'energyNext'; side: Side; n: number }
  | { t: 'recover'; side: Side; count: number }
  | { t: 'cleanse'; side: Side }
  | { t: 'discardRandom'; side: Side; n: number }
  | { t: 'banishGrave'; side: Side; n: number }
  | { t: 'checkDeaths' }
  | { t: 'message'; text: string; tone: 'info' | 'warn' | 'good' | 'bad' }
  | { t: 'speech'; side: Side; text: string }
  // 디버그
  | { t: 'debugAddToHand'; cardId: string }
  | { t: 'debugEnemySummon'; cardId: string }
  | { t: 'debugSetLp'; side: Side; lp: number };

export class ActionQueue {
  private q: Action[] = [];

  get length(): number {
    return this.q.length;
  }

  pushBack(...actions: Action[]): void {
    this.q.push(...actions);
  }

  pushFront(...actions: Action[]): void {
    this.q.unshift(...actions);
  }

  shift(): Action | undefined {
    return this.q.shift();
  }

  clear(): void {
    this.q.length = 0;
  }

  peek(): readonly Action[] {
    return this.q;
  }
}
