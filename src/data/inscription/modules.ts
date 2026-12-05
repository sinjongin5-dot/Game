/**
 * 각인 모듈 카탈로그. 백지 카드에 새길 수 있는 모든 부품의 데이터.
 * 슬롯 = [트리거] + [조건] + [효과(단계)] + [대상]. 카드에는 슬롯 최대 3개, 키워드, 대가 모듈이 붙는다.
 * 파워(pow / mult / relief)는 파워 예산 계산(src/inscription/power.ts)에 쓰인다. 1 에너지 ≈ 파워 9.
 */
import type { ConditionSpec, EffectId, EffectSpec, KeywordInst, TargetSpec, TriggerId, Tribe, ValueSpec } from '../../engine/types';

/** 카드 형태: 쓸 수 있는 트리거·대상을 결정한다 */
export type Host = 'monster' | 'spell' | 'spellCont' | 'trap' | 'trapCont';
export const ALL_HOSTS: Host[] = ['monster', 'spell', 'spellCont', 'trap', 'trapCont'];

/** 절차적 일러스트에 새겨지는 문양 종류 */
export type Motif =
  | 'blast'
  | 'heal'
  | 'knowledge'
  | 'shatter'
  | 'power'
  | 'guard'
  | 'chain'
  | 'eye'
  | 'void'
  | 'clone'
  | 'rise'
  | 'drain'
  | 'cycle'
  | 'storm';

export interface TriggerModule {
  id: string;
  name: string;
  desc: string;
  glyph: string;
  trigger: TriggerId;
  hosts: Host[];
  /** 반복성·발동 빈도에 따른 파워 배율 */
  mult: number;
  /** "그 몬스터"가 누구인가 (대상 모듈 「그 몬스터」 사용 조건) */
  subject?: 'enemy' | 'ally';
  /** 자동으로 붙는 사용 제한 */
  limit?: 'oncePerTurn';
  /** 함정 발동 타이밍 */
  timing?: boolean;
}

export interface ConditionModule {
  id: string;
  name: string;
  desc: string;
  glyph: string;
  mult: number;
  spec: (frame: { tribe?: Tribe }) => ConditionSpec;
  /** 트리거가 "그 몬스터"를 가져야 함 */
  needsSubject?: boolean;
  hosts?: Host[];
  /** 상시(오라) 트리거와 함께 쓸 수 있는가 */
  auraOk: boolean;
}

export interface EffectTier {
  label: string;
  pow: number;
  value?: ValueSpec;
  count?: number;
}

export interface EffectModule {
  id: string;
  name: string;
  desc: string;
  glyph: string;
  motif: Motif;
  effect: EffectId;
  tiers: EffectTier[];
  extra?: Partial<EffectSpec>;
  /** 대상 모듈 id → 배율. null이면 대상 소켓이 없다 */
  targets: Record<string, number> | null;
  hosts?: Host[];
  /** 허용 트리거 모듈 (없으면 전부) */
  triggers?: string[];
  /** 상시(오라) 효과로 쓸 수 있는가 */
  aura?: boolean;
}

export interface TargetModule {
  id: string;
  name: string;
  desc: string;
  glyph: string;
  spec: TargetSpec;
  /** 플레이어가 직접 고르는 대상 (일반 마법의 발동 시에만) */
  choice?: boolean;
  /** "그 몬스터" — 트리거의 subject가 필요 */
  subject?: 'enemy' | 'ally';
  hosts?: Host[];
  /** 무작위 대상 (상시 효과에 쓸 수 없음) */
  random?: boolean;
}

export interface KeywordModule {
  id: string;
  name: string;
  desc: string;
  glyph: string;
  kw: KeywordInst;
  pow: number;
  hosts: Host[];
}

export interface DrawbackModule {
  id: string;
  name: string;
  desc: string;
  glyph: string;
  /** 줄여주는 파워 */
  relief: number;
  hosts: Host[];
  /** 같은 그룹은 하나만 */
  group?: string;
  keyword?: KeywordInst;
  /** 대가 효과 블록: use = 사용(소환/발동) 시, turnEnd = 내 턴 종료 시, destroyed = 파괴되었을 때 */
  block?: { on: 'use' | 'turnEnd' | 'destroyed'; effect: EffectSpec };
}

// ───────────────────────────── 트리거 (17) ─────────────────────────────

const FIELD_HOSTS: Host[] = ['monster', 'spellCont', 'trapCont'];

