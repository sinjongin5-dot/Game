/**
 * BLANK DUEL — 순수 게임 로직 타입 정의.
 * 이 폴더(engine/)는 렌더링/DOM/Pixi에 절대 의존하지 않는다. (Node 시뮬레이터에서 그대로 돈다)
 */

export type Side = 'player' | 'enemy';
export const other = (s: Side): Side => (s === 'player' ? 'enemy' : 'player');

export type CardKind = 'monster' | 'spell' | 'trap';
export type SpellType = 'normal' | 'continuous' | 'field';
export type TrapType = 'normal' | 'continuous' | 'counter';
export type Attribute = 'fire' | 'water' | 'wind' | 'earth' | 'light' | 'dark' | 'machine';
export type Tribe =
  | 'warrior'
  | 'machine'
  | 'spellcaster'
  | 'dragon'
  | 'beast'
  | 'fiend'
  | 'fairy'
  | 'undead'
  | 'elemental'
  | 'construct';
export type Rarity = 'common' | 'rare' | 'super' | 'ultra' | 'secret';
export type CardPool = 'inscriber' | 'common' | 'enemy' | 'curse' | 'status' | 'token' | 'inscribed';

/** 카드에 붙는 상시 키워드 */
export type KeywordId =
  | 'pierce' // 관통
  | 'guard' // 수호
  | 'haste' // 속공
  | 'regen' // 재생 N
  | 'exhaust' // 소멸
  | 'retain' // 보존
  | 'chain' // 연쇄
  | 'reflect' // 반사
  | 'stealth' // 은신 (소환 시 은신 상태)
  | 'revive' // 부활
  | 'unplayable' // 사용 불가
  | 'ethereal' // 휘발
  | 'innate' // 선수
  | 'doom' // 자괴 N (각인 대가)
  | 'unique' // 유일: 듀얼당 1번만 사용 (각인 대가)
  | 'sticky' // 고착: 패에서 버려지지 않고, 남아 있으면 LP 손실 (각인 대가)
  | 'shackled'; // 속박: 공격 불가 (각인 대가)

/** 효과로 부여되는 상태 (턴 수 카운트) */
export type StatusId = 'seal' | 'vulnerable' | 'weak' | 'stealth';

export interface KeywordInst {
  id: KeywordId;
  n?: number;
}

// ───────────────────────────── 효과 엔진 스펙 ─────────────────────────────

export type TriggerId =
  | 'onPlay' // 마법/함정 발동(해결) 시
  | 'onSummon' // 이 몬스터 소환 시
  | 'onDestroyed' // 이 카드가 파괴되었을 때
  | 'onAttack' // 이 몬스터가 공격 선언 시
  | 'onAttacked' // 이 몬스터가 공격 대상이 되었을 때
  | 'onBattleWin' // 이 몬스터가 전투로 몬스터를 파괴했을 때
  | 'onTurnStart' // 내 턴 시작 시 (필드에 있을 때)
  | 'onTurnEnd' // 내 턴 종료 시 (필드에 있을 때)
  | 'onAllySummon' // 다른 아군 몬스터 소환 시
  | 'onAllyDestroyed' // 다른 아군 몬스터 파괴 시
  | 'onTributed' // 이 몬스터가 제물이 되었을 때
  | 'onDamaged' // 내가 LP 피해를 받았을 때
  | 'onBattleStart' // [유물] 듀얼 시작 시 (첫 드로우 후)
  | 'onOppAttackDeclare' // [함정] 상대가 공격을 선언했을 때
  | 'onOppSummon' // [함정] 상대가 몬스터를 소환했을 때
  | 'onOppSpell' // [함정] 상대가 마법을 발동했을 때
  | 'onOppTrap' // [카운터] 상대가 함정을 발동했을 때
  | 'continuous'; // 상시 (오라)

export interface TriggerSpec {
  id: TriggerId;
}

export type ValueSource =
  | 'graveMonsters'
  | 'graveCards'
  | 'myMonsters'
  | 'oppMonsters'
  | 'handSize'
  | 'cardsPlayedThisTurn'
  | 'triggerAtk'
  | 'selfAtk'
  | 'banished'
  | 'oppSetCards';

export type ValueSpec = number | { base?: number; per: ValueSource; x: number; max?: number };

export type ConditionId =
  | 'graveMonstersAtLeast'
  | 'graveCardsAtLeast'
  | 'handAtMost'
  | 'handAtLeast'
  | 'lpAtMost'
  | 'lpAtLeast'
  | 'lpBelowOpp'
  | 'myMonstersAtLeast'
  | 'myMonstersAtMost'
  | 'oppMonstersAtLeast'
  | 'oppFieldEmpty'
  | 'myFieldEmpty'
  | 'attributeOnField'
  | 'tribeCountAtLeast'
  | 'cardsPlayedAtLeast'
  | 'turnAtLeast'
  | 'triggerAtkAtLeast'
  | 'triggerAtkAtMost'
  | 'triggerLevelAtLeast'
  | 'selfInAttack'
  | 'chance';

