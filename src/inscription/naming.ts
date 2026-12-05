/**
 * 자동 작명·플레이버 생성. 레시피 구조(효과 문양·종족·속성·대가)에서 결정론적으로 만든다.
 * 같은 레시피 → 같은 이름. 문구 데이터는 data/inscription/words.ts.
 */
import { Rng } from '../core/rng';
import { fnv1a } from '../core/hash';
import { EFFECT_BY_ID, type Motif } from '../data/inscription/modules';
import {
  ATTRIBUTE_WORDS,
  DRAWBACK_FLAVOR,
  DRAWBACK_PREFIXES,
  MOTIF_FLAVOR,
  MOTIF_PREFIXES,
  SPELL_NOUNS,
  TRAP_NOUNS,
  TRIBE_FLAVOR,
  TRIBE_NOUNS,
} from '../data/inscription/words';
import type { Recipe } from './recipe';

const NAME_LIMIT = 14;

function seedOf(r: Recipe): Rng {
  const key = JSON.stringify({
    k: r.kind,
    a: r.kind === 'monster' ? r.attribute : '',
    t: r.kind === 'monster' ? r.tribe : '',
    l: r.kind === 'monster' ? r.level : 0,
    st: r.spellType,
    tt: r.trapType,
    s: r.slots.map((x) => [x.effect, x.tier, x.target]),
    d: r.drawbacks,
    w: r.keywords,
  });
  return new Rng(`name:${fnv1a(key).toString(36)}`);
}

/** 가장 비중 있는 효과의 문양 */
export function dominantMotif(r: Recipe): Motif | null {
  let best: Motif | null = null;
  let bestPow = -1;
  for (const s of r.slots) {
    const e = EFFECT_BY_ID.get(s.effect);
    if (!e) continue;
    const p = e.tiers[Math.max(0, Math.min(e.tiers.length - 1, s.tier))].pow;
    if (p > bestPow) {
      bestPow = p;
      best = e.motif;
    }
  }
  return best;
}

export function autoName(r: Recipe): string {
  const rng = seedOf(r);
  const motif = dominantMotif(r);
  const cursed = r.drawbacks.length >= 2;
  const prefixPool = cursed ? DRAWBACK_PREFIXES : motif ? MOTIF_PREFIXES[motif] : null;
  const prefix = prefixPool ? rng.pick(prefixPool) : '';
  let noun: string;
  let mid = '';
  if (r.kind === 'monster') {
    noun = rng.pick(TRIBE_NOUNS[r.tribe]);
    mid = rng.chance(0.6) ? ATTRIBUTE_WORDS[r.attribute] : '';
  } else if (r.kind === 'spell') {
    noun = rng.pick(SPELL_NOUNS[r.spellType]);
  } else {
    noun = rng.pick(TRAP_NOUNS[r.trapType]);
  }
  const candidates = [
    [prefix, mid, noun],
    [prefix, noun],
    [mid, noun],
    [noun],
  ].map((parts) => parts.filter(Boolean).join(' '));
  return candidates.find((c) => c.length <= NAME_LIMIT && c.length > 0) ?? noun.slice(0, NAME_LIMIT);
}

export function autoFlavor(r: Recipe): string {
  const rng = seedOf(r).fork('flavor');
  if (r.drawbacks.length > 0 && rng.chance(0.65)) return rng.pick(DRAWBACK_FLAVOR);
  const motif = dominantMotif(r);
  if (motif) return rng.pick(MOTIF_FLAVOR[motif]);
  if (r.kind === 'monster') return rng.pick(TRIBE_FLAVOR[r.tribe]);
  return rng.pick(MOTIF_FLAVOR.knowledge);
}