export const TRIGGER_MODULES: TriggerModule[] = [
  { id: 'tr_play', name: '발동 시', desc: '이 마법을 발동하면 즉시.', glyph: '發', trigger: 'onPlay', hosts: ['spell', 'spellCont'], mult: 1 },
  { id: 'tr_summon', name: '소환 시', desc: '이 몬스터가 소환되었을 때.', glyph: '召', trigger: 'onSummon', hosts: ['monster'], mult: 1 },
  { id: 'tr_destroyed', name: '파괴되었을 때', desc: '이 카드가 파괴되어 필드를 떠날 때.', glyph: '散', trigger: 'onDestroyed', hosts: FIELD_HOSTS, mult: 0.75 },
  { id: 'tr_attack', name: '공격 선언 시', desc: '이 몬스터가 공격을 선언할 때마다.', glyph: '攻', trigger: 'onAttack', hosts: ['monster'], mult: 1.5 },
  { id: 'tr_attacked', name: '공격받을 때', desc: '이 몬스터가 공격 대상이 되었을 때. 「그 몬스터」는 공격해 온 몬스터.', glyph: '受', trigger: 'onAttacked', hosts: ['monster'], mult: 1, subject: 'enemy' },
  { id: 'tr_battleWin', name: '전투 승리 시', desc: '이 몬스터가 전투로 몬스터를 파괴했을 때.', glyph: '勝', trigger: 'onBattleWin', hosts: ['monster'], mult: 0.9 },
  { id: 'tr_turnStart', name: '내 턴 시작 시', desc: '필드에 있는 동안, 매 내 턴 시작 시.', glyph: '朝', trigger: 'onTurnStart', hosts: FIELD_HOSTS, mult: 1.9 },
  { id: 'tr_turnEnd', name: '내 턴 종료 시', desc: '필드에 있는 동안, 매 내 턴 종료 시.', glyph: '夕', trigger: 'onTurnEnd', hosts: FIELD_HOSTS, mult: 1.8 },
  { id: 'tr_allySummon', name: '아군 소환 시', desc: '다른 아군 몬스터가 소환될 때 (턴당 1회). 「그 몬스터」는 소환된 아군.', glyph: '援', trigger: 'onAllySummon', hosts: FIELD_HOSTS, mult: 1.3, subject: 'ally', limit: 'oncePerTurn' },
  { id: 'tr_allyDestroyed', name: '아군 파괴 시', desc: '다른 아군 몬스터가 파괴될 때 (턴당 1회).', glyph: '弔', trigger: 'onAllyDestroyed', hosts: FIELD_HOSTS, mult: 1, limit: 'oncePerTurn' },
  { id: 'tr_tributed', name: '제물이 되었을 때', desc: '이 몬스터가 제물로 바쳐졌을 때.', glyph: '捧', trigger: 'onTributed', hosts: ['monster'], mult: 0.8 },
  { id: 'tr_damaged', name: '피격 시', desc: '필드에 있는 동안, 내가 LP 피해를 받았을 때 (턴당 1회).', glyph: '痛', trigger: 'onDamaged', hosts: FIELD_HOSTS, mult: 1.1, limit: 'oncePerTurn' },
  { id: 'tr_continuous', name: '상시', desc: '필드에 있는 한 계속 적용된다. ATK/DEF 강화 효과만 가능.', glyph: '常', trigger: 'continuous', hosts: FIELD_HOSTS, mult: 2 },
  { id: 'tr_oppAttack', name: '상대 공격 선언', desc: '[함정] 상대 몬스터가 공격을 선언했을 때. 「그 몬스터」는 공격한 몬스터.', glyph: '迎', trigger: 'onOppAttackDeclare', hosts: ['trap', 'trapCont'], mult: 1, subject: 'enemy', timing: true },
  { id: 'tr_oppSummon', name: '상대 소환', desc: '[함정] 상대가 몬스터를 소환했을 때. 「그 몬스터」는 소환된 몬스터.', glyph: '阻', trigger: 'onOppSummon', hosts: ['trap', 'trapCont'], mult: 1, subject: 'enemy', timing: true },
  { id: 'tr_oppSpell', name: '상대 마법 발동', desc: '[함정] 상대가 마법을 발동했을 때.', glyph: '斷', trigger: 'onOppSpell', hosts: ['trap', 'trapCont'], mult: 0.9, timing: true },
  { id: 'tr_oppTrap', name: '상대 함정 발동', desc: '[함정] 상대가 함정을 발동했을 때.', glyph: '返', trigger: 'onOppTrap', hosts: ['trap', 'trapCont'], mult: 0.6, timing: true },
];

// ───────────────────────────── 조건 (24) ─────────────────────────────

