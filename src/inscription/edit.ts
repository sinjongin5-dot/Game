/**
 * 각인 편집 연산: 각인 화면에서 모듈을 끌어다 놓을 때 일어나는 모든 레시피 변경.
 * 순수 함수 — 실패하면 이유(한국어)를 돌려주고 원본은 건드리지 않는다.
 * 모듈을 바꿀 때 함께 무효가 되는 부품(대상·조건·트리거)은 가능한 한 자동으로 맞춰 준다.
 */
import type { Attribute, CardKind, Tribe } from '../engine/types';
import {
  CONDITION_BY_ID,
  DRAWBACK_BY_ID,
  EFFECT_BY_ID,
  KEYWORD_BY_ID,
  TARGET_BY_ID,
  TRIGGER_BY_ID,
  TRIGGER_MODULES,
  type TriggerModule,
} from '../data/inscription/modules';
import { MAX_DRAWBACKS, MAX_KEYWORDS, MAX_SLOTS, STAT_CAP, cloneRecipe, hostOf, slotTrigger, translateSlot, validateSlot, type Recipe, type SlotRecipe } from './recipe';

export type SlotPart = 'trigger' | 'condition' | 'effect' | 'target';
export type EditResult = { ok: true; recipe: Recipe; dropped?: string[] } | { ok: false; error: string };

const fail = (error: string): EditResult => ({ ok: false, error });

/** 슬롯 index에서 고를 수 있는 트리거. 고정된 슬롯(일반 마법·함정의 첫 슬롯)은 하나뿐이다. */
export function triggerOptions(r: Recipe, index: number): TriggerModule[] {
  const host = hostOf(r);
  if (host === 'spell') return [TRIGGER_BY_ID.get('tr_play')!];
  if (host === 'trap' || (host === 'trapCont' && index === 0)) {
    const t = TRIGGER_BY_ID.get(r.timing);
    return t ? [t] : [];
  }
  const list = TRIGGER_MODULES.filter((t) => t.hosts.includes(host) && (host === 'trapCont' ? !t.timing || t.id === r.timing : true));
  // 지속 함정은 발동 타이밍을 맨 앞에
  if (host === 'trapCont') list.sort((a, b) => (a.id === r.timing ? -1 : b.id === r.timing ? 1 : 0));
  return list;
}

export function isTriggerLocked(r: Recipe, index: number): boolean {
  const host = hostOf(r);
  return host === 'spell' || host === 'trap' || (host === 'trapCont' && index === 0);
}

/** 레시피 전체 기준으로 슬롯 i가 유효한가 (직접 고르는 대상은 카드당 하나) */
function slotOk(r: Recipe, i: number): string[] {
  const errs = validateSlot(r, r.slots[i], i);
  const choices = r.slots.filter((s) => s.target && TARGET_BY_ID.get(s.target)?.choice).length;
  if (choices > 1) errs.push('직접 고르는 대상은 카드당 하나만 새길 수 있습니다.');
  return errs;
}

function withSlot(r: Recipe, i: number, s: SlotRecipe): Recipe {
  const c = cloneRecipe(r);
  c.slots[i] = { ...s, trigger: slotTrigger(c, s, i) };
  return c;
}

/**
 * 슬롯 i에 후보 조합을 차례로 시험해 처음으로 유효한 것을 고른다.
 * 우선순위: 지금 값 유지 → 다른 값. 모두 안 되면 첫 시도의 오류를 돌려준다.
 */
function solveSlot(r: Recipe, i: number, s: SlotRecipe, opt: { triggers: string[]; conditions: (string | null)[]; targets: (string | null)[] }): EditResult {
  let firstErr: string | null = null;
  for (const trigger of opt.triggers) {
    for (const condition of opt.conditions) {
      for (const target of opt.targets) {
        const probe = withSlot(r, i, { ...s, trigger, condition, target });
        const errs = slotOk(probe, i);
        if (errs.length === 0) return { ok: true, recipe: probe };
        firstErr ??= errs[0];
      }
    }
  }
  return fail(firstErr ?? '새길 수 없는 조합입니다.');
}

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];

