/** 전투 보상: 카드 3장 중 1장. 시드 + 층으로 결정되므로 같은 시드면 같은 보상이 나온다. */
import { Rng } from '../core/rng';
import type { CardDef, CardPool, Rarity } from '../engine/types';
import { cardsInPool } from './cards';

/** 적 등급별 레어도 가중치 */
const WEIGHTS: Record<'normal' | 'elite' | 'boss', Record<Rarity, number>> = {
  normal: { common: 62, rare: 30, super: 7, ultra: 1, secret: 0 },
  elite: { common: 35, rare: 44, super: 17, ultra: 4, secret: 0 },
  boss: { common: 0, rare: 45, super: 40, ultra: 15, secret: 0 },
};

function rewardable(c: CardDef): boolean {
  return !c.keywords?.some((k) => k.id === 'unplayable');
}

export function rollCardRewards(seed: string, floor: number, characterPool: CardPool, tier: 'normal' | 'elite' | 'boss', count = 3): CardDef[] {
  const rng = new Rng(`${seed}|reward|${floor}`);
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

/** 듀얼 승리 전리품: 백지 카드(각인 재료)와 각인 파편(개조·융합·대가 제거 비용) */
export interface Loot {
  blanks: number;
  shards: number;
}

export function rollLoot(seed: string, floor: number, tier: 'normal' | 'elite' | 'boss'): Loot {
  const rng = new Rng(`${seed}|loot|${floor}`);
  if (tier === 'boss') return { blanks: 1, shards: 3 };
  if (tier === 'elite') return { blanks: 1, shards: 2 };
  return { blanks: rng.chance(0.3) ? 1 : 0, shards: 1 };
}