export const CONDITION_MODULES: ConditionModule[] = [
  { id: 'c_grave3', name: '묘지 3', desc: '내 묘지의 몬스터가 3장 이상.', glyph: '墓', mult: 0.7, spec: () => ({ id: 'graveMonstersAtLeast', n: 3 }), auraOk: true },
  { id: 'c_grave5', name: '묘지 5', desc: '내 묘지의 몬스터가 5장 이상.', glyph: '墓', mult: 0.55, spec: () => ({ id: 'graveMonstersAtLeast', n: 5 }), auraOk: true },
  { id: 'c_graveCards8', name: '묘지 카드 8', desc: '내 묘지의 카드가 8장 이상.', glyph: '墓', mult: 0.65, spec: () => ({ id: 'graveCardsAtLeast', n: 8 }), auraOk: true },
  { id: 'c_handLow', name: '빈손', desc: '내 패가 2장 이하.', glyph: '手', mult: 0.75, spec: () => ({ id: 'handAtMost', n: 2 }), auraOk: true },
  { id: 'c_handHigh', name: '풍족한 패', desc: '내 패가 4장 이상.', glyph: '手', mult: 0.8, spec: () => ({ id: 'handAtLeast', n: 4 }), auraOk: true },
  { id: 'c_lpLow', name: '벼랑 끝', desc: '내 LP가 1000 이하.', glyph: '危', mult: 0.5, spec: () => ({ id: 'lpAtMost', n: 1000 }), auraOk: true },
  { id: 'c_lpMid', name: '부상', desc: '내 LP가 2000 이하.', glyph: '傷', mult: 0.7, spec: () => ({ id: 'lpAtMost', n: 2000 }), auraOk: true },
  { id: 'c_lpHigh', name: '건재', desc: '내 LP가 3000 이상.', glyph: '健', mult: 0.8, spec: () => ({ id: 'lpAtLeast', n: 3000 }), auraOk: true },
  { id: 'c_lpBehind', name: '열세', desc: '내 LP가 상대보다 낮은 상태.', glyph: '劣', mult: 0.75, spec: () => ({ id: 'lpBelowOpp' }), auraOk: true },
  { id: 'c_allies2', name: '대열', desc: '내 몬스터가 2체 이상.', glyph: '列', mult: 0.8, spec: () => ({ id: 'myMonstersAtLeast', n: 2 }), auraOk: true },
  { id: 'c_allies3', name: '만원', desc: '내 몬스터가 3체.', glyph: '滿', mult: 0.6, spec: () => ({ id: 'myMonstersAtLeast', n: 3 }), auraOk: true },
  { id: 'c_alone', name: '고군분투', desc: '이 카드 외에 내 몬스터가 없는 상태.', glyph: '孤', mult: 0.75, spec: () => ({ id: 'myFieldEmpty' }), auraOk: true },
  { id: 'c_oppCrowd', name: '포위', desc: '상대 몬스터가 2체 이상.', glyph: '圍', mult: 0.75, spec: () => ({ id: 'oppMonstersAtLeast', n: 2 }), auraOk: true },
  { id: 'c_oppEmpty', name: '무인지경', desc: '상대 몬스터 존이 빈 상태.', glyph: '空', mult: 0.7, spec: () => ({ id: 'oppFieldEmpty' }), auraOk: true },
  { id: 'c_played2', name: '콤보 2', desc: '이번 턴 사용한 카드가 2장 이상.', glyph: '連', mult: 0.8, spec: () => ({ id: 'cardsPlayedAtLeast', n: 2 }), auraOk: true },
  { id: 'c_played3', name: '콤보 3', desc: '이번 턴 사용한 카드가 3장 이상.', glyph: '連', mult: 0.65, spec: () => ({ id: 'cardsPlayedAtLeast', n: 3 }), auraOk: true },
  { id: 'c_turn3', name: '중반전', desc: '3턴째 이후.', glyph: '時', mult: 0.85, spec: () => ({ id: 'turnAtLeast', n: 3 }), auraOk: true },
  { id: 'c_turn5', name: '장기전', desc: '5턴째 이후.', glyph: '時', mult: 0.7, spec: () => ({ id: 'turnAtLeast', n: 5 }), auraOk: true },
  { id: 'c_subjStrong', name: '강자 감지', desc: '「그 몬스터」의 ATK가 1800 이상.', glyph: '強', mult: 0.75, spec: () => ({ id: 'triggerAtkAtLeast', n: 1800 }), needsSubject: true, auraOk: false },
  { id: 'c_subjWeak', name: '약자 감지', desc: '「그 몬스터」의 ATK가 1200 이하.', glyph: '小', mult: 0.8, spec: () => ({ id: 'triggerAtkAtMost', n: 1200 }), needsSubject: true, auraOk: false },
  { id: 'c_subjHigh', name: '상급 감지', desc: '「그 몬스터」의 레벨이 5 이상.', glyph: '級', mult: 0.6, spec: () => ({ id: 'triggerLevelAtLeast', n: 5 }), needsSubject: true, auraOk: false },
  { id: 'c_selfAtk', name: '전투 태세', desc: '이 몬스터가 공격 표시인 상태.', glyph: '構', mult: 0.9, spec: () => ({ id: 'selfInAttack' }), hosts: ['monster'], auraOk: true },
  { id: 'c_kin2', name: '동족 결속', desc: '내 필드에 이 몬스터와 같은 종족이 2체 이상.', glyph: '族', mult: 0.75, spec: (f) => ({ id: 'tribeCountAtLeast', n: 2, tribe: f.tribe ?? 'warrior' }), hosts: ['monster'], auraOk: true },
  { id: 'c_chance', name: '도박', desc: '50% 확률.', glyph: '賭', mult: 0.5, spec: () => ({ id: 'chance', n: 50 }), auraOk: false },
];

// ───────────────────────────── 대상 (19) ─────────────────────────────