function targetCandidates(effectId: string, current: string | null): (string | null)[] {
  const eff = EFFECT_BY_ID.get(effectId);
  if (!eff?.targets) return [null];
  const keys = Object.keys(eff.targets);
  return uniq([...(current && keys.includes(current) ? [current] : []), ...keys]);
}

// ───────────────────────────── 효과 슬롯 ─────────────────────────────

/** 효과 모듈을 슬롯 i에 새긴다. i가 슬롯 수와 같으면 새 슬롯을 만든다. */
export function placeEffect(r: Recipe, i: number, effectId: string): EditResult {
  const eff = EFFECT_BY_ID.get(effectId);
  if (!eff) return fail('알 수 없는 효과입니다.');
  const isNew = i >= r.slots.length;
  if (isNew && r.slots.length >= MAX_SLOTS) return fail(`효과 슬롯은 최대 ${MAX_SLOTS}개입니다.`);
  const index = isNew ? r.slots.length : i;
  const host = hostOf(r);
  if (eff.hosts && !eff.hosts.includes(host)) return fail(`「${eff.name}」은(는) 이 카드 종류에 새길 수 없습니다.`);
  const old = isNew ? null : r.slots[index];
  const base: SlotRecipe = {
    trigger: old?.trigger ?? '',
    condition: old?.condition ?? null,
    effect: effectId,
    tier: Math.min(old?.tier ?? 0, eff.tiers.length - 1),
    target: old?.target ?? null,
  };
  let triggers = triggerOptions(r, index).map((t) => t.id);
  if (eff.triggers) triggers = triggers.filter((t) => eff.triggers!.includes(t));
  if (old) triggers = uniq([slotTrigger(r, old, index), ...triggers]);
  if (triggers.length === 0) return fail(`「${eff.name}」을(를) 새길 수 있는 타이밍이 이 카드에는 없습니다.`);
  const holder = cloneRecipe(r);
  if (isNew) holder.slots.push(base);
  return solveSlot(holder, index, base, {
    triggers,
    conditions: uniq([base.condition, null]),
    targets: targetCandidates(effectId, base.target),
  });
}

/** 슬롯의 트리거·조건·대상을 바꾼다 (조건·대상은 null로 비울 수 있다) */
export function setSlotPart(r: Recipe, i: number, part: Exclude<SlotPart, 'effect'>, moduleId: string | null): EditResult {
  const s = r.slots[i];
  if (!s) return fail('슬롯이 없습니다.');
  if (part === 'trigger') {
    if (!moduleId || !TRIGGER_BY_ID.has(moduleId)) return fail('알 수 없는 트리거입니다.');
    if (isTriggerLocked(r, i)) return fail('이 슬롯의 타이밍은 카드 종류에 따라 고정되어 있습니다.');
    if (!triggerOptions(r, i).some((t) => t.id === moduleId)) return fail(`「${TRIGGER_BY_ID.get(moduleId)!.name}」은(는) 이 카드에 쓸 수 없습니다.`);
    return solveSlot(r, i, s, { triggers: [moduleId], conditions: uniq([s.condition, null]), targets: targetCandidates(s.effect, s.target) });
  }
  if (part === 'condition') {
    if (moduleId && !CONDITION_BY_ID.has(moduleId)) return fail('알 수 없는 조건입니다.');
    return solveSlot(r, i, s, { triggers: [slotTrigger(r, s, i)], conditions: [moduleId], targets: [s.target] });
  }
  if (moduleId && !TARGET_BY_ID.has(moduleId)) return fail('알 수 없는 대상입니다.');
  if (!moduleId && EFFECT_BY_ID.get(s.effect)?.targets) return fail('이 효과에는 대상이 꼭 필요합니다.');
  return solveSlot(r, i, s, { triggers: [slotTrigger(r, s, i)], conditions: [s.condition], targets: [moduleId] });
}

