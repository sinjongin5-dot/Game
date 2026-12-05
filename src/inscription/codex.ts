/**
 * 각인 도감: 지금까지 만든(또는 불러온) 모든 각인 카드와 사용 통계. localStorage에 버전 관리하여 저장.
 * 통계: 사용 횟수, 덱에 넣고 치른 듀얼 수, 그중 승리 수.
 */
import { compileRecipe, cloneRecipe, recipeId, validateRecipe, type Recipe } from './recipe';
import { registerInscribed } from './registry';

export type CodexSource = 'run' | 'workshop' | 'import' | 'fusion';

export interface CodexEntry {
  id: string;
  recipe: Recipe;
  createdAt: number;
  source: CodexSource;
  uses: number;
  duels: number;
  wins: number;
}

interface CodexFile {
  version: number;
  entries: CodexEntry[];
}

const KEY = 'blankduel.codex';
const VERSION = 1;
const MAX_ENTRIES = 400;

let cache: CodexFile | null = null;

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function load(): CodexFile {
  if (cache) return cache;
  const empty: CodexFile = { version: VERSION, entries: [] };
  const raw = storage()?.getItem(KEY);
  if (!raw) return (cache = empty);
  try {
    const parsed = JSON.parse(raw) as Partial<CodexFile>;
    const entries = Array.isArray(parsed.entries) ? parsed.entries : [];
    // 손상되었거나 현재 규칙으로 컴파일되지 않는 항목은 버린다
    const valid = entries.filter((e) => e && e.recipe && validateRecipe(e.recipe).ok);
    for (const e of valid) e.id = recipeId(e.recipe);
    cache = { version: VERSION, entries: valid };
  } catch {
    cache = empty;
  }
  return cache;
}

function save(): void {
  if (!cache) return;
  try {
    storage()?.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* 저장 공간 부족 등은 무시 (도감은 부가 기능) */
  }
}

export function codexEntries(): CodexEntry[] {
  return [...load().entries].sort((a, b) => b.createdAt - a.createdAt);
}

export function codexEntry(id: string): CodexEntry | null {
  return load().entries.find((e) => e.id === id) ?? null;
}

/** 도감에 기록 (같은 카드는 한 번만). 카드 정의도 등록한다. */
export function recordInCodex(recipe: Recipe, source: CodexSource): CodexEntry {
  const f = load();
  const id = recipeId(recipe);
  registerInscribed(recipe);
  let e = f.entries.find((x) => x.id === id);
  if (!e) {
    e = { id, recipe: cloneRecipe(recipe), createdAt: Date.now(), source, uses: 0, duels: 0, wins: 0 };
    f.entries.push(e);
    if (f.entries.length > MAX_ENTRIES) {
      f.entries.sort((a, b) => b.createdAt - a.createdAt);
      f.entries.length = MAX_ENTRIES;
    }
    save();
  }
  return e;
}

export function removeFromCodex(id: string): void {
  const f = load();
  f.entries = f.entries.filter((e) => e.id !== id);
  save();
}

/** 듀얼이 끝날 때: 덱에 있던 각인 카드의 듀얼·승리 수와 사용 횟수를 갱신 */
export function recordDuel(deckIds: string[], playsByCard: Record<string, number>, won: boolean): void {
  const f = load();
  const ids = new Set(deckIds.filter((id) => id.startsWith('insc_')));
  if (ids.size === 0) return;
  let changed = false;
  for (const e of f.entries) {
    if (!ids.has(e.id)) continue;
    e.duels++;
    if (won) e.wins++;
    e.uses += playsByCard[e.id] ?? 0;
    changed = true;
  }
  if (changed) save();
}

/** 도감 항목을 카드로 (표시용) */
export function codexCard(e: CodexEntry) {
  return compileRecipe(e.recipe);
}

/** 테스트용: 메모리 캐시 초기화 */
export function resetCodexCache(): void {
  cache = null;
}