export const TARGET_MODULES: TargetModule[] = [
  { id: 'tg_opp', name: '상대', desc: '상대 듀얼리스트.', glyph: '敵', spec: { id: 'opp' } },
  { id: 'tg_me', name: '나', desc: '나 자신.', glyph: '我', spec: { id: 'me' } },
  { id: 'tg_self', name: '이 몬스터', desc: '이 카드 자신.', glyph: '己', spec: { id: 'self' }, hosts: ['monster'] },
  { id: 'tg_chosenEnemy', name: '선택한 적 몬스터', desc: '발동할 때 고른 상대 몬스터 1체. (발동 시 효과 전용)', glyph: '狙', spec: { id: 'chosenEnemyMonster' }, choice: true },
  { id: 'tg_chosenAny', name: '선택한 적', desc: '발동할 때 고른 상대 몬스터 1체 또는 상대. (발동 시 효과 전용)', glyph: '狙', spec: { id: 'chosenEnemyAny' }, choice: true },
  { id: 'tg_chosenAlly', name: '선택한 아군', desc: '발동할 때 고른 내 몬스터 1체. (발동 시 효과 전용)', glyph: '選', spec: { id: 'chosenAllyMonster' }, choice: true },
  { id: 'tg_enemyAll', name: '적 몬스터 전체', desc: '상대 몬스터 전부.', glyph: '衆', spec: { id: 'enemyMonsters' } },
  { id: 'tg_allAll', name: '필드 전체', desc: '양쪽 필드의 몬스터 전부. 내 몬스터도 휘말린다.', glyph: '全', spec: { id: 'allMonsters' } },
  { id: 'tg_randomEnemy', name: '무작위 적', desc: '무작위 상대 몬스터 1체.', glyph: '亂', spec: { id: 'randomEnemyMonster' }, random: true },
  { id: 'tg_strongEnemy', name: '최강의 적', desc: 'ATK가 가장 높은 상대 몬스터.', glyph: '王', spec: { id: 'strongestEnemyMonster' } },
  { id: 'tg_weakEnemy', name: '최약의 적', desc: 'ATK가 가장 낮은 상대 몬스터.', glyph: '卒', spec: { id: 'weakestEnemyMonster' } },
  { id: 'tg_allyAll', name: '아군 전체', desc: '내 몬스터 전부.', glyph: '群', spec: { id: 'allyMonsters' } },
  { id: 'tg_otherAllies', name: '다른 아군 전체', desc: '이 카드를 제외한 내 몬스터 전부.', glyph: '伴', spec: { id: 'otherAllyMonsters' } },
  { id: 'tg_strongAlly', name: '최강의 아군', desc: 'ATK가 가장 높은 내 몬스터.', glyph: '將', spec: { id: 'strongestAllyMonster' } },
  { id: 'tg_weakAlly', name: '최약의 아군', desc: 'ATK가 가장 낮은 내 몬스터.', glyph: '兵', spec: { id: 'weakestAllyMonster' } },
  { id: 'tg_subjEnemy', name: '그 몬스터 (적)', desc: '트리거가 가리키는 상대 몬스터 — 공격해 온 몬스터, 소환된 몬스터.', glyph: '其', spec: { id: 'triggerMonster' }, subject: 'enemy' },
  { id: 'tg_subjAlly', name: '그 몬스터 (아군)', desc: '트리거가 가리키는 아군 — 방금 소환된 아군.', glyph: '其', spec: { id: 'triggerMonster' }, subject: 'ally' },
  { id: 'tg_randomSet', name: '세트 카드 1장', desc: '상대가 세팅한 카드 1장 (무작위).', glyph: '伏', spec: { id: 'randomEnemySetCard' }, random: true },
  { id: 'tg_allSets', name: '세트 카드 전부', desc: '상대가 세팅한 카드 전부.', glyph: '暴', spec: { id: 'enemySetCards' } },
];

// ───────────────────────────── 효과 (31) ─────────────────────────────

const ENEMY_MON = { tg_chosenEnemy: 1, tg_strongEnemy: 1.05, tg_weakEnemy: 0.7, tg_randomEnemy: 0.7, tg_subjEnemy: 0.95, tg_enemyAll: 1.7, tg_allAll: 1.0 };
const ENEMY_MON_SINGLE = { tg_chosenEnemy: 1, tg_strongEnemy: 1.05, tg_weakEnemy: 0.7, tg_randomEnemy: 0.7, tg_subjEnemy: 0.95, tg_enemyAll: 1.7 };
const ALLY_MON = { tg_self: 1, tg_chosenAlly: 1.1, tg_strongAlly: 1, tg_weakAlly: 0.9, tg_subjAlly: 1, tg_allyAll: 1.7, tg_otherAllies: 1.4 };

const t4 = (vals: number[], pows: number[], unit = ''): EffectTier[] => vals.map((v, i) => ({ label: `${v}${unit}`, pow: pows[i], value: v }));

