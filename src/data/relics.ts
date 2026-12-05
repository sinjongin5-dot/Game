/**
 * 유물: 런 동안 유지되는 패시브.
 *  - blocks: 전투 중 보이지 않는 효과 원천으로 동작 (엔진의 RelicSetup)
 *  - mods: 런 규칙 보정 (최대 LP, 에너지·드로우, 골드, 상점, 휴식처 등)
 *  - onPickup: 얻는 순간 한 번 적용
 */
import type { EffectBlock } from '../engine/types';
import type { RelicSetup } from '../engine/battle';

export type RelicRarity = 'common' | 'uncommon' | 'rare' | 'boss' | 'shop';

export interface RelicMods {
  maxLp?: number;
  energy?: number;
  draw?: number;
  /** 골드 획득 배율 가산 (0.25 = +25%) */
  goldMult?: number;
  /** 상점 가격 할인율 (0.2 = 20%) */
  shopDiscount?: number;
  /** 휴식처 회복 비율 가산 (0.15 = 최대 LP의 +15%) */
  restHealBonus?: number;
  /** 휴식처에서 LP 회복 불가 */
  restHealDisabled?: boolean;
  /** 듀얼 승리 후 LP 회복 */
  postBattleHeal?: number;
  /** 카드 보상 선택지 수 가감 */
  cardChoices?: number;
  /** 듀얼 승리 시 각인 파편 추가 */
  shardBonus?: number;
  /** 각인소 파편 비용 감소 (최소 1) */
  workshopDiscount?: number;
}

export interface RelicDef {
  id: string;
  name: string;
  rarity: RelicRarity;
  glyph: string;
  color: number;
  desc: string;
  flavor: string;
  blocks?: EffectBlock[];
  mods?: RelicMods;
  onPickup?: { gold?: number; heal?: number; blanks?: number; shards?: number };
}

const B = (b: EffectBlock): EffectBlock => b;