export interface ConditionSpec {
  id: ConditionId;
  n?: number;
  attr?: Attribute;
  tribe?: Tribe;
}

export interface MonsterFilter {
  attribute?: Attribute;
  tribe?: Tribe;
  maxAtk?: number;
  minAtk?: number;
  position?: 'atk' | 'def';
}

export type TargetId =
  | 'self'
  | 'me'
  | 'opp'
  | 'allyMonsters'
  | 'otherAllyMonsters'
  | 'enemyMonsters'
  | 'allMonsters'
  | 'chosenEnemyMonster'
  | 'chosenAllyMonster'
  | 'chosenEnemyAny'
  | 'randomEnemyMonster'
  | 'strongestEnemyMonster'
  | 'weakestEnemyMonster'
  | 'strongestAllyMonster'
  | 'weakestAllyMonster'
  | 'weakestOtherAlly'
  | 'triggerMonster'
  | 'randomEnemySetCard'
  | 'enemySetCards'
  | 'chainBelow';

export interface TargetSpec {
  id: TargetId;
  filter?: MonsterFilter;
}

export type EffectId =
  | 'damage'
  | 'heal'
  | 'draw'
  | 'destroy'
  | 'modAtk'
  | 'modDef'
  | 'modStats'
  | 'setStatus'
  | 'gainEnergy'
  | 'negateAttack'
  | 'negate'
  | 'bounce'
  | 'summonToken'
  | 'revive'
  | 'addToHand'
  | 'addCurse'
  | 'loseLp'
  | 'repair'
  | 'changePosition'
  | 'banish'
  | 'mill'
  | 'drawPenalty'
  | 'drain'
  | 'recover'
  | 'cleanse'
  | 'energyNext'
  | 'drawNext'
  | 'discardRandom'
  | 'banishGrave';

export interface EffectSpec {
  id: EffectId;
  value?: ValueSpec;
  /** modStats 등 두 번째 수치 */
  value2?: ValueSpec;
  target?: TargetSpec;
  status?: StatusId;
  duration?: 'turn' | 'permanent';
  /** summonToken/addToHand/addCurse 대상 카드 id */
  card?: string;
  count?: number;
  position?: 'atk' | 'def' | 'toggle';
}

export interface EffectBlock {
  trigger: TriggerSpec;
  conditions?: ConditionSpec[];
  effects: EffectSpec[];
  limit?: 'oncePerTurn' | 'oncePerDuel';
  /** 자동 생성 텍스트 대신 쓸 수동 텍스트 */
  text?: string;
}

export interface CardDef {
  id: string;
  name: string;
  kind: CardKind;
  cost: number;
  rarity: Rarity;
  pool: CardPool;
  level?: number;
  atk?: number;
  def?: number;
  attribute?: Attribute;
  tribe?: Tribe;
  spellType?: SpellType;
  trapType?: TrapType;
  keywords?: KeywordInst[];
  effects: EffectBlock[];
  flavor?: string;
  /** 에셋 매니페스트 키 (없으면 id) */
  art?: string;
  /** 각인 카드 여부 */
  inscribed?: boolean;
  /** 각인 카드 일러스트 입력: 효과 문양, 대가 수, 새겨진 모듈 문자 */
  inscription?: { motifs: string[]; curse: number; glyphs: string[] };
}

// ───────────────────────────── 런타임 상태 ─────────────────────────────

export interface CardInst {
  uid: number;
  def: CardDef;
  owner: Side;
}

export type TargetRef = { kind: 'monster'; uid: number } | { kind: 'duelist'; side: Side } | { kind: 'setCard'; uid: number };

export type AttackTarget = { kind: 'direct' } | { kind: 'monster'; uid: number };

export interface MonsterState {
  card: CardInst;
  position: 'atk' | 'def';
  atkMod: number;
  defMod: number;
  tempAtk: number;
  tempDef: number;
  /** DEF에 누적된 효과 피해. 유효 DEF가 0 이하가 되면 파괴 */
  damage: number;
  statuses: Partial<Record<StatusId, number>>;
  summonedTurn: number;
  hasAttacked: boolean;
  positionChanged: boolean;
  /** 플레이어가 지정한 공격 대상 (null = 공격 안 함) */
  attackTarget: AttackTarget | null;
  /** 플레이어가 직접 지정했는지 (자동 지정 갱신 여부) */
  targetLocked: boolean;
  reviveUsed: boolean;
  /** 연쇄 판정: 소환 전에 이번 턴 사용한 카드 수 */
  summonPlayedBefore: number;
  /** 필드에서 맞이한 주인의 턴 종료 횟수 (자괴 판정) */
  age: number;
}