export function setTier(r: Recipe, i: number, tier: number): EditResult {
  const s = r.slots[i];
  const eff = s && EFFECT_BY_ID.get(s.effect);
  if (!s || !eff) return fail('슬롯이 없습니다.');
  if (tier < 0 || tier >= eff.tiers.length) return fail('더 이상 바꿀 수 없습니다.');
  const c = cloneRecipe(r);
  c.slots[i].tier = tier;
  return { ok: true, recipe: c };
}

export function removeSlot(r: Recipe, i: number): Recipe {
  const c = cloneRecipe(r);
  c.slots.splice(i, 1);
  return reframe(c, () => undefined).recipe;
}

// ───────────────────────────── 틀 ─────────────────────────────

/**
 * 카드 형태를 바꾼다: 기존 슬롯을 새 형태로 옮기고(융합과 같은 규칙), 옮길 수 없는 부품은 떼어낸다.
 * dropped: 떨어져 나간 모듈 이름
 */
export function reframe(r: Recipe, mutate: (c: Recipe) => void): { recipe: Recipe; dropped: string[] } {
  const next = cloneRecipe(r);
  mutate(next);
  next.slots = [];
  const dropped: string[] = [];
  r.slots.forEach((s, i) => {
    const t = translateSlot(r, s, i, next, next.slots.length);
    if (t) next.slots.push(t);
    else dropped.push(EFFECT_BY_ID.get(s.effect)?.name ?? s.effect);
  });
  const host = hostOf(next);
  next.keywords = next.keywords.filter((k) => {
    const ok = KEYWORD_BY_ID.get(k)?.hosts.includes(host);
    if (!ok) dropped.push(KEYWORD_BY_ID.get(k)?.name ?? k);
    return ok;
  });
  next.drawbacks = next.drawbacks.filter((d) => {
    const ok = DRAWBACK_BY_ID.get(d)?.hosts.includes(host);
    if (!ok) dropped.push(DRAWBACK_BY_ID.get(d)?.name ?? d);
    return ok;
  });
  return { recipe: next, dropped };
}

export function setKind(r: Recipe, kind: CardKind): EditResult {
  if (r.kind === kind) return { ok: true, recipe: cloneRecipe(r) };
  const { recipe, dropped } = reframe(r, (c) => {
    c.kind = kind;
  });
  return { ok: true, recipe, dropped };
}

export function setSpellType(r: Recipe, t: 'normal' | 'continuous'): EditResult {
  if (r.kind !== 'spell') return fail('마법 카드가 아닙니다.');
  const { recipe, dropped } = reframe(r, (c) => {
    c.spellType = t;
  });
  return { ok: true, recipe, dropped };
}

export function setTrapType(r: Recipe, t: 'normal' | 'continuous'): EditResult {
  if (r.kind !== 'trap') return fail('함정 카드가 아닙니다.');
  const { recipe, dropped } = reframe(r, (c) => {
    c.trapType = t;
  });
  return { ok: true, recipe, dropped };
}

export function setTiming(r: Recipe, timing: string): EditResult {
  if (r.kind !== 'trap') return fail('함정 카드가 아닙니다.');
  if (!TRIGGER_BY_ID.get(timing)?.timing) return fail('발동 타이밍이 될 수 없는 트리거입니다.');
  const { recipe, dropped } = reframe(r, (c) => {
    c.timing = timing;
  });
  return { ok: true, recipe, dropped };
}

export function setAttribute(r: Recipe, a: Attribute): Recipe {
  const c = cloneRecipe(r);
  c.attribute = a;
  return c;
}

export function setTribe(r: Recipe, t: Tribe): Recipe {
  // 종족 조건(같은 종족 등)은 틀의 종족을 따르므로 슬롯은 그대로 둔다
  const c = cloneRecipe(r);
  c.tribe = t;
  return c;
}