export const EFFECT_MODULES: EffectModule[] = [
  {
    id: 'ef_damage', name: '피해', desc: '대상에게 피해. 몬스터가 받으면 DEF가 깎이고, 0이 되면 파괴된다.', glyph: '擊', motif: 'blast', effect: 'damage',
    tiers: t4([300, 500, 800, 1200], [3, 5, 8, 12]),
    targets: { tg_opp: 1, tg_chosenAny: 1.1, tg_chosenEnemy: 0.85, tg_enemyAll: 1.5, tg_allAll: 0.9, tg_randomEnemy: 0.65, tg_strongEnemy: 0.9, tg_weakEnemy: 0.7, tg_subjEnemy: 0.85 },
  },
  { id: 'ef_heal', name: 'LP 회복', desc: '내 LP를 회복한다.', glyph: '癒', motif: 'heal', effect: 'heal', tiers: t4([300, 600, 1000, 1500], [2, 4, 6, 8]), targets: null },
  { id: 'ef_draw', name: '드로우', desc: '카드를 뽑는다.', glyph: '識', motif: 'knowledge', effect: 'draw', tiers: t4([1, 2, 3], [6, 11, 16], '장'), targets: null },
  {
    id: 'ef_destroy', name: '파괴', desc: '대상을 파괴한다.', glyph: '破', motif: 'shatter', effect: 'destroy',
    tiers: [{ label: '파괴', pow: 15 }],
    targets: { ...ENEMY_MON, tg_enemyAll: 2.2, tg_allAll: 1.1, tg_randomSet: 0.5, tg_allSets: 1.1 },
  },
  { id: 'ef_atkUp', name: 'ATK 강화', desc: '대상의 ATK를 영구히 올린다.', glyph: '剛', motif: 'power', effect: 'modAtk', tiers: t4([300, 500, 800, 1200], [2, 3, 5, 7.5]), targets: ALLY_MON, aura: true },
  { id: 'ef_defUp', name: 'DEF 강화', desc: '대상의 DEF를 영구히 올린다.', glyph: '堅', motif: 'guard', effect: 'modDef', tiers: t4([300, 500, 800, 1200], [1, 2, 3, 4.5]), targets: ALLY_MON, aura: true },
  { id: 'ef_statsUp', name: 'ATK/DEF 강화', desc: '대상의 ATK와 DEF를 함께 올린다.', glyph: '昇', motif: 'power', effect: 'modStats', tiers: t4([300, 500, 800], [3, 4.5, 7]), targets: ALLY_MON, aura: true },
  { id: 'ef_atkSurge', name: '일시 강화', desc: '이번 턴 동안만 대상의 ATK를 크게 올린다.', glyph: '迅', motif: 'storm', effect: 'modAtk', extra: { duration: 'turn' }, tiers: t4([500, 800, 1200, 1600], [1.5, 2.5, 3.5, 5]), targets: ALLY_MON },
  {
    id: 'ef_atkDown', name: 'ATK 약체', desc: '대상 상대 몬스터의 ATK를 영구히 내린다.', glyph: '衰', motif: 'void', effect: 'modAtk',
    tiers: [{ label: '-300', pow: 2, value: -300 }, { label: '-500', pow: 3, value: -500 }, { label: '-800', pow: 5, value: -800 }],
    targets: ENEMY_MON_SINGLE, aura: true,
  },
  { id: 'ef_seal', name: '봉인', desc: '대상은 공격할 수 없고 표시 형식을 바꿀 수 없다.', glyph: '封', motif: 'chain', effect: 'setStatus', extra: { status: 'seal' }, tiers: t4([1, 2], [4, 7], '턴'), targets: ENEMY_MON_SINGLE },
  {
    id: 'ef_vuln', name: '취약', desc: '몬스터: 전투 시 수치 30% 감소. 듀얼리스트: 받는 LP 피해 50% 증가.', glyph: '脆', motif: 'void', effect: 'setStatus', extra: { status: 'vulnerable' },
    tiers: t4([1, 2], [3, 5], '턴'), targets: { ...ENEMY_MON_SINGLE, tg_opp: 1.3 },
  },
  { id: 'ef_weak', name: '약화', desc: '대상이 공격할 때 ATK 30% 감소.', glyph: '弱', motif: 'void', effect: 'setStatus', extra: { status: 'weak' }, tiers: t4([1, 2], [3, 5], '턴'), targets: ENEMY_MON_SINGLE },
  {
    id: 'ef_stealth', name: '은신', desc: '대상은 공격·효과의 대상이 되지 않는다. 공격하면 풀린다.', glyph: '隱', motif: 'eye', effect: 'setStatus', extra: { status: 'stealth' },
    tiers: t4([1, 2], [2, 3.5], '턴'), targets: { tg_self: 1, tg_chosenAlly: 1.1, tg_strongAlly: 1, tg_weakAlly: 0.8, tg_subjAlly: 1, tg_allyAll: 1.6 },
  },
  { id: 'ef_energy', name: '에너지', desc: '이번 턴 에너지를 얻는다.', glyph: '力', motif: 'storm', effect: 'gainEnergy', tiers: t4([1, 2], [8, 16]), targets: null },
  { id: 'ef_negateAtk', name: '공격 무효', desc: '그 공격을 무효로 한다. (상대 공격 선언 함정 전용)', glyph: '防', motif: 'guard', effect: 'negateAttack', tiers: [{ label: '무효', pow: 9 }], targets: null, triggers: ['tr_oppAttack'] },
  { id: 'ef_negate', name: '발동 무효', desc: '바로 아래 체인의 발동을 무효로 하고 파괴한다. (상대 마법·함정 발동 함정 전용)', glyph: '無', motif: 'void', effect: 'negate', tiers: [{ label: '무효', pow: 12 }], targets: null, triggers: ['tr_oppSpell', 'tr_oppTrap'] },
  { id: 'ef_bounce', name: '되돌리기', desc: '대상을 주인의 패로 되돌린다. 적은 그 몬스터를 다시 써야 한다.', glyph: '還', motif: 'cycle', effect: 'bounce', tiers: [{ label: '귀환', pow: 8 }], targets: { ...ENEMY_MON_SINGLE, tg_enemyAll: 2 } },
  { id: 'ef_token', name: '잉크 위습', desc: '「잉크 위습」(ATK 500 / DEF 500) 토큰을 특수 소환한다.', glyph: '影', motif: 'clone', effect: 'summonToken', extra: { card: 'tok_ink_wisp' }, tiers: [{ label: '1체', pow: 5, count: 1 }, { label: '2체', pow: 9, count: 2 }], targets: null },
  { id: 'ef_revive', name: '소생', desc: '내 묘지에서 ATK가 가장 높은 몬스터를 특수 소환한다.', glyph: '甦', motif: 'rise', effect: 'revive', tiers: [{ label: '1체', pow: 12, count: 1 }], targets: null },
  { id: 'ef_create', name: '스파크 생성', desc: '「아크 스파크」를 패에 넣는다.', glyph: '創', motif: 'knowledge', effect: 'addToHand', extra: { card: 'ins_arc_spark' }, tiers: [{ label: '1장', pow: 6, count: 1 }, { label: '2장', pow: 11, count: 2 }], targets: null },
  {
    id: 'ef_repair', name: '수복', desc: '대상 몬스터가 입은 DEF 피해를 회복한다.', glyph: '修', motif: 'heal', effect: 'repair',
    tiers: t4([500, 1000], [1.5, 3]), targets: { tg_self: 1, tg_allyAll: 1.6, tg_strongAlly: 1, tg_weakAlly: 0.9, tg_chosenAlly: 1.1 },
  },
  { id: 'ef_toDef', name: '수비 강제', desc: '대상 상대 몬스터를 수비 표시로 바꾼다.', glyph: '伏', motif: 'guard', effect: 'changePosition', extra: { position: 'def' }, tiers: [{ label: '수비', pow: 4 }], targets: ENEMY_MON_SINGLE },
  { id: 'ef_banish', name: '제외', desc: '대상을 묘지가 아닌 제외 존으로 날려버린다.', glyph: '滅', motif: 'void', effect: 'banish', tiers: [{ label: '제외', pow: 16 }], targets: { tg_chosenEnemy: 1, tg_strongEnemy: 1.05, tg_randomEnemy: 0.7, tg_subjEnemy: 0.95, tg_weakEnemy: 0.7 } },
  { id: 'ef_mill', name: '묘지 채우기', desc: '내 덱 위에서 카드를 묘지로 보낸다.', glyph: '葬', motif: 'cycle', effect: 'mill', tiers: t4([2, 3, 5], [1.5, 2, 3], '장'), targets: null },
  { id: 'ef_drain', name: '흡수', desc: '상대에게 피해를 주고, 그만큼 LP를 회복한다.', glyph: '吸', motif: 'drain', effect: 'drain', tiers: t4([300, 500, 800], [5, 8, 12]), targets: null },
  { id: 'ef_recover', name: '묘지 회수', desc: '내 묘지에서 가장 최근에 놓인 몬스터 카드를 패로 가져온다.', glyph: '回', motif: 'rise', effect: 'recover', tiers: [{ label: '1장', pow: 6, count: 1 }, { label: '2장', pow: 11, count: 2 }], targets: null },
  { id: 'ef_cleanse', name: '정화', desc: '내 몬스터와 나에게 걸린 봉인·취약·약화를 모두 해제한다.', glyph: '淨', motif: 'heal', effect: 'cleanse', tiers: [{ label: '정화', pow: 3 }], targets: null },
  { id: 'ef_energyNext', name: '충전', desc: '다음 내 턴 에너지가 늘어난다.', glyph: '蓄', motif: 'storm', effect: 'energyNext', tiers: t4([1, 2], [5, 10]), targets: null },
  { id: 'ef_drawNext', name: '예지', desc: '다음 내 턴 드로우가 늘어난다.', glyph: '豫', motif: 'eye', effect: 'drawNext', tiers: t4([1, 2], [4, 8], '장'), targets: null },
  {
    id: 'ef_graveBlast', name: '묘지 화력', desc: '내 묘지의 몬스터 수에 비례한 피해.', glyph: '骸', motif: 'blast', effect: 'damage',
    tiers: [
      { label: '×100', pow: 4, value: { per: 'graveMonsters', x: 100 } },
      { label: '×200', pow: 8, value: { per: 'graveMonsters', x: 200 } },
      { label: '×300', pow: 12, value: { per: 'graveMonsters', x: 300 } },
    ],
    targets: { tg_opp: 1, tg_chosenAny: 1.1, tg_enemyAll: 1.5, tg_randomEnemy: 0.65, tg_strongEnemy: 0.9 },
  },
  {
    id: 'ef_rally', name: '결속', desc: '내 몬스터 수에 비례해 ATK를 올린다.', glyph: '結', motif: 'power', effect: 'modAtk',
    tiers: [
      { label: '×200', pow: 3, value: { per: 'myMonsters', x: 200 } },
      { label: '×300', pow: 4.5, value: { per: 'myMonsters', x: 300 } },
      { label: '×400', pow: 6, value: { per: 'myMonsters', x: 400 } },
    ],
    targets: ALLY_MON, aura: true,
  },
];