export interface SpellTrapState {
  card: CardInst;
  faceDown: boolean;
  setTurn: number;
  /** 앞면으로 필드에 있는 동안 맞이한 주인의 턴 종료 횟수 (자괴 판정) */
  age?: number;
}

export interface DuelistState {
  side: Side;
  name: string;
  lp: number;
  maxLp: number;
  energy: number;
  energyPerTurn: number;
  drawPerTurn: number;
  deck: CardInst[];
  hand: CardInst[];
  grave: CardInst[];
  banished: CardInst[];
  monsters: (MonsterState | null)[];
  spellTraps: (SpellTrapState | null)[];
  field: SpellTrapState | null;
  statuses: Partial<Record<StatusId, number>>;
  cardsPlayedThisTurn: number;
  /** 다음 턴 드로우 감소량 (음수면 추가 드로우) */
  drawPenalty: number;
  /** 다음 턴 에너지 보정 (양수 보너스 / 음수 페널티) */
  energyNext: number;
}

export interface GameEventBase {
  side: Side;
}
export type GameEvent =
  | { e: 'summoned'; side: Side; uid: number }
  | { e: 'destroyed'; side: Side; card: CardInst; byBattle: boolean }
  | { e: 'tributed'; side: Side; card: CardInst }
  | { e: 'attackDeclared'; side: Side; attackerUid: number; target: AttackTarget }
  | { e: 'spellActivated'; side: Side; uid: number; chainId: number }
  | { e: 'trapActivated'; side: Side; uid: number; chainId: number }
  | { e: 'turnStart'; side: Side }
  | { e: 'turnEnd'; side: Side }
  | { e: 'damaged'; side: Side; amount: number }
  | { e: 'battleWon'; side: Side; uid: number };

export interface EffectCtx {
  side: Side;
  sourceUid: number;
  source: CardInst;
  chosen?: TargetRef;
  trigger?: GameEvent;
  /** 체인 링크 번호 (1부터). 체인 밖 효과면 undefined */
  chainIndex?: number;
  /** 소속 체인 id */
  chainId?: number;
  /** 연쇄 키워드 판정용: 이 카드 이전에 이번 턴 사용한 카드 수 */
  playedBefore?: number;
}

export interface ChainLink {
  chainId: number;
  side: Side;
  card: CardInst;
  blockIndex: number;
  ctx: EffectCtx;
  negated: boolean;
  kind: 'spell' | 'trap';
}

export interface PendingAttack {
  side: Side;
  attackerUid: number;
  target: AttackTarget;
  negated: boolean;
}

export type IntentIcon = 'summon' | 'trap' | 'attack' | 'buff' | 'debuff' | 'destroy' | 'heal' | 'field' | 'unknown';

export interface IntentStep {
  kind: 'summon' | 'set' | 'spell';
  cardId: string;
  icon: IntentIcon;
  label: string;
  value?: number;
  position?: 'atk' | 'def';
}

export interface IntentPlan {
  moveId: string;
  label: string;
  steps: IntentStep[];
}

export interface BattleStats {
  damageByCard: Record<string, number>;
  playsByCard: Record<string, number>;
  turns: number;
}

export interface BattleState {
  /** 전체 턴 번호 (플레이어 턴 기준 1부터) */
  turn: number;
  /** 양측 턴마다 증가하는 하프턴 카운터: 함정 세팅 턴 판정에 사용 */
  halfTurn: number;
  active: Side;
  phase: 'setup' | 'main' | 'battle' | 'end' | 'enemyTurn' | 'over';
  player: DuelistState;
  enemy: DuelistState;
  enemyId: string;
  intent: IntentPlan | null;
  moveHistory: string[];
  /** 보스 페이즈 (1부터). 페이즈 2가 정의된 적만 2로 넘어간다 */
  enemyPhase: number;
  chain: ChainLink[];
  nextChainId: number;
  resolving: CardInst[];
  pendingAttack: PendingAttack | null;
  usage: Record<string, number>;
  nextUid: number;
  winner: Side | null;
  log: string[];
  stats: BattleStats;
  floor: number;
  /** 디버그: 적 함정 공개 */
  revealEnemySets: boolean;
}

export const MONSTER_ZONES = 3;
export const ST_ZONES = 3;
export const HAND_LIMIT = 10;