export const RELICS: RelicDef[] = [
  // ───────── 일반 ─────────
  {
    id: 'ink_bottle',
    name: '휴대용 잉크병',
    rarity: 'common',
    glyph: '墨',
    color: 0x7fe9ff,
    desc: '듀얼 시작 시 카드 1장을 드로우한다.',
    flavor: '뚜껑을 열면 언제나 한 장 분량이 남아 있다.',
    blocks: [B({ trigger: { id: 'onBattleStart' }, effects: [{ id: 'draw', value: 1 }] })],
  },
  {
    id: 'spare_cell',
    name: '예비 전지',
    rarity: 'common',
    glyph: '電',
    color: 0xffd25a,
    desc: '듀얼 시작 시 에너지 +1.',
    flavor: '듀얼 디스크용. 정품은 아니다.',
    blocks: [B({ trigger: { id: 'onBattleStart' }, effects: [{ id: 'gainEnergy', value: 1 }] })],
  },
  {
    id: 'gear_charm',
    name: '톱니 부적',
    rarity: 'common',
    glyph: '齒',
    color: 0xc0c8d8,
    desc: '듀얼 시작 시 「기어 드론」 1체를 특수 소환한다.',
    flavor: '돌리면 작은 기계가 깨어난다.',
    blocks: [B({ trigger: { id: 'onBattleStart' }, effects: [{ id: 'summonToken', card: 'tok_gear_drone', count: 1 }] })],
  },
  {
    id: 'mending_thread',
    name: '수선 실',
    rarity: 'common',
    glyph: '縫',
    color: 0x4dffa0,
    desc: '내 턴 종료 시 LP 100 회복.',
    flavor: '찢어진 것은 무엇이든 꿰맬 수 있다. 자존심만 빼고.',
    blocks: [B({ trigger: { id: 'onTurnEnd' }, effects: [{ id: 'heal', value: 100 }] })],
  },
  {
    id: 'vital_core',
    name: '생명의 핵',
    rarity: 'common',
    glyph: '核',
    color: 0xff6a8a,
    desc: '최대 LP +500. 얻을 때 LP 500 회복.',
    flavor: '심장 박동처럼 일정하게 빛난다.',
    mods: { maxLp: 500 },
    onPickup: { heal: 500 },
  },
  {
    id: 'herbal_pouch',
    name: '약초 주머니',
    rarity: 'common',
    glyph: '藥',
    color: 0x8aff6a,
    desc: '듀얼 승리 후 LP 250 회복.',
    flavor: '뒷골목 노점에서 산 것치고는 잘 듣는다.',
    mods: { postBattleHeal: 250 },
  },
  {
    id: 'golden_quill',
    name: '금빛 깃펜',
    rarity: 'common',
    glyph: '金',
    color: 0xffc94a,
    desc: '골드 획득량 +30%.',
    flavor: '서명 한 번에 값이 오른다.',
    mods: { goldMult: 0.3 },
  },
  // ───────── 고급 ─────────
  {
    id: 'spark_ring',
    name: '불꽃 반지',
    rarity: 'uncommon',
    glyph: '火',
    color: 0xff7a3d,
    desc: '내 턴 시작 시 상대에게 100 피해.',
    flavor: '끼고 있으면 손끝이 늘 따끔하다.',
    blocks: [B({ trigger: { id: 'onTurnStart' }, effects: [{ id: 'damage', value: 100, target: { id: 'opp' } }] })],
  },
  {
    id: 'thorn_badge',
    name: '가시 배지',
    rarity: 'uncommon',
    glyph: '棘',
    color: 0xff5a7a,
    desc: '내가 LP 피해를 받았을 때 상대에게 150 피해. (턴당 1번)',
    flavor: '건드리면 아프다는 걸 알려 주는 표식.',
    blocks: [B({ trigger: { id: 'onDamaged' }, limit: 'oncePerTurn', effects: [{ id: 'damage', value: 150, target: { id: 'opp' } }] })],
  },
  {
    id: 'whetstone',
    name: '각인 숫돌',
    rarity: 'uncommon',
    glyph: '砥',
    color: 0x9fd8ff,
    desc: '아군 몬스터가 소환될 때 그 몬스터의 ATK +100.',
    flavor: '갓 새긴 칼날은 한 번 더 갈아야 한다.',
    blocks: [B({ trigger: { id: 'onAllySummon' }, effects: [{ id: 'modAtk', value: 100, target: { id: 'triggerMonster' }, duration: 'permanent' }] })],
  },
  {
    id: 'hourglass',
    name: '역류 모래시계',
    rarity: 'uncommon',
    glyph: '砂',
    color: 0xe0b0ff,
    desc: '3번째 턴 시작 시 카드 2장을 드로우한다.',
    flavor: '모래가 거꾸로 흐를 때를 기다려라.',
    blocks: [B({ trigger: { id: 'onTurnStart' }, conditions: [{ id: 'turnAtLeast', n: 3 }], limit: 'oncePerDuel', effects: [{ id: 'draw', value: 2 }] })],
  },
  {
    id: 'shard_sieve',
    name: '파편 체',
    rarity: 'uncommon',
    glyph: '篩',
    color: 0x3ff0ff,
    desc: '듀얼 승리 시 각인 파편 +1.',
    flavor: '부서진 카드에서 쓸 만한 조각만 걸러 낸다.',
    mods: { shardBonus: 1 },
  },
  {
    id: 'travel_kettle',
    name: '여행 주전자',
    rarity: 'uncommon',
    glyph: '茶',
    color: 0x9affc8,
    desc: '휴식처에서 회복하는 LP가 최대 LP의 15%만큼 늘어난다.',
    flavor: '어디서든 차 한 잔이면 충분하다.',
    mods: { restHealBonus: 0.15 },
  },
  // ───────── 희귀 ─────────
  {
    id: 'cracked_lens',
    name: '금 간 렌즈',
    rarity: 'rare',
    glyph: '鏡',
    color: 0xb388ff,
    desc: '듀얼 시작 시 상대의 세트 카드 1장을 무작위로 파괴한다.',
    flavor: '금 사이로 뒤집힌 카드가 비쳐 보인다.',
    blocks: [B({ trigger: { id: 'onBattleStart' }, effects: [{ id: 'destroy', target: { id: 'randomEnemySetCard' } }] })],
  },
  {
    id: 'prism_lens',
    name: '프리즘 조각',
    rarity: 'rare',
    glyph: '彩',
    color: 0xff9aff,
    desc: '카드 보상의 선택지가 1장 늘어난다.',
    flavor: '빛을 나누면 길도 나뉜다.',
    mods: { cardChoices: 1 },
  },
  {
    id: 'master_chisel',
    name: '장인의 정',
    rarity: 'rare',
    glyph: '鑿',
    color: 0x3ff0ff,
    desc: '각인소의 개조·대가 제거·융합 비용이 파편 1개 줄어든다. (최소 1)',
    flavor: '선대 각인사가 쓰던 것. 손잡이가 닳아 있다.',
    mods: { workshopDiscount: 1 },
  },
  {
    id: 'sealing_eye',
    name: '봉인의 눈',
    rarity: 'rare',
    glyph: '封',
    color: 0x7d8cff,
    desc: '상대 필드에 몬스터가 있으면, 내 턴 종료 시 ATK가 가장 높은 상대 몬스터를 2턴 동안 봉인한다. (듀얼당 1번)',
    flavor: '한 번 마주치면 움직일 수 없다.',
    blocks: [B({ trigger: { id: 'onTurnEnd' }, conditions: [{ id: 'oppMonstersAtLeast', n: 1 }], limit: 'oncePerDuel', effects: [{ id: 'setStatus', status: 'seal', value: 2, target: { id: 'strongestEnemyMonster' } }] })],
  },
  // ───────── 상점 전용 ─────────
  {
    id: 'member_card',
    name: '단골 회원증',
    rarity: 'shop',
    glyph: '券',
    color: 0xffc94a,
    desc: '카드샵 가격 20% 할인.',
    flavor: '「다음에도 꼭 들러 주세요.」',
    mods: { shopDiscount: 0.2 },
  },
  {
    id: 'blank_case',
    name: '백지 보관함',
    rarity: 'shop',
    glyph: '函',
    color: 0xe8f4ff,
    desc: '얻을 때 백지 카드 2장을 얻는다.',
    flavor: '아직 아무것도 새겨지지 않은 가능성이 들어 있다.',
    onPickup: { blanks: 2 },
  },
  // ───────── 보스 (강력하지만 대가가 따른다) ─────────
  {
    id: 'overclock_heart',
    name: '과부하 심장',
    rarity: 'boss',
    glyph: '心',
    color: 0xff3d5a,
    desc: '매 턴 에너지 +1. 휴식처에서 LP를 회복할 수 없다.',
    flavor: '멈추지 않는 대신 쉬지도 못한다.',
    mods: { energy: 1, restHealDisabled: true },
  },
  {
    id: 'black_codex',
    name: '검은 사본',
    rarity: 'boss',
    glyph: '黑',
    color: 0x8a5aff,
    desc: '매 턴 드로우 +1. 듀얼 시작 시 내 덱에 「잉크 얼룩」 1장을 섞는다.',
    flavor: '읽을수록 페이지가 늘어난다. 얼룩도.',
    mods: { draw: 1 },
    blocks: [B({ trigger: { id: 'onBattleStart' }, effects: [{ id: 'addCurse', card: 'cur_ink_blot', count: 1, target: { id: 'me' } }] })],
  },
  {
    id: 'crown_of_blanks',
    name: '백지의 왕관',
    rarity: 'boss',
    glyph: '冠',
    color: 0xffe08a,
    desc: '매 턴 에너지 +1. 카드 보상의 선택지가 1장 줄어든다.',
    flavor: '왕관은 고르는 자가 아니라 버리는 자가 쓴다.',
    mods: { energy: 1, cardChoices: -1 },
  },
  {
    id: 'twin_engine',
    name: '쌍발 엔진',
    rarity: 'boss',
    glyph: '雙',
    color: 0x3ff0ff,
    desc: '듀얼 시작 시 카드 2장을 드로우하고 에너지 +1. 골드 획득량 -50%.',
    flavor: '연료비는 생각하지 않기로 했다.',
    mods: { goldMult: -0.5 },
    blocks: [B({ trigger: { id: 'onBattleStart' }, effects: [{ id: 'draw', value: 2 }, { id: 'gainEnergy', value: 1 }] })],
  },
];

