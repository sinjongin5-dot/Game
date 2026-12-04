import type { Attribute, Tribe } from '../engine/types';

export interface AttributeInfo {
  id: Attribute;
  name: string;
  color: number;
  glow: number;
  glyph: string;
}

export const ATTRIBUTES: Record<Attribute, AttributeInfo> = {
  fire: { id: 'fire', name: '화염', color: 0xff5a36, glow: 0xffb36b, glyph: '炎' },
  water: { id: 'water', name: '수류', color: 0x2f8cff, glow: 0x7fd4ff, glyph: '水' },
  wind: { id: 'wind', name: '질풍', color: 0x3ee08f, glow: 0xa8ffcf, glyph: '風' },
  earth: { id: 'earth', name: '대지', color: 0xc4883a, glow: 0xf0c27a, glyph: '地' },
  light: { id: 'light', name: '광휘', color: 0xffe36b, glow: 0xfff6c4, glyph: '光' },
  dark: { id: 'dark', name: '암흑', color: 0x9b4dff, glow: 0xd3a6ff, glyph: '闇' },
  machine: { id: 'machine', name: '기계', color: 0x9fb4c8, glow: 0xe2f0ff, glyph: '機' },
};

/**
 * 상성: key 속성이 value 속성들에 대해 우위.
 * 화염 → 질풍 → 대지 → 수류 → 화염 (순환), 광휘 ⇄ 암흑 (상호), 기계 → 광휘, 수류 → 기계
 */
export const ADVANTAGE: Record<Attribute, Attribute[]> = {
  fire: ['wind'],
  wind: ['earth'],
  earth: ['water'],
  water: ['fire', 'machine'],
  light: ['dark'],
  dark: ['light'],
  machine: ['light'],
};

export const ATTRIBUTE_BONUS = 300;

export function hasAdvantage(a: Attribute | undefined, b: Attribute | undefined): boolean {
  if (!a || !b) return false;
  return ADVANTAGE[a].includes(b);
}

export interface TribeInfo {
  id: Tribe;
  name: string;
}

export const TRIBES: Record<Tribe, TribeInfo> = {
  warrior: { id: 'warrior', name: '전사족' },
  machine: { id: 'machine', name: '기계족' },
  spellcaster: { id: 'spellcaster', name: '마법사족' },
  dragon: { id: 'dragon', name: '드래곤족' },
  beast: { id: 'beast', name: '야수족' },
  fiend: { id: 'fiend', name: '악마족' },
  fairy: { id: 'fairy', name: '천사족' },
  undead: { id: 'undead', name: '언데드족' },
  elemental: { id: 'elemental', name: '정령족' },
  construct: { id: 'construct', name: '구조체족' },
};

/** 종족 시너지: 같은 종족 2체 / 3체 */
export const TRIBE_SYNERGY = {
  two: { atk: 200, def: 0 },
  three: { atk: 400, def: 200 },
};
