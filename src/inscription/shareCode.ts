/**
 * 카드 공유 코드. 레시피를 압축한 문자열 — 친구에게 보내면 그대로 불러올 수 있다.
 * 형식: BD1-<base64url(JSON)>-<체크섬>. 불러올 때 모든 규칙(파워 예산 포함)을 다시 검증한다.
 */
import { fnv1a } from '../core/hash';
import type { Attribute, Tribe } from '../engine/types';
import { blankRecipe, sanitizeText, validateRecipe, FLAVOR_MAX, NAME_MAX, type Recipe, type SlotRecipe } from './recipe';

const PREFIX = 'BD1';

interface Compact {
  k: 'm' | 's' | 't';
  l?: number;
  a?: Attribute;
  b?: Tribe;
  at?: number;
  df?: number;
  st?: 'n' | 'c';
  tt?: 'n' | 'c';
  tm?: string;
  s: [string, string, string, number, string][];
  kw: string[];
  db: string[];
  rm: string[];
  n: string;
  f: string;
}

const strip = (id: string | null, p: string) => (id ? id.slice(p.length) : '');
const add = (s: string, p: string) => (s ? p + s : null);

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function checksum(payload: string): string {
  return fnv1a(`blank-duel|${payload}`).toString(36).slice(0, 5).padStart(5, '0');
}

export function encodeRecipe(r: Recipe): string {
  const c: Compact = {
    k: r.kind === 'monster' ? 'm' : r.kind === 'spell' ? 's' : 't',
    s: r.slots.map((x) => [strip(x.trigger, 'tr_'), strip(x.condition, 'c_'), strip(x.effect, 'ef_'), x.tier, strip(x.target, 'tg_')]),
    kw: r.keywords.map((k) => strip(k, 'kw_')),
    db: r.drawbacks.map((d) => strip(d, 'db_')),
    rm: r.removed.map((d) => strip(d, 'db_')),
    n: r.name,
    f: r.flavor,
  };
  if (r.kind === 'monster') {
    c.l = r.level;
    c.a = r.attribute;
    c.b = r.tribe;
    c.at = r.atk;
    c.df = r.def;
  } else if (r.kind === 'spell') c.st = r.spellType === 'continuous' ? 'c' : 'n';
  else {
    c.tt = r.trapType === 'continuous' ? 'c' : 'n';
    c.tm = strip(r.timing, 'tr_');
  }
  const payload = toBase64Url(JSON.stringify(c));
  return `${PREFIX}-${payload}-${checksum(payload)}`;
}

export type DecodeResult = { ok: true; recipe: Recipe } | { ok: false; error: string };

export function decodeRecipe(code: string): DecodeResult {
  const clean = code.replace(/\s+/g, '');
  const parts = clean.split('-');
  if (parts.length !== 3 || parts[0] !== PREFIX) return { ok: false, error: '공유 코드 형식이 아닙니다. (BD1-…-… 형태)' };
  const [, payload, sum] = parts;
  if (checksum(payload) !== sum) return { ok: false, error: '코드가 손상되었습니다. 끝까지 정확히 복사했는지 확인하세요.' };
  let c: Compact;
  try {
    c = JSON.parse(fromBase64Url(payload)) as Compact;
  } catch {
    return { ok: false, error: '코드를 해석할 수 없습니다.' };
  }
  if (!c || typeof c !== 'object' || !Array.isArray(c.s) || !Array.isArray(c.kw) || !Array.isArray(c.db)) {
    return { ok: false, error: '코드 내용이 올바르지 않습니다.' };
  }
  const kind = c.k === 'm' ? 'monster' : c.k === 's' ? 'spell' : c.k === 't' ? 'trap' : null;
  if (!kind) return { ok: false, error: '카드 종류가 올바르지 않습니다.' };
  const r = blankRecipe(kind);
  if (kind === 'monster') {
    r.level = Number(c.l);
    r.attribute = c.a ?? r.attribute;
    r.tribe = c.b ?? r.tribe;
    r.atk = Number(c.at);
    r.def = Number(c.df);
  } else if (kind === 'spell') r.spellType = c.st === 'c' ? 'continuous' : 'normal';
  else {
    r.trapType = c.tt === 'c' ? 'continuous' : 'normal';
    r.timing = add(String(c.tm ?? ''), 'tr_') ?? '';
  }
  r.slots = c.s.slice(0, 6).map(
    (x): SlotRecipe => ({
      trigger: add(String(x[0] ?? ''), 'tr_') ?? '',
      condition: add(String(x[1] ?? ''), 'c_'),
      effect: add(String(x[2] ?? ''), 'ef_') ?? '',
      tier: Number(x[3]) || 0,
      target: add(String(x[4] ?? ''), 'tg_'),
    }),
  );
  r.keywords = c.kw.map((k) => `kw_${String(k)}`);
  r.drawbacks = c.db.map((d) => `db_${String(d)}`);
  r.removed = (Array.isArray(c.rm) ? c.rm : []).map((d) => `db_${String(d)}`);
  r.name = sanitizeText(String(c.n ?? ''), NAME_MAX);
  r.flavor = sanitizeText(String(c.f ?? ''), FLAVOR_MAX);
  const v = validateRecipe(r);
  if (!v.ok) return { ok: false, error: `규칙에 맞지 않는 카드입니다: ${v.errors[0]}` };
  return { ok: true, recipe: r };
}