// ───────────────────────────── 키워드 (10) ─────────────────────────────

const MON: Host[] = ['monster'];
const ANY: Host[] = ALL_HOSTS;

export const KEYWORD_MODULES: KeywordModule[] = [
  { id: 'kw_pierce', name: '관통', desc: '수비 표시를 공격하면 넘친 만큼 LP 피해.', glyph: '貫', kw: { id: 'pierce' }, pow: 3, hosts: MON },
  { id: 'kw_guard', name: '수호', desc: '상대는 수호 몬스터만 공격할 수 있다.', glyph: '護', kw: { id: 'guard' }, pow: 2.5, hosts: MON },
  { id: 'kw_haste', name: '속공', desc: '소환한 턴에도 공격할 수 있다.', glyph: '速', kw: { id: 'haste' }, pow: 4, hosts: MON },
  { id: 'kw_regen', name: '재생 2', desc: '내 턴 시작 시 LP 200 회복.', glyph: '生', kw: { id: 'regen', n: 2 }, pow: 4, hosts: MON },
  { id: 'kw_retain', name: '보존', desc: '턴 종료 시 패에서 버려지지 않는다.', glyph: '保', kw: { id: 'retain' }, pow: 2.5, hosts: ANY },
  { id: 'kw_chain', name: '연쇄', desc: '이번 턴 이미 카드를 썼다면 발동·소환 효과가 한 번 더.', glyph: '鎖', kw: { id: 'chain' }, pow: 4, hosts: ['monster', 'spell'] },
  { id: 'kw_reflect', name: '반사', desc: '공격받으면 공격한 몬스터에게 DEF 절반의 피해.', glyph: '鏡', kw: { id: 'reflect' }, pow: 3, hosts: MON },
  { id: 'kw_stealth', name: '은신', desc: '소환 시 1턴 동안 대상이 되지 않는다.', glyph: '隱', kw: { id: 'stealth' }, pow: 2.5, hosts: MON },
  { id: 'kw_revive', name: '부활', desc: '처음 파괴될 때 수치가 절반이 되어 되살아난다.', glyph: '甦', kw: { id: 'revive' }, pow: 7, hosts: MON },
  { id: 'kw_innate', name: '선수', desc: '듀얼 시작 시 반드시 첫 패에 들어온다.', glyph: '先', kw: { id: 'innate' }, pow: 3, hosts: ANY },
];