const BY_ID = new Map(RELICS.map((r) => [r.id, r]));

export function getRelic(id: string): RelicDef {
  const r = BY_ID.get(id);
  if (!r) throw new Error(`알 수 없는 유물: ${id}`);
  return r;
}

export function hasRelic(id: string): boolean {
  return BY_ID.has(id);
}

export const RELIC_RARITY_NAMES: Record<RelicRarity, string> = {
  common: '일반',
  uncommon: '고급',
  rare: '희귀',
  boss: '보스',
  shop: '상점',
};

/** 보유 유물의 런 보정 합계 */
export function relicMods(ids: readonly string[]): Required<Omit<RelicMods, 'restHealDisabled'>> & { restHealDisabled: boolean } {
  const m = { maxLp: 0, energy: 0, draw: 0, goldMult: 0, shopDiscount: 0, restHealBonus: 0, restHealDisabled: false, postBattleHeal: 0, cardChoices: 0, shardBonus: 0, workshopDiscount: 0 };
  for (const id of ids) {
    const r = BY_ID.get(id);
    if (!r?.mods) continue;
    const x = r.mods;
    m.maxLp += x.maxLp ?? 0;
    m.energy += x.energy ?? 0;
    m.draw += x.draw ?? 0;
    m.goldMult += x.goldMult ?? 0;
    m.shopDiscount += x.shopDiscount ?? 0;
    m.restHealBonus += x.restHealBonus ?? 0;
    m.restHealDisabled ||= !!x.restHealDisabled;
    m.postBattleHeal += x.postBattleHeal ?? 0;
    m.cardChoices += x.cardChoices ?? 0;
    m.shardBonus += x.shardBonus ?? 0;
    m.workshopDiscount += x.workshopDiscount ?? 0;
  }
  return m;
}

/** 전투 엔진에 넘길 유물 효과 */
export function relicSetups(ids: readonly string[]): RelicSetup[] {
  const out: RelicSetup[] = [];
  for (const id of ids) {
    const r = BY_ID.get(id);
    if (r?.blocks?.length) out.push({ id: r.id, name: r.name, blocks: r.blocks });
  }
  return out;
}
