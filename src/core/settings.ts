/** 사용자 설정 (localStorage 저장). 마일스톤 6에서 설정 화면이 이 값을 편집한다. */
import { Emitter } from './emitter';

export type AnimSpeed = 1 | 2 | 0; // 0 = 즉시

export interface Settings {
  version: number;
  masterVolume: number;
  sfxVolume: number;
  bgmVolume: number;
  animSpeed: AnimSpeed;
  screenShake: boolean;
  language: 'ko';
}

const KEY = 'blankduel.settings';
const VERSION = 1;

const DEFAULTS: Settings = {
  version: VERSION,
  masterVolume: 0.8,
  sfxVolume: 0.8,
  bgmVolume: 0.6,
  animSpeed: 1,
  screenShake: true,
  language: 'ko',
};

function load(): Settings {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return { ...DEFAULTS, ...parsed, version: VERSION };
  } catch {
    return { ...DEFAULTS };
  }
}

export const settings: Settings = load();
export const settingsEvents = new Emitter<{ changed: Settings }>();

export function updateSettings(patch: Partial<Settings>): void {
  Object.assign(settings, patch);
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* 저장 불가 환경 무시 */
  }
  settingsEvents.emit('changed', settings);
}