// ───────────────────────────── 대가 (27) ─────────────────────────────

const FIELDY: Host[] = ['monster', 'spellCont', 'trapCont'];

export const DRAWBACK_MODULES: DrawbackModule[] = [
  { id: 'db_lp300', name: '피의 서명', desc: '사용할 때마다 LP 300 지불.', glyph: '血', relief: 3, hosts: ANY, group: 'lp', block: { on: 'use', effect: { id: 'loseLp', value: 300 } } },
  { id: 'db_lp600', name: '피의 계약', desc: '사용할 때마다 LP 600 지불.', glyph: '血', relief: 6, hosts: ANY, group: 'lp', block: { on: 'use', effect: { id: 'loseLp', value: 600 } } },
  { id: 'db_lp1000', name: '피의 맹세', desc: '사용할 때마다 LP 1000 지불.', glyph: '血', relief: 9.5, hosts: ANY, group: 'lp', block: { on: 'use', effect: { id: 'loseLp', value: 1000 } } },
  { id: 'db_draw1', name: '망각', desc: '사용하면 다음 턴 드로우 -1.', glyph: '忘', relief: 4, hosts: ANY, group: 'draw', block: { on: 'use', effect: { id: 'drawPenalty', value: 1, target: { id: 'me' } } } },
  { id: 'db_draw2', name: '깊은 망각', desc: '사용하면 다음 턴 드로우 -2.', glyph: '忘', relief: 7, hosts: ANY, group: 'draw', block: { on: 'use', effect: { id: 'drawPenalty', value: 2, target: { id: 'me' } } } },
  { id: 'db_curse1', name: '잉크 번짐', desc: '사용하면 내 덱에 「잉크 얼룩」 1장을 섞는다.', glyph: '汚', relief: 4, hosts: ANY, group: 'curse', block: { on: 'use', effect: { id: 'addCurse', card: 'cur_ink_blot', count: 1, target: { id: 'me' } } } },
  { id: 'db_curse2', name: '잉크 범람', desc: '사용하면 내 덱에 「잉크 얼룩」 2장을 섞는다.', glyph: '汚', relief: 7, hosts: ANY, group: 'curse', block: { on: 'use', effect: { id: 'addCurse', card: 'cur_ink_blot', count: 2, target: { id: 'me' } } } },
  { id: 'db_doom3', name: '시한부 3', desc: '자괴 3: 내 턴이 3번 끝나면 스스로 파괴된다.', glyph: '朽', relief: 5, hosts: FIELDY, group: 'doom', keyword: { id: 'doom', n: 3 } },
  { id: 'db_doom2', name: '시한부 2', desc: '자괴 2: 내 턴이 2번 끝나면 스스로 파괴된다.', glyph: '朽', relief: 7, hosts: FIELDY, group: 'doom', keyword: { id: 'doom', n: 2 } },
  { id: 'db_doom1', name: '하루살이', desc: '자괴 1: 내 턴이 끝나면 스스로 파괴된다.', glyph: '朽', relief: 9.5, hosts: FIELDY, group: 'doom', keyword: { id: 'doom', n: 1 } },
  { id: 'db_oppAtk', name: '적에게 힘을', desc: '사용하면 상대 몬스터 전체 ATK +500 (영구).', glyph: '授', relief: 6, hosts: ANY, block: { on: 'use', effect: { id: 'modAtk', value: 500, target: { id: 'enemyMonsters' } } } },
  { id: 'db_unique', name: '유일', desc: '이 카드는 듀얼당 1번만 사용할 수 있다.', glyph: '唯', relief: 4, hosts: ANY, keyword: { id: 'unique' } },
  { id: 'db_sticky', name: '고착', desc: '패에서 버려지지 않고, 턴 종료 시 패에 남아 있으면 LP 200을 잃는다.', glyph: '粘', relief: 4, hosts: ANY, group: 'hand', keyword: { id: 'sticky' } },
  { id: 'db_ethereal', name: '휘발', desc: '턴 종료 시 패에 남아 있으면 제외된다.', glyph: '霧', relief: 3, hosts: ANY, group: 'hand', keyword: { id: 'ethereal' } },
  { id: 'db_exhaust', name: '소멸', desc: '사용 후 묘지 대신 제외 존으로 간다.', glyph: '燼', relief: 2.5, hosts: ANY, keyword: { id: 'exhaust' } },
  { id: 'db_energy1', name: '탈진', desc: '사용하면 다음 턴 에너지 -1.', glyph: '疲', relief: 6, hosts: ANY, block: { on: 'use', effect: { id: 'energyNext', value: -1 } } },
  { id: 'db_discard1', name: '흘림', desc: '사용하면 내 패에서 무작위 1장을 버린다.', glyph: '落', relief: 4, hosts: ANY, group: 'discard', block: { on: 'use', effect: { id: 'discardRandom', value: 1 } } },
  { id: 'db_discard2', name: '쏟아짐', desc: '사용하면 내 패에서 무작위 2장을 버린다.', glyph: '落', relief: 7, hosts: ANY, group: 'discard', block: { on: 'use', effect: { id: 'discardRandom', value: 2 } } },
  { id: 'db_mill3', name: '마모', desc: '사용하면 내 덱 위 3장을 묘지로 보낸다.', glyph: '磨', relief: 2.5, hosts: ANY, block: { on: 'use', effect: { id: 'mill', value: 3 } } },
  { id: 'db_banishGrave', name: '망자의 값', desc: '사용하면 내 묘지에서 가장 오래된 카드 3장을 제외한다.', glyph: '葬', relief: 3, hosts: ANY, block: { on: 'use', effect: { id: 'banishGrave', value: 3 } } },
  { id: 'db_shackled', name: '속박', desc: '이 몬스터는 공격할 수 없다.', glyph: '縛', relief: 8, hosts: MON, keyword: { id: 'shackled' } },
  { id: 'db_selfVuln', name: '유리 몸', desc: '소환 시 이 몬스터에게 취약 2.', glyph: '璃', relief: 3, hosts: MON, block: { on: 'use', effect: { id: 'setStatus', status: 'vulnerable', value: 2, target: { id: 'self' } } } },
  { id: 'db_meVuln', name: '무방비', desc: '사용하면 나에게 취약 1 (받는 LP 피해 +50%).', glyph: '晒', relief: 4, hosts: ANY, block: { on: 'use', effect: { id: 'setStatus', status: 'vulnerable', value: 1, target: { id: 'me' } } } },
  { id: 'db_upkeep', name: '유지비', desc: '필드에 있는 동안 내 턴 종료 시마다 LP 200 지불.', glyph: '租', relief: 5, hosts: FIELDY, block: { on: 'turnEnd', effect: { id: 'loseLp', value: 200 } } },
  { id: 'db_deathToll', name: '사후 청구서', desc: '이 카드가 파괴되면 LP 500 지불.', glyph: '弔', relief: 3, hosts: FIELDY, block: { on: 'destroyed', effect: { id: 'loseLp', value: 500 } } },
  { id: 'db_sacrifice', name: '희생 강요', desc: '사용하면 이 카드 외의 ATK가 가장 낮은 내 몬스터를 파괴한다.', glyph: '犧', relief: 6, hosts: ANY, block: { on: 'use', effect: { id: 'destroy', target: { id: 'weakestOtherAlly' } } } },
  { id: 'db_healOpp', name: '적에게 자비를', desc: '사용하면 상대 LP 500 회복.', glyph: '慈', relief: 4, hosts: ANY, block: { on: 'use', effect: { id: 'heal', value: 500, target: { id: 'opp' } } } },
];

// ───────────────────────────── 조회 ─────────────────────────────

function index<T extends { id: string }>(list: T[]): Map<string, T> {
  const m = new Map<string, T>();
  for (const x of list) {
    if (m.has(x.id)) throw new Error(`중복 모듈 id: ${x.id}`);
    m.set(x.id, x);
  }
  return m;
}

export const TRIGGER_BY_ID = index(TRIGGER_MODULES);
export const CONDITION_BY_ID = index(CONDITION_MODULES);
export const EFFECT_BY_ID = index(EFFECT_MODULES);
export const TARGET_BY_ID = index(TARGET_MODULES);
export const KEYWORD_BY_ID = index(KEYWORD_MODULES);
export const DRAWBACK_BY_ID = index(DRAWBACK_MODULES);

export const MODULE_COUNTS = {
  triggers: TRIGGER_MODULES.length,
  conditions: CONDITION_MODULES.length,
  effects: EFFECT_MODULES.length,
  targets: TARGET_MODULES.length,
  keywords: KEYWORD_MODULES.length,
  drawbacks: DRAWBACK_MODULES.length,
};
