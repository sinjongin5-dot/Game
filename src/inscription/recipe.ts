/**
 * 각인 레시피: 플레이어가 고른 모듈 조합. 이 데이터 하나로 카드(CardDef)가 결정론적으로 컴파일된다.
 * 파워 예산 → 에너지 코스트·레어도 자동 결정. 예산 초과분은 대가 모듈로만 상쇄할 수 있다.
 * 순수 TS (렌더링 의존 없음) — 시뮬레이터와 공유 코드 검증에서 그대로 쓴다.
 */
import type { Attribute, CardDef, CardKind, EffectBlock, EffectSpec, KeywordInst, Rarity, TriggerId, Tribe } from '../engine/types';
import { blockText } from '../engine/describe';
import { ATTRIBUTES, TRIBES } from '../data/attributes';
import {
  CONDITION_BY_ID,
  DRAWBACK_BY_ID,
  EFFECT_BY_ID,
  KEYWORD_BY_ID,
  TARGET_BY_ID,
  TRIGGER_BY_ID,
  type Host,
} from '../data/inscription/modules';
import { autoFlavor, autoName } from './naming';
import { fnv1a } from '../core/hash';

export interface SlotRecipe {
  trigger: string;
  condition: string | null;
  effect: string;
  tier: number;
  target: string | null;
}

export interface Recipe {
  v: 1;
  kind: CardKind;
  level: number;
  attribute: Attribute;
  tribe: Tribe;
  atk: number;
  def: number;
  spellType: 'normal' | 'continuous';
  trapType: 'normal' | 'continuous';
  /** 함정 발동 타이밍 (트리거 모듈 id) */
  timing: string;
  slots: SlotRecipe[];
  keywords: string[];
  drawbacks: string[];
  /** 각인소에서 비싼 값을 치르고 떼어낸 대가 (그만큼 예산 초과가 허용된다) */
  removed: string[];
  /** 비우면 자동 작명 */
  name: string;
  /** 비우면 자동 생성 */
  flavor: string;
}

export const MAX_SLOTS = 3;
export const MAX_KEYWORDS = 3;
export const MAX_DRAWBACKS = 3;
export const NAME_MAX = 14;
export const FLAVOR_MAX = 70;
/** 레벨별 ATK+DEF 상한 */
export const STAT_CAP = [0, 1000, 1500, 2000, 2500, 3200, 3700, 4400, 5000];
/** 코스트 경계: 순 파워가 이 값 이하이면 해당 코스트 (index = cost) */
export const COST_STEPS = [4.5, 13.5, 22.5, 31.5, 40.5];
export const BUDGET_CAP = COST_STEPS[3];
export const MAX_COST = 5;
const RARITY_STEPS: [number, Rarity][] = [
  [12, 'common'],
  [20, 'rare'],
  [30, 'super'],
  [40, 'ultra'],
];

export function blankRecipe(kind: CardKind = 'monster'): Recipe {
  return {
    v: 1,
    kind,
    level: 4,
    attribute: 'light',
    tribe: 'warrior',
    atk: 1500,
    def: 1000,
    spellType: 'normal',
    trapType: 'normal',
    timing: 'tr_oppAttack',
    slots: [],
    keywords: [],
    drawbacks: [],
    removed: [],
    name: '',
    flavor: '',
  };
}

export function cloneRecipe(r: Recipe): Recipe {
  return { ...r, slots: r.slots.map((s) => ({ ...s })), keywords: [...r.keywords], drawbacks: [...r.drawbacks], removed: [...r.removed] };
}

export function hostOf(r: Pick<Recipe, 'kind' | 'spellType' | 'trapType'>): Host {
  if (r.kind === 'monster') return 'monster';
  if (r.kind === 'spell') return r.spellType === 'continuous' ? 'spellCont' : 'spell';
  return r.trapType === 'continuous' ? 'trapCont' : 'trap';
}

/** 카드를 "사용"하는 순간의 트리거 모듈 (대가 블록·융합 변환에 쓰인다) */
export function useTriggerOf(r: Recipe): string {
  const h = hostOf(r);
  if (h === 'monster') return 'tr_summon';
  if (h === 'spell' || h === 'spellCont') return 'tr_play';
  return r.timing;
}