/** 레벨 변경: 스탯 합이 새 상한을 넘으면 DEF부터 깎는다 */
export function setLevel(r: Recipe, level: number): Recipe {
  const c = cloneRecipe(r);
  c.level = Math.max(1, Math.min(8, Math.round(level)));
  const cap = STAT_CAP[c.level];
  if (c.atk + c.def > cap) {
    c.def = Math.max(0, cap - c.atk);
    c.atk = Math.min(c.atk, cap - c.def);
  }
  return c;
}

/** ATK 또는 DEF를 delta만큼. 상한·0 미만은 잘라낸다 */
export function adjustStat(r: Recipe, which: 'atk' | 'def', delta: number): Recipe {
  const c = cloneRecipe(r);
  const cap = STAT_CAP[c.level];
  const other = which === 'atk' ? c.def : c.atk;
  const v = Math.max(0, Math.min(cap - other, c[which] + delta));
  c[which] = Math.round(v / 100) * 100;
  return c;
}

// ───────────────────────────── 키워드 · 대가 ─────────────────────────────

export function addKeyword(r: Recipe, id: string): EditResult {
  const m = KEYWORD_BY_ID.get(id);
  if (!m) return fail('알 수 없는 키워드입니다.');
  if (r.keywords.includes(id)) return fail(`「${m.name}」은(는) 이미 새겨져 있습니다.`);
  if (r.keywords.length >= MAX_KEYWORDS) return fail(`키워드는 최대 ${MAX_KEYWORDS}개입니다.`);
  if (!m.hosts.includes(hostOf(r))) return fail(`「${m.name}」은(는) 이 카드 종류에 새길 수 없습니다.`);
  if (id === 'kw_retain' && (r.drawbacks.includes('db_sticky') || r.drawbacks.includes('db_ethereal'))) return fail('「보존」은 「고착」·「휘발」과 함께 쓸 수 없습니다.');
  const c = cloneRecipe(r);
  c.keywords.push(id);
  return { ok: true, recipe: c };
}

export function removeKeyword(r: Recipe, id: string): Recipe {
  const c = cloneRecipe(r);
  c.keywords = c.keywords.filter((k) => k !== id);
  return c;
}

export function addDrawback(r: Recipe, id: string): EditResult {
  const m = DRAWBACK_BY_ID.get(id);
  if (!m) return fail('알 수 없는 대가입니다.');
  if (r.drawbacks.includes(id)) return fail(`「${m.name}」은(는) 이미 붙어 있습니다.`);
  if (r.removed.includes(id)) return fail(`「${m.name}」은(는) 각인소에서 떼어낸 대가라 다시 붙일 수 없습니다.`);
  if (r.drawbacks.length >= MAX_DRAWBACKS) return fail(`대가는 최대 ${MAX_DRAWBACKS}개입니다.`);
  if (!m.hosts.includes(hostOf(r))) return fail(`「${m.name}」은(는) 이 카드 종류에 붙일 수 없습니다.`);
  if (m.group) {
    const clash = r.drawbacks.map((d) => DRAWBACK_BY_ID.get(d)).find((o) => o?.group === m.group);
    if (clash) return fail(`「${clash.name}」과(와) 같은 계열이라 함께 붙일 수 없습니다.`);
  }
  if (r.keywords.includes('kw_retain') && (id === 'db_sticky' || id === 'db_ethereal')) return fail('「보존」은 「고착」·「휘발」과 함께 쓸 수 없습니다.');
  const c = cloneRecipe(r);
  c.drawbacks.push(id);
  return { ok: true, recipe: c };
}

export function detachDrawback(r: Recipe, id: string): Recipe {
  const c = cloneRecipe(r);
  c.drawbacks = c.drawbacks.filter((d) => d !== id);
  return c;
}
