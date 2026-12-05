/** 적 듀얼리스트 정의 + AI 패턴. 대사는 dialogue.ts 에 분리. */
import type { Attribute } from '../engine/types';

export interface EnemyStep {
  do: 'summon' | 'set' | 'spell';
  card: string;
  position?: 'atk' | 'def';
}

export interface EnemyMove {
  id: string;
  /** 인텐트 패널에 표시될 행동 이름 */
  label: string;
  steps: EnemyStep[];
  weight?: number;
  /** 같은 행동 연속 사용 최대 횟수 */
  maxRepeat?: number;
  /** 이 턴 이후에만 사용 */
  minTurn?: number;
  /** 이 행동이 의미 있으려면 필요한 조건 */
  needs?: ('enemyMonster' | 'playerMonster' | 'freeST')[];
}

export interface EnemyDef {
  id: string;
  name: string;
  title: string;
  tier: 'normal' | 'elite' | 'boss';
  /** 라이벌 난입 노드 전용 (엘리트 풀에서 제외) */
  rival?: boolean;
  act: number;
  lp: number;
  attribute: Attribute;
  color: number;
  ai: {
    pattern: 'sequence' | 'weighted';
    opening?: string[];
    moves: EnemyMove[];
  };
  startField?: { monsters?: string[]; sets?: string[]; field?: string };
  /** 보스 2페이즈: LP가 threshold(최대 LP 대비 비율) 이하가 되면 전환. AI 교체 + 진입 시 특수 소환 */
  phase2?: {
    threshold: number;
    title: string;
    ai: EnemyDef['ai'];
    onEnter?: string[];
  };
}