/** 슬롯이 실제로 쓰는 트리거 (일반 함정은 발동 타이밍으로 고정) */
export function slotTrigger(r: Recipe, slot: SlotRecipe, index: number): string {
  const h = hostOf(r);
  if (h === 'spell') return 'tr_play';
  if (h === 'trap') return r.timing;
  if (h === 'trapCont' && index === 0) return r.timing;
  return slot.trigger;
}

// ───────────────────────────── 파워 계산 ─────────────────────────────

export interface PowerLine {
  label: string;
  pow: number;
}

export interface PowerReport {
  gross: number;
  relief: number;
  removedRelief: number;
  net: number;
  cost: number;
  rarity: Rarity;
  /** 예산 상한 (제거한 대가만큼 늘어난다) */
  cap: number;
  overBudget: boolean;
  lines: PowerLine[];
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export function frameLines(r: Recipe): PowerLine[] {
  const out: PowerLine[] = [];
  if (r.kind === 'monster') {
    out.push({ label: `ATK ${r.atk} / DEF ${r.def}`, pow: round1(r.atk / 200 + r.def / 300) });
    if (r.level >= 7) out.push({ label: `제물 2체 (레벨 ${r.level})`, pow: -7 });
    else if (r.level >= 5) out.push({ label: `제물 1체 (레벨 ${r.level})`, pow: -3 });
  } else if ((r.kind === 'spell' && r.spellType === 'continuous') || (r.kind === 'trap' && r.trapType === 'continuous')) {
    out.push({ label: '지속 (필드에 남는다)', pow: 1 });
  }
  return out;
}

export function slotPower(r: Recipe, slot: SlotRecipe, index: number): number {
  const eff = EFFECT_BY_ID.get(slot.effect);
  const trig = TRIGGER_BY_ID.get(slotTrigger(r, slot, index));
  if (!eff || !trig) return 0;
  const tier = eff.tiers[Math.max(0, Math.min(eff.tiers.length - 1, slot.tier))];
  const tm = slot.target && eff.targets ? (eff.targets[slot.target] ?? 1) : 1;
  const cm = slot.condition ? (CONDITION_BY_ID.get(slot.condition)?.mult ?? 1) : 1;
  return round1(tier.pow * tm * trig.mult * cm);
}

export function computePower(r: Recipe): PowerReport {
  const lines: PowerLine[] = [...frameLines(r)];
  r.slots.forEach((s, i) => {
    const eff = EFFECT_BY_ID.get(s.effect);
    if (!eff) return;
    lines.push({ label: `슬롯 ${i + 1} · ${eff.name}`, pow: slotPower(r, s, i) });
  });
  for (const k of r.keywords) {
    const m = KEYWORD_BY_ID.get(k);
    if (m) lines.push({ label: `키워드 · ${m.name}`, pow: m.pow });
  }
  const gross = round1(Math.max(0, lines.reduce((a, l) => a + l.pow, 0)));
  let relief = 0;
  for (const d of r.drawbacks) {
    const m = DRAWBACK_BY_ID.get(d);
    if (!m) continue;
    relief += m.relief;
    lines.push({ label: `대가 · ${m.name}`, pow: -m.relief });
  }
  let removedRelief = 0;
  for (const d of r.removed) removedRelief += DRAWBACK_BY_ID.get(d)?.relief ?? 0;
  relief = round1(relief);
  const net = round1(Math.max(0, gross - relief));
  let cost = MAX_COST;
  for (let i = 0; i < COST_STEPS.length; i++) {
    if (net <= COST_STEPS[i]) {
      cost = i;
      break;
    }
  }
  let rarity: Rarity = 'secret';
  for (const [lim, rar] of RARITY_STEPS) {
    if (gross < lim) {
      rarity = rar;
      break;
    }
  }
  const cap = round1(BUDGET_CAP + removedRelief);
  return { gross, relief, removedRelief: round1(removedRelief), net, cost, rarity, cap, overBudget: net > cap + 1e-9, lines };
}

// ───────────────────────────── 검증 ─────────────────────────────

export interface Validation {
  ok: boolean;
  errors: string[];
  /** 슬롯별 오류 (UI 표시용) */
  slotErrors: string[][];
  power: PowerReport;
}

/** 슬롯 하나의 규칙 위반 목록 (빈 배열 = 유효) */
export function validateSlot(r: Recipe, s: SlotRecipe, i: number): string[] {
  const errs: string[] = [];
  const host = hostOf(r);
  const trigId = slotTrigger(r, s, i);
  const trig = TRIGGER_BY_ID.get(trigId);
  const eff = EFFECT_BY_ID.get(s.effect);
  if (!trig) return ['트리거가 없습니다.'];
  if (!eff) return ['효과가 없습니다.'];
  if (!trig.hosts.includes(host)) errs.push(`「${trig.name}」은(는) 이 카드 종류에 쓸 수 없습니다.`);
  if ((host === 'trap' || host === 'trapCont') && i === 0 && !trig.timing) errs.push('함정의 첫 슬롯은 발동 타이밍을 따라야 합니다.');
  if (s.tier < 0 || s.tier >= eff.tiers.length) errs.push('효과 단계가 잘못되었습니다.');
  if (eff.hosts && !eff.hosts.includes(host)) errs.push(`「${eff.name}」은(는) 이 카드 종류에 쓸 수 없습니다.`);
  if (eff.triggers && !eff.triggers.includes(trigId)) errs.push(`「${eff.name}」은(는) ${eff.triggers.map((t) => TRIGGER_BY_ID.get(t)?.name).join('/')} 타이밍 전용입니다.`);
  if ((eff.effect === 'negate' || eff.effect === 'negateAttack') && i !== 0) errs.push(`「${eff.name}」은(는) 첫 슬롯에만 새길 수 있습니다.`);
  if (trig.trigger === 'continuous' && !eff.aura) errs.push('「상시」에는 ATK/DEF 강화 계열 효과만 새길 수 있습니다.');
  if (eff.targets) {
    if (!s.target) errs.push('대상을 정하세요.');
    else {
      const tg = TARGET_BY_ID.get(s.target);
      if (!tg || !(s.target in eff.targets)) errs.push('이 효과에 쓸 수 없는 대상입니다.');
      else {
        if (tg.hosts && !tg.hosts.includes(host)) errs.push(`「${tg.name}」은(는) 몬스터 전용 대상입니다.`);
        if (tg.choice && trigId !== 'tr_play') errs.push(`「${tg.name}」은(는) 마법의 「발동 시」 효과에만 쓸 수 있습니다.`);
        if (tg.subject && trig.subject !== tg.subject) errs.push(`「${tg.name}」을(를) 가리키는 트리거가 아닙니다.`);
        if (trig.trigger === 'continuous' && (tg.random || tg.choice || tg.subject)) errs.push('「상시」 효과의 대상으로 쓸 수 없습니다.');
      }
    }
  } else if (s.target) errs.push('이 효과는 대상을 정하지 않습니다.');
  if (s.condition) {
    const c = CONDITION_BY_ID.get(s.condition);
    if (!c) errs.push('조건이 잘못되었습니다.');
    else {
      if (c.hosts && !c.hosts.includes(host)) errs.push(`「${c.name}」은(는) 몬스터 전용 조건입니다.`);
      if (c.needsSubject && !trig.subject) errs.push(`「${c.name}」은(는) 「그 몬스터」가 있는 트리거에만 쓸 수 있습니다.`);
      if (trig.trigger === 'continuous' && !c.auraOk) errs.push(`「${c.name}」은(는) 「상시」와 함께 쓸 수 없습니다.`);
    }
  }
  return errs;
}

const CTRL = /[\u0000-\u001f\u007f]/g;

export function sanitizeText(s: string, max: number): string {
  return s.replace(CTRL, '').trim().slice(0, max);
}

export function validateRecipe(r: Recipe): Validation {
  const errors: string[] = [];
  const power = computePower(r);
  const host = hostOf(r);
  if (r.kind === 'monster') {
    if (!Number.isInteger(r.level) || r.level < 1 || r.level > 8) errors.push('레벨은 1~8이어야 합니다.');
    else {
      if (r.atk < 0 || r.def < 0 || r.atk % 100 !== 0 || r.def % 100 !== 0) errors.push('ATK/DEF는 100 단위여야 합니다.');
      if (r.atk + r.def > STAT_CAP[r.level]) errors.push(`레벨 ${r.level}의 ATK+DEF 상한은 ${STAT_CAP[r.level]}입니다.`);
    }
    if (!ATTRIBUTES[r.attribute]) errors.push('속성이 잘못되었습니다.');
    if (!TRIBES[r.tribe]) errors.push('종족이 잘못되었습니다.');
  } else if (r.kind === 'spell' || r.kind === 'trap') {
    if (r.slots.length === 0) errors.push('효과 슬롯을 하나 이상 새기세요.');
    if (r.kind === 'trap') {
      const t = TRIGGER_BY_ID.get(r.timing);
      if (!t || !t.timing) errors.push('함정의 발동 타이밍을 정하세요.');
    }
  } else errors.push('카드 종류가 잘못되었습니다.');
  if (r.slots.length > MAX_SLOTS) errors.push(`효과 슬롯은 최대 ${MAX_SLOTS}개입니다. 하나를 빼세요.`);
  const slotErrors = r.slots.map((s, i) => validateSlot(r, s, i));
  slotErrors.forEach((e, i) => {
    if (e.length) errors.push(`슬롯 ${i + 1}: ${e[0]}`);
  });
  const choices = r.slots.filter((s) => s.target && TARGET_BY_ID.get(s.target)?.choice).length;
  if (choices > 1) errors.push('직접 고르는 대상은 카드당 하나만 새길 수 있습니다.');
  // 키워드
  if (r.keywords.length > MAX_KEYWORDS) errors.push(`키워드는 최대 ${MAX_KEYWORDS}개입니다.`);
  if (new Set(r.keywords).size !== r.keywords.length) errors.push('같은 키워드를 두 번 새길 수 없습니다.');
  for (const k of r.keywords) {
    const m = KEYWORD_BY_ID.get(k);
    if (!m) errors.push('알 수 없는 키워드입니다.');
    else if (!m.hosts.includes(host)) errors.push(`「${m.name}」은(는) 이 카드 종류에 새길 수 없습니다.`);
  }
  // 대가
  if (r.drawbacks.length > MAX_DRAWBACKS) errors.push(`대가는 최대 ${MAX_DRAWBACKS}개입니다.`);
  if (new Set(r.drawbacks).size !== r.drawbacks.length) errors.push('같은 대가를 두 번 붙일 수 없습니다.');
  const groups = new Set<string>();
  for (const d of r.drawbacks) {
    const m = DRAWBACK_BY_ID.get(d);
    if (!m) {
      errors.push('알 수 없는 대가입니다.');
      continue;
    }
    if (!m.hosts.includes(host)) errors.push(`「${m.name}」은(는) 이 카드 종류에 붙일 수 없습니다.`);
    if (m.group) {
      if (groups.has(m.group)) errors.push(`「${m.name}」과(와) 같은 계열의 대가가 이미 있습니다.`);
      groups.add(m.group);
    }
  }
  if (r.keywords.includes('kw_retain') && (r.drawbacks.includes('db_sticky') || r.drawbacks.includes('db_ethereal'))) {
    errors.push('「보존」은 「고착」·「휘발」과 함께 쓸 수 없습니다.');
  }
  if (r.removed.length > MAX_DRAWBACKS || r.removed.some((d) => !DRAWBACK_BY_ID.has(d) || r.drawbacks.includes(d))) {
    errors.push('제거 기록이 잘못되었습니다.');
  }
  if (r.name.length > NAME_MAX) errors.push(`이름은 ${NAME_MAX}자 이하여야 합니다.`);
  if (r.flavor.length > FLAVOR_MAX) errors.push(`플레이버 텍스트는 ${FLAVOR_MAX}자 이하여야 합니다.`);
  if (power.overBudget) {
    errors.push(`파워 예산 초과 (${power.net} / ${power.cap}). 대가 모듈을 붙이거나 효과를 줄이세요.`);
  }
  return { ok: errors.length === 0, errors, slotErrors, power };
}

// ───────────────────────────── 컴파일 ─────────────────────────────

/** 카드 종류와 무관한 필드를 정규화한 레시피 (id·공유 코드의 기준) */
export function canonicalRecipe(r: Recipe): Recipe {
  const c = cloneRecipe(r);
  if (c.kind !== 'monster') {
    const b = blankRecipe();
    c.level = b.level;
    c.attribute = b.attribute;
    c.tribe = b.tribe;
    c.atk = b.atk;
    c.def = b.def;
  }
  if (c.kind !== 'spell') c.spellType = 'normal';
  if (c.kind !== 'trap') {
    c.trapType = 'normal';
    c.timing = 'tr_oppAttack';
  }
  c.slots = c.slots.map((s, i) => ({ ...s, trigger: slotTrigger(c, s, i) }));
  return c;
}

export function recipeId(r: Recipe): string {
  return `insc_${fnv1a(JSON.stringify(canonicalRecipe(r))).toString(36)}`;
}

/** 이름·플레이버를 뺀 구조 해시 (자동 작명 시드) */
export function structureSeed(r: Recipe): string {
  const c = canonicalRecipe(r);
  c.name = '';
  c.flavor = '';
  return fnv1a(JSON.stringify(c)).toString(36);
}

export function displayName(r: Recipe): string {
  return sanitizeText(r.name, NAME_MAX) || autoName(r);
}

export function displayFlavor(r: Recipe): string {
  return sanitizeText(r.flavor, FLAVOR_MAX) || autoFlavor(r);
}

function effectSpecFor(slot: SlotRecipe): EffectSpec {
  const eff = EFFECT_BY_ID.get(slot.effect)!;
  const tier = eff.tiers[Math.max(0, Math.min(eff.tiers.length - 1, slot.tier))];
  const spec: EffectSpec = { id: eff.effect, ...(eff.extra ?? {}) };
  if (tier.value !== undefined) spec.value = tier.value;
  if (tier.count !== undefined) spec.count = tier.count;
  if (slot.target) {
    const tg = TARGET_BY_ID.get(slot.target);
    if (tg) spec.target = { ...tg.spec };
  }
  return spec;
}

/** 레시피 → 카드 정의. 검증을 통과하지 않은 레시피도 최대한 컴파일한다(미리보기용). */
export function compileRecipe(r: Recipe): CardDef {
  const power = computePower(r);
  const host = hostOf(r);
  const def: CardDef = {
    id: recipeId(r),
    name: displayName(r),
    kind: r.kind,
    cost: power.cost,
    rarity: power.rarity,
    pool: 'inscribed',
    effects: [],
    flavor: displayFlavor(r),
    inscribed: true,
  };
  if (r.kind === 'monster') {
    def.level = r.level;
    def.atk = r.atk;
    def.def = r.def;
    def.attribute = r.attribute;
    def.tribe = r.tribe;
  } else if (r.kind === 'spell') def.spellType = r.spellType;
  else def.trapType = r.trapType;
  r.slots.forEach((s, i) => {
    const trig = TRIGGER_BY_ID.get(slotTrigger(r, s, i));
    const eff = EFFECT_BY_ID.get(s.effect);
    if (!trig || !eff || !trig.hosts.includes(host)) return;
    const block: EffectBlock = { trigger: { id: trig.trigger }, effects: [effectSpecFor(s)] };
    if (s.condition) {
      const c = CONDITION_BY_ID.get(s.condition);
      if (c) block.conditions = [c.spec({ tribe: r.tribe })];
    }
    if (trig.limit) block.limit = trig.limit;
    def.effects.push(block);
  });
  const keywords: KeywordInst[] = [];
  for (const k of r.keywords) {
    const m = KEYWORD_BY_ID.get(k);
    if (m && m.hosts.includes(host)) keywords.push({ ...m.kw });
  }
  const useTrig = TRIGGER_BY_ID.get(useTriggerOf(r))?.trigger ?? 'onPlay';
  for (const d of r.drawbacks) {
    const m = DRAWBACK_BY_ID.get(d);
    if (!m || !m.hosts.includes(host)) continue;
    if (m.keyword && !keywords.some((k) => k.id === m.keyword!.id)) keywords.push({ ...m.keyword });
    if (m.block) {
      const trig: TriggerId = m.block.on === 'use' ? useTrig : m.block.on === 'turnEnd' ? 'onTurnEnd' : 'onDestroyed';
      const block: EffectBlock = { trigger: { id: trig }, effects: [{ ...m.block.effect }] };
      // 사용 시 대가는 머리말 없이 (카드를 쓰는 순간이 곧 타이밍)
      const shown: EffectBlock = m.block.on === 'use' ? { ...block, trigger: { id: 'onPlay' } } : block;
      block.text = `대가 — ${blockText(shown, def)}`;
      def.effects.push(block);
    }
  }
  if (keywords.length) def.keywords = keywords;
  const motifs: string[] = [];
  const glyphs: string[] = [];
  for (const s of r.slots) {
    const e = EFFECT_BY_ID.get(s.effect);
    if (!e) continue;
    if (!motifs.includes(e.motif)) motifs.push(e.motif);
    glyphs.push(e.glyph);
  }
  for (const k of r.keywords) {
    const m = KEYWORD_BY_ID.get(k);
    if (m) glyphs.push(m.glyph);
  }
  def.inscription = { motifs, curse: r.drawbacks.length, glyphs };
  return def;
}

// ───────────────────────────── 개조 / 융합 ─────────────────────────────

/** 대가 제거: 예산 초과를 허용하는 대신 비싼 값을 치른다 (코스트가 다시 계산된다) */
export function removeDrawback(r: Recipe, drawbackId: string): Recipe {
  const c = cloneRecipe(r);
  c.drawbacks = c.drawbacks.filter((d) => d !== drawbackId);
  if (!c.removed.includes(drawbackId)) c.removed.push(drawbackId);
  return c;
}

const CHOICE_FALLBACK: Record<string, string> = {
  tg_chosenEnemy: 'tg_strongEnemy',
  tg_chosenAny: 'tg_opp',
  tg_chosenAlly: 'tg_strongAlly',
};

/** 다른 카드 종류의 슬롯을 이 레시피에 맞게 옮긴다. 옮길 수 없으면 null */
export function translateSlot(from: Recipe, slot: SlotRecipe, fromIndex: number, to: Recipe, toIndex: number): SlotRecipe | null {
  const s: SlotRecipe = { ...slot, trigger: slotTrigger(from, slot, fromIndex) };
  if (s.trigger === useTriggerOf(from)) s.trigger = useTriggerOf(to);
  const toHost = hostOf(to);
  if (s.target) {
    const tg = TARGET_BY_ID.get(s.target);
    if (tg?.choice && s.trigger !== 'tr_play') {
      const fb = CHOICE_FALLBACK[s.target];
      const eff = EFFECT_BY_ID.get(s.effect);
      s.target = fb && eff?.targets && fb in eff.targets ? fb : null;
    }
    if (tg?.id === 'tg_self' && toHost !== 'monster') s.target = 'tg_strongAlly';
  }
  const probe = cloneRecipe(to);
  probe.slots = [...to.slots.slice(0, toIndex), s];
  const errs = validateSlot(probe, s, toIndex);
  return errs.length === 0 ? s : null;
}

/**
 * 융합 각인: A의 틀(종류·레벨·스탯)에 두 카드의 슬롯·키워드·대가를 모두 모은다.
 * 슬롯이 3개를 넘거나 예산이 넘치면 플레이어가 각인 화면에서 덜어내야 완성된다.
 */
export function fuseRecipes(a: Recipe, b: Recipe): Recipe {
  const out = cloneRecipe(a);
  out.name = '';
  out.flavor = '';
  out.slots = [];
  const push = (from: Recipe, s: SlotRecipe, i: number) => {
    const t = translateSlot(from, s, i, out, out.slots.length);
    if (t) out.slots.push(t);
  };
  a.slots.forEach((s, i) => push(a, s, i));
  b.slots.forEach((s, i) => push(b, s, i));
  const host = hostOf(out);
  out.keywords = [...new Set([...a.keywords, ...b.keywords])].filter((k) => KEYWORD_BY_ID.get(k)?.hosts.includes(host)).slice(0, MAX_KEYWORDS);
  const groups = new Set<string>();
  out.drawbacks = [];
  for (const d of [...a.drawbacks, ...b.drawbacks]) {
    const m = DRAWBACK_BY_ID.get(d);
    if (!m || !m.hosts.includes(host) || out.drawbacks.includes(d)) continue;
    if (m.group && groups.has(m.group)) continue;
    // 보존 키워드와 충돌하는 손패 대가는 들어오지 않는다
    if (out.keywords.includes('kw_retain') && (d === 'db_sticky' || d === 'db_ethereal')) continue;
    if (m.group) groups.add(m.group);
    out.drawbacks.push(d);
  }
  out.drawbacks = out.drawbacks.slice(0, MAX_DRAWBACKS);
  out.removed = [...new Set([...a.removed, ...b.removed])].filter((d) => !out.drawbacks.includes(d)).slice(0, MAX_DRAWBACKS);
  return out;
}
