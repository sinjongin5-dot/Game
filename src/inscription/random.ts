/**
 * 무작위 유효 레시피 생성기. 헤드리스 퍼즈 테스트, 디버그 패널(무작위 각인 카드)에서 쓴다.
 * 항상 검증을 통과하는 레시피를 돌려준다.
 */
import type { Rng } from '../core/rng';
import type { Attribute, CardKind, Tribe } from '../engine/types';
import { ATTRIBUTES, TRIBES } from '../data/attributes';
import {
  CONDITION_MODULES,
  DRAWBACK_MODULES,
  EFFECT_MODULES,
  KEYWORD_MODULES,
  TARGET_BY_ID,
  TRIGGER_MODULES,
} from '../data/inscription/modules';
import {
  STAT_CAP,
  blankRecipe,
  cloneRecipe,
  computePower,
  hostOf,
  slotTrigger,
  validateRecipe,
  validateSlot,
  type Recipe,
  type SlotRecipe,
} from './recipe';

function randomSlot(rng: Rng, r: Recipe, index: number): SlotRecipe | null {
  const host = hostOf(r);
  const triggers = TRIGGER_MODULES.filter((t) => t.hosts.includes(host) && (host === 'trapCont' && index > 0 ? !t.timing || t.id === r.timing : true));
  const hasChoice = r.slots.some((s) => s.target && TARGET_BY_ID.get(s.target)?.choice);
  for (let attempt = 0; attempt < 40; attempt++) {
    const trig = rng.pick(triggers);
    const s: SlotRecipe = { trigger: trig.id, condition: null, effect: rng.pick(EFFECT_MODULES).id, tier: 0, target: null };
    const eff = EFFECT_MODULES.find((e) => e.id === s.effect)!;
    s.tier = rng.int(0, eff.tiers.length - 1);
    if (eff.targets) {
      const opts = Object.keys(eff.targets).filter((t) => !(hasChoice && TARGET_BY_ID.get(t)?.choice));
      if (opts.length === 0) continue;
      s.target = rng.pick(opts);
    }
    if (rng.chance(0.4)) s.condition = rng.pick(CONDITION_MODULES).id;
    const probe = cloneRecipe(r);
    probe.slots = [...r.slots, s];
    s.trigger = slotTrigger(probe, s, index);
    if (validateSlot(probe, s, index).length === 0) return s;
  }
  return null;
}

export function randomRecipe(rng: Rng, kind?: CardKind): Recipe {
  const k: CardKind = kind ?? rng.pick(['monster', 'monster', 'spell', 'trap'] as const);
  const r = blankRecipe(k);
  if (k === 'monster') {
    r.level = rng.int(1, 8);
    const cap = STAT_CAP[r.level];
    r.atk = Math.round((rng.next() * cap) / 100) * 100;
    r.def = cap - r.atk;
    r.attribute = rng.pick(Object.keys(ATTRIBUTES) as Attribute[]);
    r.tribe = rng.pick(Object.keys(TRIBES) as Tribe[]);
  } else if (k === 'spell') {
    r.spellType = rng.chance(0.7) ? 'normal' : 'continuous';
  } else {
    r.trapType = rng.chance(0.7) ? 'normal' : 'continuous';
    r.timing = rng.pick(TRIGGER_MODULES.filter((t) => t.timing)).id;
  }
  const nSlots = k === 'monster' ? rng.int(0, 3) : rng.int(1, 3);
  for (let i = 0; i < nSlots; i++) {
    const s = randomSlot(rng, r, r.slots.length);
    if (s) r.slots.push(s);
  }
  if (k !== 'monster' && r.slots.length === 0) {
    // 마법/함정은 슬롯이 반드시 있어야 한다: 확실히 유효한 기본 슬롯
    r.slots.push(k === 'spell' ? { trigger: 'tr_play', condition: null, effect: 'ef_draw', tier: 0, target: null } : { trigger: r.timing, condition: null, effect: 'ef_damage', tier: 0, target: 'tg_opp' });
  }
  const host = hostOf(r);
  const kwPool = KEYWORD_MODULES.filter((m) => m.hosts.includes(host));
  const nKw = rng.int(0, 2);
  for (let i = 0; i < nKw; i++) {
    const m = rng.pick(kwPool);
    if (!r.keywords.includes(m.id)) r.keywords.push(m.id);
  }
  const tryAddDrawback = () => {
    const groups = new Set(r.drawbacks.map((d) => DRAWBACK_MODULES.find((m) => m.id === d)?.group).filter(Boolean));
    const pool = DRAWBACK_MODULES.filter(
      (m) =>
        m.hosts.includes(host) &&
        !r.drawbacks.includes(m.id) &&
        !(m.group && groups.has(m.group)) &&
        !(r.keywords.includes('kw_retain') && (m.id === 'db_sticky' || m.id === 'db_ethereal')),
    );
    if (pool.length === 0) return false;
    r.drawbacks.push(rng.pick(pool).id);
    return true;
  };
  if (rng.chance(0.35)) tryAddDrawback();
  // 예산을 맞춘다: 대가 추가 → 그래도 넘치면 효과를 덜어낸다
  for (let guard = 0; guard < 20; guard++) {
    const v = validateRecipe(r);
    if (v.ok) return r;
    if (computePower(r).overBudget && r.drawbacks.length < 3 && tryAddDrawback()) continue;
    if (r.slots.length > (k === 'monster' ? 0 : 1)) {
      r.slots.pop();
      continue;
    }
    if (r.keywords.length) {
      r.keywords.pop();
      continue;
    }
    const top = r.slots[0];
    if (top && top.tier > 0) {
      top.tier--;
      continue;
    }
    break;
  }
  if (validateRecipe(r).ok) return r;
  // 최후의 보루: 단순한 카드
  const fallback = blankRecipe(k);
  if (k === 'spell') fallback.slots = [{ trigger: 'tr_play', condition: null, effect: 'ef_draw', tier: 0, target: null }];
  if (k === 'trap') fallback.slots = [{ trigger: fallback.timing, condition: null, effect: 'ef_negateAtk', tier: 0, target: null }];
  return fallback;
}
