/** 카드 보상: 런 시드에서 파생한 키로 결정되므로 같은 시드·같은 노드면 같은 보상이 나온다. */
import { Rng } from '../core/rng';
import type { CardDef, CardPool, Rarity } from '../engine/types';
import { cardsInPool } from './cards';

export type RewardTier = 'normal' | 'elite' | 'boss' | 'shop';

/** 등급별 레어도 가중치 */
const WEIGHTS: Record<RewardTier, Record<Rarity, number>> = {
  normal: { common: 62, rare: 30, super: 7, ultra: 1, secret: 0 },
  elite: { common: 35, rare: 44, super: 17, ultra: 4, secret: 0 },
  boss: { common: 0, rare: 45, super: 40, ultra: 15, secret: 0 },
  shop: { common: 45, rare: 37, super: 14, ultra: 4, secret: 0 },
};

function rewardable(c: CardDef): boolean {
  return !c.keywords?.some((k) => k.id === 'unplayable');
}

/**
 * 카드 후보 count장 (중복 없음).
 * @param key 런 시드 + 노드 등으로 만든 고유 키
 */
export function rollCardRewards(key: string, characterPool: CardPool, tier: RewardTier, count = 3): CardDef[] {
  const rng = new Rng(`${key}|cards`);
  const pool = cardsInPool(characterPool, 'common').filter(rewardable);
  const out: CardDef[] = [];
  const rarities = Object.keys(WEIGHTS[tier]) as Rarity[];
  let guard = 0;
  while (out.length < count && guard++ < 100) {
    const rarity = rng.weighted(rarities, (r) => WEIGHTS[tier][r]);
    let candidates = pool.filter((c) => c.rarity === rarity && !out.includes(c));
    if (candidates.length === 0) candidates = pool.filter((c) => !out.includes(c));
    if (candidates.length === 0) break;
    // 캐릭터 전용 카드를 약간 더 자주
    out.push(rng.weighted(candidates, (c) => (c.pool === characterPool ? 1.4 : 1)));
  }
  return out;
}
