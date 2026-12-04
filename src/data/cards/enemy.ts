/** 적 듀얼리스트 전용 카드. 플레이어 카드와 같은 효과 엔진으로 동작한다. */
import type { CardDef } from '../../engine/types';

export const ENEMY_CARDS: CardDef[] = [
  // ── 거리 듀얼리스트 잭스 (야수 / 난전) ──
  {
    id: 'en_alley_hound', name: '골목 들개', kind: 'monster', cost: 1, rarity: 'common', pool: 'enemy',
    level: 3, atk: 1400, def: 700, attribute: 'earth', tribe: 'beast', effects: [],
    flavor: '목줄은 오래전에 씹어 먹었다.',
  },
  {
    id: 'en_chain_hyena', name: '쇠사슬 하이에나', kind: 'monster', cost: 2, rarity: 'common', pool: 'enemy',
    level: 4, atk: 1800, def: 1000, attribute: 'dark', tribe: 'beast', keywords: [{ id: 'pierce' }], effects: [],
    flavor: '웃음소리가 들리면 이미 늦었다.',
  },
  {
    id: 'en_gang_brawl', name: '패싸움', kind: 'spell', spellType: 'normal', cost: 1, rarity: 'common', pool: 'enemy',
    effects: [{ trigger: { id: 'onPlay' }, effects: [{ id: 'modAtk', value: 600, duration: 'turn', target: { id: 'allyMonsters' } }] }],
    flavor: '"다 덤벼!" 진짜로 다 덤비면 곤란하다.',
  },
  {
    id: 'en_brick_throw', name: '벽돌 투척', kind: 'spell', spellType: 'normal', cost: 1, rarity: 'common', pool: 'enemy',
    effects: [{ trigger: { id: 'onPlay' }, effects: [{ id: 'damage', value: 500, target: { id: 'opp' } }] }],
    flavor: '듀얼 규칙엔 벽돌 금지 조항이 없다. 아직은.',
  },
  {
    id: 'en_alley_trap', name: '뒷골목 매복', kind: 'trap', trapType: 'normal', cost: 1, rarity: 'common', pool: 'enemy',
    effects: [{ trigger: { id: 'onOppSummon' }, effects: [{ id: 'damage', value: 700, target: { id: 'triggerMonster' } }] }],
    flavor: '이 골목엔 가로등이 없다. 일부러.',
  },
  // ── 견습 연구원 미라 (기계 / 드론) ──
  {
    id: 'en_scout_drone', name: '정찰 드론 MK-2', kind: 'monster', cost: 1, rarity: 'common', pool: 'enemy',
    level: 2, atk: 1200, def: 800, attribute: 'machine', tribe: 'machine',
    effects: [{ trigger: { id: 'onDestroyed' }, effects: [{ id: 'damage', value: 400, target: { id: 'opp' } }] }],
    flavor: '추락하면서도 데이터는 전송한다. 과연 회사의 자랑.',
  },
  {
    id: 'en_repair_drone', name: '수리 드론', kind: 'monster', cost: 1, rarity: 'common', pool: 'enemy',
    level: 3, atk: 800, def: 1700, attribute: 'machine', tribe: 'machine',
    effects: [{ trigger: { id: 'onTurnStart' }, effects: [{ id: 'repair', value: 500, target: { id: 'allyMonsters' } }] }],
    flavor: '고장 난 걸 고친다. 고장 낸 놈은 못 고친다.',
  },
  {
    id: 'en_overload_laser', name: '과부하 레이저', kind: 'spell', spellType: 'normal', cost: 1, rarity: 'common', pool: 'enemy',
    effects: [{ trigger: { id: 'onPlay' }, effects: [{ id: 'damage', value: 1000, target: { id: 'strongestEnemyMonster' } }, { id: 'damage', value: 300, target: { id: 'opp' } }] }],
    flavor: '출력 제한 해제. 연구실 벽이 또 뚫렸다.',
  },
  {
    id: 'en_firewall', name: '방화벽', kind: 'trap', trapType: 'normal', cost: 1, rarity: 'common', pool: 'enemy',
    effects: [{ trigger: { id: 'onOppAttackDeclare' }, effects: [{ id: 'negateAttack' }] }],
    flavor: '접근 거부. 사유: 그냥.',
  },
  // ── 가면 결사단 녹스 (엘리트 / 암흑 의식) ──
  {
    id: 'en_ritual_minion', name: '의식의 하수인', kind: 'monster', cost: 1, rarity: 'common', pool: 'enemy',
    level: 3, atk: 1200, def: 1000, attribute: 'dark', tribe: 'fiend',
    effects: [{ trigger: { id: 'onDestroyed' }, effects: [{ id: 'damage', value: 400, target: { id: 'opp' } }] }],
    flavor: '가면 아래 표정은 아무도 모른다. 본인도.',
  },
  {
    id: 'en_abyss_priest', name: '심연의 사제', kind: 'monster', cost: 2, rarity: 'super', pool: 'enemy',
    level: 6, atk: 2400, def: 1800, attribute: 'dark', tribe: 'fiend',
    effects: [{ trigger: { id: 'onSummon' }, effects: [{ id: 'modAtk', value: -400, target: { id: 'enemyMonsters' } }] }],
    flavor: '그가 읊는 기도는 신이 아니라 탑에게 바쳐진다.',
  },
  {
    id: 'en_cursed_mirror', name: '저주받은 거울', kind: 'trap', trapType: 'counter', cost: 1, rarity: 'rare', pool: 'enemy',
    effects: [{ trigger: { id: 'onOppSpell' }, effects: [{ id: 'negate', target: { id: 'chainBelow' } }, { id: 'damage', value: 300, target: { id: 'opp' } }] }],
    flavor: '거울에 비친 주문은 시전자를 문다.',
  },
  {
    id: 'en_dark_rite', name: '암흑 의식', kind: 'spell', spellType: 'normal', cost: 1, rarity: 'rare', pool: 'enemy',
    effects: [{ trigger: { id: 'onPlay' }, effects: [{ id: 'loseLp', value: 500 }, { id: 'damage', value: 1000, target: { id: 'opp' } }] }],
    flavor: '대가는 언제나 피로 치른다. 다행히 홀로그램 피다.',
  },
  {
    id: 'en_hex_seal', name: '주박의 인장', kind: 'trap', trapType: 'normal', cost: 1, rarity: 'common', pool: 'enemy',
    effects: [{ trigger: { id: 'onOppAttackDeclare' }, effects: [{ id: 'setStatus', status: 'seal', value: 2, target: { id: 'triggerMonster' } }, { id: 'negateAttack' }] }],
    flavor: '움직이려는 순간, 그림자가 발목을 문다.',
  },
  // ── 기어하트 그룹 후계자 레오나르트 (1막 보스 / 기계 군단) ──
  {
    id: 'en_steel_guard', name: '강철 근위병', kind: 'monster', cost: 1, rarity: 'common', pool: 'enemy',
    level: 4, atk: 1500, def: 1800, attribute: 'machine', tribe: 'machine', keywords: [{ id: 'guard' }], effects: [],
    flavor: '기어하트 그룹 정규직. 복지가 아주 좋다.',
  },
  {
    id: 'en_fortress_cannon', name: '포트리스 캐논', kind: 'monster', cost: 2, rarity: 'rare', pool: 'enemy',
    level: 5, atk: 2200, def: 1200, attribute: 'machine', tribe: 'machine', keywords: [{ id: 'pierce' }], effects: [],
    flavor: '포탄 한 발이 서민 한 달 월급이다. 그래서 아끼지 않는다.',
  },
  {
    id: 'en_gearheart_titan', name: '기어하트 타이탄', kind: 'monster', cost: 3, rarity: 'ultra', pool: 'enemy',
    level: 8, atk: 3200, def: 2800, attribute: 'machine', tribe: 'machine',
    effects: [{ trigger: { id: 'onSummon' }, effects: [{ id: 'damage', value: 700, target: { id: 'enemyMonsters' } }] }],
    flavor: '그룹의 자본과 기술, 그리고 자존심의 결정체.',
  },
  {
    id: 'en_capital_power', name: '자본의 힘', kind: 'spell', spellType: 'normal', cost: 1, rarity: 'rare', pool: 'enemy',
    effects: [{ trigger: { id: 'onPlay' }, effects: [{ id: 'heal', value: 800 }, { id: 'modAtk', value: 300, target: { id: 'allyMonsters' } }] }],
    flavor: '"돈으로 안 되는 건 없어. 돈이 부족할 뿐이지."',
  },
  {
    id: 'en_hostile_takeover', name: '적대적 인수', kind: 'trap', trapType: 'normal', cost: 1, rarity: 'super', pool: 'enemy',
    effects: [{ trigger: { id: 'onOppSummon' }, conditions: [{ id: 'triggerAtkAtLeast', n: 1800 }], effects: [{ id: 'destroy', target: { id: 'triggerMonster' } }] }],
    flavor: '좋은 카드네. 이제 우리 회사 거야.',
  },
  {
    id: 'en_gearheart_tower', name: '기어하트 타워', kind: 'spell', spellType: 'field', cost: 1, rarity: 'rare', pool: 'enemy',
    effects: [{ trigger: { id: 'continuous' }, effects: [{ id: 'modAtk', value: 300, target: { id: 'allMonsters', filter: { tribe: 'machine' } } }] }],
    flavor: '네오 아르카에서 두 번째로 높은 건물. 첫 번째가 마음에 안 든다.',
  },
];
