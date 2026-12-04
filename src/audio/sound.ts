/** 사운드 매니저 (Howler). 매니페스트에 경로가 있으면 실제 파일, 없으면 합성음. */
import { Howl, Howler } from 'howler';
import { getManifest } from '../core/assets';
import { settings, settingsEvents } from '../core/settings';
import { SFX_RECIPES, toWavDataUri } from './synth';
import { music } from './music';

export type SfxId = keyof typeof SFX_RECIPES;

class SoundManager {
  private sfx = new Map<string, Howl>();
  private lastPlay = new Map<string, number>();
  private ready = false;

  private armed = false;

  /**
   * 브라우저 자동재생 정책상 AudioContext는 사용자 입력 이후에만 시작할 수 있다.
   * 첫 클릭/키 입력 때 실제 사운드를 준비한다 (그 전의 play 호출은 조용히 무시).
   */
  init(): void {
    if (this.armed) return;
    this.armed = true;
    const unlock = () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      this.load();
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  private load(): void {
    if (this.ready) return;
    const manifest = getManifest();
    for (const id of Object.keys(SFX_RECIPES)) {
      const file = manifest.sounds[id];
      const src = file ? [file] : [toWavDataUri(SFX_RECIPES[id]())];
      this.sfx.set(id, new Howl({ src, format: file ? undefined : ['wav'], preload: true, volume: 1 }));
    }
    this.applyVolume();
    settingsEvents.on('changed', () => this.applyVolume());
    this.ready = true;
    // Howl 생성으로 Howler의 AudioContext가 열렸다 → 음악 시퀀서도 같은 출력(마스터 볼륨)에 연결
    const ctx = Howler.ctx;
    if (ctx && Howler.masterGain) music.unlock(ctx, Howler.masterGain);
  }

  private applyVolume(): void {
    Howler.volume(settings.masterVolume);
  }

  play(id: SfxId, opts: { volume?: number; rate?: number; throttleMs?: number } = {}): void {
    const h = this.sfx.get(id);
    if (!h) return;
    const now = performance.now();
    const throttle = opts.throttleMs ?? 25;
    if (now - (this.lastPlay.get(id) ?? 0) < throttle) return;
    this.lastPlay.set(id, now);
    const sid = h.play();
    h.volume((opts.volume ?? 1) * settings.sfxVolume, sid);
    if (opts.rate) h.rate(opts.rate, sid);
  }
}

export const sound = new SoundManager();
