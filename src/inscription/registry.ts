/** 런타임 각인 카드 등록: 레시피 → 카드 정의를 카드 DB에 넣어 getCardDef()로 찾을 수 있게 한다. */
import type { CardDef } from '../engine/types';
import { registerCardDef } from '../data/cards';
import { compileRecipe, cloneRecipe, recipeId, type Recipe } from './recipe';

const recipes = new Map<string, Recipe>();

export function registerInscribed(r: Recipe): CardDef {
  const def = compileRecipe(r);
  registerCardDef(def);
  recipes.set(def.id, cloneRecipe(r));
  return def;
}

export function recipeOf(id: string): Recipe | null {
  const r = recipes.get(id);
  return r ? cloneRecipe(r) : null;
}

export function isInscribedId(id: string): boolean {
  return id.startsWith('insc_');
}

export { recipeId };
