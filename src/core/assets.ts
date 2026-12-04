/**
 * 에셋 매니페스트. public/assets.json 에 경로가 지정된 항목은 실제 이미지/음원을 쓰고,
 * 비어 있으면(null) 절차적 생성물을 쓴다. AI 일러스트 PNG를 넣고 경로만 적으면 자동 교체된다.
 */
import { Assets, Texture } from 'pixi.js';

export interface AssetManifest {
  version: number;
  cards: Record<string, string | null>;
  enemies: Record<string, string | null>;
  backgrounds: Record<string, string | null>;
  sounds: Record<string, string | null>;
  music: Record<string, string | null>;
}

const EMPTY: AssetManifest = { version: 1, cards: {}, enemies: {}, backgrounds: {}, sounds: {}, music: {} };

let manifest: AssetManifest = EMPTY;
const textures = new Map<string, Texture>();

export async function loadManifest(): Promise<AssetManifest> {
  try {
    const res = await fetch('./assets.json', { cache: 'no-cache' });
    if (res.ok) manifest = { ...EMPTY, ...((await res.json()) as Partial<AssetManifest>) };
  } catch {
    manifest = EMPTY;
  }
  // 지정된 이미지 미리 로드 (실패하면 절차적 생성으로 폴백)
  const jobs: Promise<void>[] = [];
  const queue = (group: 'cards' | 'enemies' | 'backgrounds') => {
    for (const [key, path] of Object.entries(manifest[group])) {
      if (!path) continue;
      jobs.push(
        Assets.load<Texture>(path)
          .then((t) => void textures.set(`${group}:${key}`, t))
          .catch(() => console.warn(`[assets] 로드 실패, 절차적 생성으로 대체: ${path}`)),
      );
    }
  };
  queue('cards');
  queue('enemies');
  queue('backgrounds');
  await Promise.all(jobs);
  return manifest;
}

export function getManifest(): AssetManifest {
  return manifest;
}

/** 지정된 이미지가 있으면 텍스처, 없으면 null (→ 절차적 생성) */
export function overrideTexture(group: 'cards' | 'enemies' | 'backgrounds', key: string): Texture | null {
  return textures.get(`${group}:${key}`) ?? null;
}
