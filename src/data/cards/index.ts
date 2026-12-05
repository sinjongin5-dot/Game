import type { CardDef, CardPool } from '../../engine/types';
import { INSCRIBER_CARDS } from './inscriber';
import { COMMON_CARDS } from './common';
import { ENEMY_CARDS } from './enemy';
import { CURSE_CARDS, TOKEN_CARDS } from './curses';

export const ALL_CARDS: CardDef[] = [...INSCRIBER_CARDS, ...COMMON_CARDS, ...ENEMY_CARDS, ...CURSE_CARDS, ...TOKEN_CARDS];

const DB = new Map<string, CardDef>();
for (const c of ALL_CARDS) {
  if (DB.has(c.id)) throw new Error(`중복 카드 id: ${c.id}`);
  DB.set(c.id, c);
}

export function getCardDef(id: string): CardDef {
  const d = DB.get(id);
  if (!d) throw new Error(`알 수 없는 카드 id: ${id}`);
  return d;
}

/**
 * 런타임 카드 등록 (각인 카드). 기본 카드 id는 덮어쓸 수 없다.
 * ALL_CARDS(보상 풀)에는 들어가지 않는다.
 */
export function registerCardDef(def: CardDef): void {
  const prev = DB.get(def.id);
  if (prev && !prev.inscribed) throw new Error(`기본 카드 id는 덮어쓸 수 없습니다: ${def.id}`);
  DB.set(def.id, def);
}

export function hasCardDef(id: string): boolean {
  return DB.has(id);
}

export function cardsInPool(...pools: CardPool[]): CardDef[] {
  return ALL_CARDS.filter((c) => pools.includes(c.pool));
}
