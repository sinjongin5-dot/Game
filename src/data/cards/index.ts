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

export function hasCardDef(id: string): boolean {
  return DB.has(id);
}

export function cardsInPool(...pools: CardPool[]): CardDef[] {
  return ALL_CARDS.filter((c) => pools.includes(c.pool));
}
