/** 아트 디렉션 상수: 네온 사이버 × 고대 문양. 검정/남색 바탕 + 시안/마젠타/금색 포인트 */
import { TextStyle, type TextStyleOptions } from 'pixi.js';

export const W = 1920;
export const H = 1080;

export const COLORS = {
  bg0: 0x03050c,
  bg1: 0x070b1c,
  bg2: 0x0d1430,
  panel: 0x0a1028,
  panelEdge: 0x2a3a78,
  cyan: 0x3ff0ff,
  magenta: 0xff3da5,
  gold: 0xffc94a,
  white: 0xeaf6ff,
  dim: 0x7d8bb8,
  red: 0xff4a5a,
  green: 0x4dffa0,
  spell: 0x22e0b8,
  trap: 0xff3d8b,
  monster: 0xffa94d,
};

export const RARITY_COLORS: Record<string, number> = {
  common: 0x8f9bb8,
  rare: 0xc9d6e8,
  super: 0x7fe9ff,
  ultra: 0xffd36b,
  secret: 0xff7ae0,
};

export const RARITY_NAMES: Record<string, string> = {
  common: '노멀',
  rare: '레어',
  super: '슈퍼',
  ultra: '울트라',
  secret: '시크릿',
};

export const FONT_TITLE = '"Black Han Sans", "Noto Sans KR", sans-serif';
export const FONT_BODY = '"Noto Sans KR", sans-serif';
export const FONT_NUM = 'Orbitron, "Noto Sans KR", sans-serif';

export function style(o: TextStyleOptions): TextStyle {
  return new TextStyle({ fontFamily: FONT_BODY, fill: COLORS.white, ...o });
}

export const TEXT_RES = 2;