export const ENEMIES: EnemyDef[] = [
  {
    id: 'street_jax',
    name: '잭스',
    title: '뒷골목의 들개 사냥꾼',
    tier: 'normal',
    act: 1,
    lp: 2800,
    attribute: 'earth',
    color: 0xff8a3d,
    startField: { monsters: ['en_alley_hound'] },
    ai: {
      pattern: 'weighted',
      opening: ['pack', 'ambush'],
      moves: [
        {
          id: 'pack',
          label: '무리 소환',
          steps: [{ do: 'summon', card: 'en_alley_hound' }],
          weight: 3,
          maxRepeat: 1,
        },
        {
          id: 'hyena',
          label: '하이에나 풀기',
          steps: [{ do: 'summon', card: 'en_chain_hyena' }],
          weight: 3,
          minTurn: 2,
        },
        { id: 'brawl', label: '패싸움 개시', steps: [{ do: 'spell', card: 'en_gang_brawl' }], weight: 3, needs: ['enemyMonster'], maxRepeat: 1 },
        { id: 'brick', label: '벽돌 투척', steps: [{ do: 'spell', card: 'en_brick_throw' }, { do: 'summon', card: 'en_alley_hound' }], weight: 2, maxRepeat: 1 },
        {
          id: 'ambush',
          label: '매복 준비',
          steps: [{ do: 'set', card: 'en_alley_trap' }, { do: 'summon', card: 'en_alley_hound' }],
          weight: 2,
          maxRepeat: 1,
          needs: ['freeST'],
        },
      ],
    },
  },
  {
    id: 'lab_mira',
    name: '미라',
    title: '기어하트 연구소 견습 연구원',
    tier: 'normal',
    act: 1,
    lp: 3400,
    attribute: 'machine',
    color: 0x5ad1ff,
    startField: { monsters: ['en_scout_drone'] },
    ai: {
      pattern: 'weighted',
      opening: ['firewall', 'drone'],
      moves: [
        {
          id: 'drone',
          label: '드론 편대 사출',
          steps: [{ do: 'summon', card: 'en_scout_drone' }, { do: 'summon', card: 'en_scout_drone' }],
          weight: 3,
          maxRepeat: 1,
        },
        { id: 'repair', label: '정비 체계 구축', steps: [{ do: 'summon', card: 'en_repair_drone', position: 'def' }], weight: 2, maxRepeat: 1 },
        { id: 'laser', label: '레이저 조준', steps: [{ do: 'spell', card: 'en_overload_laser' }], weight: 3, needs: ['playerMonster'], maxRepeat: 1 },
        {
          id: 'firewall',
          label: '보안 프로토콜',
          steps: [{ do: 'set', card: 'en_firewall' }, { do: 'summon', card: 'en_scout_drone' }],
          weight: 2,
          maxRepeat: 1,
          needs: ['freeST'],
        },
      ],
    },
  },
  {
    id: 'mask_nox',
    name: '녹스',
    title: '가면 결사단 「무면」 집행자',
    tier: 'elite',
    act: 1,
    lp: 3800,
    attribute: 'dark',
    color: 0xb35cff,
    startField: { monsters: ['en_ritual_minion'] },
    ai: {
      pattern: 'weighted',
      opening: ['hex', 'priest'],
      moves: [
        {
          id: 'hex',
          label: '주박 의식',
          steps: [{ do: 'set', card: 'en_hex_seal' }, { do: 'summon', card: 'en_ritual_minion' }],
          weight: 2,
          maxRepeat: 1,
          needs: ['freeST'],
        },
        { id: 'priest', label: '사제 강림', steps: [{ do: 'summon', card: 'en_abyss_priest' }], weight: 3, maxRepeat: 1 },
        { id: 'rite', label: '피의 의식', steps: [{ do: 'spell', card: 'en_dark_rite' }], weight: 2, maxRepeat: 1, minTurn: 2 },
        {
          id: 'mirror',
          label: '거울 세팅',
          steps: [{ do: 'set', card: 'en_cursed_mirror' }, { do: 'summon', card: 'en_ritual_minion' }],
          weight: 2,
          maxRepeat: 1,
          needs: ['freeST'],
        },
      ],
    },
  },
  {
    id: 'gearheart_leonhart',
    name: '레오나르트 기어하트',
    title: '기어하트 그룹 후계자',
    tier: 'boss',
    act: 1,
    lp: 6500,
    attribute: 'machine',
    color: 0xffc94a,
    startField: { field: 'en_gearheart_tower', monsters: ['en_steel_guard'] },
    ai: {
      pattern: 'sequence',
      opening: ['guard'],
      moves: [
        {
          id: 'guard',
          label: '근위대 배치',
          steps: [{ do: 'summon', card: 'en_steel_guard' }, { do: 'set', card: 'en_hostile_takeover' }],
        },
        { id: 'cannon', label: '포트리스 전개', steps: [{ do: 'summon', card: 'en_fortress_cannon' }] },
        { id: 'capital', label: '자본 투입', steps: [{ do: 'spell', card: 'en_capital_power' }] },
        { id: 'titan', label: '타이탄 기동', steps: [{ do: 'summon', card: 'en_gearheart_titan' }], minTurn: 3 },
      ],
    },
    phase2: {
      threshold: 0.5,
      title: '오버드라이브 — 기어하트 프로토콜 Ω',
      onEnter: ['en_steel_guard'],
      ai: {
        pattern: 'sequence',
        opening: ['titan2'],
        moves: [
          { id: 'titan2', label: '타이탄 강제 기동', steps: [{ do: 'summon', card: 'en_gearheart_titan' }] },
          { id: 'barrage', label: '포트리스 일제 사격', steps: [{ do: 'summon', card: 'en_fortress_cannon' }, { do: 'spell', card: 'en_capital_power' }] },
          { id: 'takeover', label: '적대적 인수 합병', steps: [{ do: 'set', card: 'en_hostile_takeover' }, { do: 'summon', card: 'en_steel_guard' }], needs: ['freeST'] },
        ],
      },
    },
  },
  {
    // 라이벌 난입 노드 전용: 같은 기술(각인 카드)을 쓰는 라이벌. 막이 오를수록 LP가 오른다.
    id: 'rival_sion',
    name: '시온',
    title: '백지를 쫓는 또 한 명의 각인사',
    tier: 'elite',
    rival: true,
    act: 1,
    lp: 3600,
    attribute: 'wind',
    color: 0x7dffcf,
    startField: { sets: ['ins_backflow_barrier'] },
    ai: {
      pattern: 'weighted',
      opening: ['blade', 'snare'],
      moves: [
        { id: 'blade', label: '네온 검진', steps: [{ do: 'summon', card: 'ins_neon_swordsman' }, { do: 'summon', card: 'cmn_flame_hound' }], weight: 3, maxRepeat: 1 },
        { id: 'snare', label: '바늘 함정 전개', steps: [{ do: 'set', card: 'ins_needle_snare' }, { do: 'summon', card: 'ins_glyph_knight' }], weight: 2, maxRepeat: 1, needs: ['freeST'] },
        { id: 'storm', label: '정전기 폭풍', steps: [{ do: 'spell', card: 'cmn_static_storm' }], weight: 3, maxRepeat: 1, needs: ['playerMonster'] },
        { id: 'cutter', label: '폭주 절단', steps: [{ do: 'summon', card: 'cmn_rampage_cutter' }], weight: 2, maxRepeat: 2, minTurn: 2 },
        { id: 'counter', label: '거울 반격 대기', steps: [{ do: 'set', card: 'cmn_mirror_counter' }, { do: 'summon', card: 'ins_circuit_guard', position: 'def' }], weight: 2, maxRepeat: 1, needs: ['freeST'] },
      ],
    },
  },
];

const ENEMY_DB = new Map(ENEMIES.map((e) => [e.id, e] as const));

export function getEnemyDef(id: string): EnemyDef {
  const e = ENEMY_DB.get(id);
  if (!e) throw new Error(`알 수 없는 적 id: ${id}`);
  return e;
}

export type EncounterKind = 'normal' | 'elite' | 'boss' | 'rival';

/**
 * 막·종류별 조우 후보. 그 막의 적이 없으면 가장 가까운 이전 막의 적으로 대체한다
 * (뒤쪽 막 전용 적은 콘텐츠 확장 단계에서 추가된다).
 */
export function encounterPool(act: number, kind: EncounterKind): EnemyDef[] {
  const match = (e: EnemyDef) => (kind === 'rival' ? !!e.rival : !e.rival && e.tier === kind);
  for (let a = act; a >= 1; a--) {
    const list = ENEMIES.filter((e) => e.act === a && match(e));
    if (list.length) return list;
  }
  return ENEMIES.filter(match);
}

/** 층에 따른 적 LP 보정 */
export function scaledEnemyLp(def: EnemyDef, floor: number): number {
  if (def.tier !== 'normal') return def.lp;
  return def.lp + Math.max(0, floor - 1) * 100;
}
