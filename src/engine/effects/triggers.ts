import type { CardKind, TriggerId } from '../types';

export interface TriggerInfo {
  id: TriggerId;
  /** 카드 텍스트 앞머리. 빈 문자열이면 생략 */
  text: string;
  /** 이 트리거를 쓸 수 있는 카드 종류 */
  kinds: CardKind[];
  /** 함정 발동 조건으로 쓰이는 트리거인가 */
  trapWindow?: boolean;
}

export const TRIGGERS: Record<TriggerId, TriggerInfo> = {
  onPlay: { id: 'onPlay', text: '', kinds: ['spell', 'trap'] },
  onSummon: { id: 'onSummon', text: '소환 시', kinds: ['monster'] },
  onDestroyed: { id: 'onDestroyed', text: '파괴되었을 때', kinds: ['monster', 'spell', 'trap'] },
  onAttack: { id: 'onAttack', text: '공격 선언 시', kinds: ['monster'] },
  onAttacked: { id: 'onAttacked', text: '공격 대상이 되었을 때', kinds: ['monster'] },
  onBattleWin: { id: 'onBattleWin', text: '전투로 몬스터를 파괴했을 때', kinds: ['monster'] },
  onTurnStart: { id: 'onTurnStart', text: '내 턴 시작 시', kinds: ['monster', 'spell', 'trap'] },
  onTurnEnd: { id: 'onTurnEnd', text: '내 턴 종료 시', kinds: ['monster', 'spell', 'trap'] },
  onAllySummon: { id: 'onAllySummon', text: '다른 아군 몬스터가 소환될 때', kinds: ['monster', 'spell', 'trap'] },
  onAllyDestroyed: { id: 'onAllyDestroyed', text: '다른 아군 몬스터가 파괴될 때', kinds: ['monster', 'spell', 'trap'] },
  onTributed: { id: 'onTributed', text: '제물이 되었을 때', kinds: ['monster'] },
  onDamaged: { id: 'onDamaged', text: '내가 LP 피해를 받았을 때', kinds: ['monster', 'spell', 'trap'] },
  onBattleStart: { id: 'onBattleStart', text: '듀얼 시작 시', kinds: [] },
  onOppAttackDeclare: { id: 'onOppAttackDeclare', text: '상대가 공격을 선언했을 때', kinds: ['trap'], trapWindow: true },
  onOppSummon: { id: 'onOppSummon', text: '상대가 몬스터를 소환했을 때', kinds: ['trap'], trapWindow: true },
  onOppSpell: { id: 'onOppSpell', text: '상대가 마법을 발동했을 때', kinds: ['trap'], trapWindow: true },
  onOppTrap: { id: 'onOppTrap', text: '상대가 함정을 발동했을 때', kinds: ['trap'], trapWindow: true },
  continuous: { id: 'continuous', text: '필드에 있는 한', kinds: ['monster', 'spell', 'trap'] },
};

/** 게임 이벤트 → 그 이벤트에 반응하는 함정 트리거 */
export const TRAP_WINDOW_FOR_EVENT: Partial<Record<string, TriggerId>> = {
  attackDeclared: 'onOppAttackDeclare',
  summoned: 'onOppSummon',
  spellActivated: 'onOppSpell',
  trapActivated: 'onOppTrap',
};
