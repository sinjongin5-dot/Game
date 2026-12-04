import type { GameEvent } from '../types';

/** 트리거 이벤트가 가리키는 "그 몬스터"의 uid */
export function triggerMonsterUid(ev: GameEvent | undefined): number | null {
  if (!ev) return null;
  switch (ev.e) {
    case 'summoned':
      return ev.uid;
    case 'attackDeclared':
      return ev.attackerUid;
    case 'battleWon':
      return ev.uid;
    default:
      return null;
  }
}
