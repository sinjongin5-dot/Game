/**
 * 배경음악. 매니페스트(assets.json의 music)에 파일이 있으면 그 파일을 반복 재생하고,
 * 없으면 Web Audio로 실시간 합성하는 스텝 시퀀서로 연주한다.
 *
 * 트랙: title(타이틀) / battle(일반 전투) / crisis(위기 모드) / boss(보스 전투) / workshop(각인 공방)
 * 전환은 항상 크로스페이드. 브라우저 정책상 첫 사용자 입력 이후에 시작된다(사운드 매니저가 unlock 호출).
 */
import { Howl } from 'howler';
import { getManifest } from '../core/assets';
import { settings, settingsEvents } from '../core/settings';

export type TrackId = 'title' | 'battle' | 'crisis' | 'boss' | 'workshop';

interface Chord {
  root: number; // MIDI
  minor: boolean;
}

interface TrackDef {
  bpm: number;
  prog: Chord[]; // 마디당 1화음
  kick: string; // 16스텝 패턴: x = 연주
  snare: string;
  hat: string; // x = 닫힌 하이햇, o = 열린 하이햇
  bass: string; // x 근음, o 옥타브, 5 5도, . 쉼
  bassWave: OscillatorType;
  bassCut: number;
  arp: string; // 0~3 = 화음 구성음 인덱스, . 쉼
  arpOct: number;
  arpWave: OscillatorType;
  arpLevel: number;
  padLevel: number;
  /** 2마디마다 들어가는 리드 멜로디 (반음 오프셋, 화음 근음 기준). null = 쉼 */
  lead?: (number | null)[];
  leadLevel?: number;
  level: number;
}

const m = (root: number, minor = true): Chord => ({ root, minor });

const TRACKS: Record<TrackId, TrackDef> = {
  workshop: {
    bpm: 70,
    prog: [m(50), m(46, false), m(53, false), m(52), m(50), m(55), m(46, false), m(49, false)],
    kick: 'x...............',
    snare: '................',
    hat: '........o.......',
    bass: 'x.......5.......',
    bassWave: 'sine',
    bassCut: 380,
    arp: '0...2...1...3.2.',
    arpOct: 24,
    arpWave: 'sine',
    arpLevel: 0.09,
    padLevel: 0.09,
    lead: [7, null, null, 5, null, null, 3, null, 2, null, null, null, 0, null, null, null],
    leadLevel: 0.05,
    level: 0.8,
  },
  title: {
    bpm: 88,
    prog: [m(57), m(53, false), m(48, false), m(55, false)],
    kick: 'x.......x.......',
    snare: '................',
    hat: '....x.......x...',
    bass: 'x.......x...5...',
    bassWave: 'triangle',
    bassCut: 500,
    arp: '0.1.2.3.2.1.0.1.',
    arpOct: 12,
    arpWave: 'triangle',
    arpLevel: 0.11,
    padLevel: 0.07,
    level: 0.9,
  },
  battle: {
    bpm: 134,
    prog: [m(57), m(57), m(53, false), m(55, false), m(57), m(57), m(50), m(52, false)],
    kick: 'x...x...x...x...',
    snare: '....x.......x...',
    hat: 'x.x.x.x.x.x.x.xo',
    bass: 'x.xox.x.x.xox.5.',
    bassWave: 'sawtooth',
    bassCut: 700,
    arp: '0123012301230123',
    arpOct: 12,
    arpWave: 'square',
    arpLevel: 0.045,
    padLevel: 0.045,
    lead: [12, null, null, 10, 12, null, 15, null, 14, null, 12, null, 10, null, 7, null, 12, null, null, 10, 12, null, 15, null, 19, null, 17, null, 15, 14, 12, null],
    leadLevel: 0.05,
    level: 0.85,
  },
  crisis: {
    bpm: 152,
    prog: [m(50), m(46, false), m(48, false), m(57, false)],
    kick: 'x..x..x.x..x..x.',
    snare: '....x.......x..x',
    hat: 'xxxxxxxxxxxxxxxo',
    bass: 'xoxoxoxoxoxoxoxo',
    bassWave: 'sawtooth',
    bassCut: 900,
    arp: '0213021302130213',
    arpOct: 24,
    arpWave: 'square',
    arpLevel: 0.04,
    padLevel: 0.06,
    lead: [7, null, 8, null, 7, null, 5, null, 3, null, 5, null, 7, null, null, null, 12, null, 10, null, 8, null, 7, null, 8, null, 10, null, 12, null, null, null],
    leadLevel: 0.055,
    level: 0.9,
  },
  boss: {
    bpm: 142,
    prog: [m(52), m(48, false), m(57), m(59, false)],
    kick: 'x.x.x...x.x.x..x',
    snare: '....x.......x.x.',
    hat: 'x.xxx.xxx.xxx.xo',
    bass: 'x.x.xxx.x.x.xxo.',
    bassWave: 'sawtooth',
    bassCut: 1100,
    arp: '0.2.1.3.0.2.1.3.',
    arpOct: 12,
    arpWave: 'sawtooth',
    arpLevel: 0.035,
    padLevel: 0.07,
    lead: [0, null, 3, null, 7, null, 10, 12, null, null, 10, null, 7, null, 3, null, 0, null, 3, null, 7, null, 12, 15, null, null, 14, null, 12, null, 11, null],
    leadLevel: 0.05,
    level: 0.9,
  },
};

const mtof = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

interface Player {
  id: TrackId;
  start(fade: number): void;
  stop(fade: number): void;
}

/** 실시간 합성 시퀀서 */
class SeqPlayer implements Player {
  private gain: GainNode;
  private delay: DelayNode;
  private delayFb: GainNode;
  private delayWet: GainNode;
  private timer: number | null = null;
  private step = 0;
  private nextTime = 0;
  private stopped = false;

  constructor(
    readonly id: TrackId,
    private ctx: AudioContext,
    out: AudioNode,
    private noise: AudioBuffer,
    private def: TrackDef,
  ) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(out);
    // 아르페지오용 피드백 딜레이 (점8분)
    const beat = 60 / def.bpm;
    this.delay = ctx.createDelay(2);
    this.delay.delayTime.value = beat * 0.75;
    this.delayFb = ctx.createGain();
    this.delayFb.gain.value = 0.32;
    this.delayWet = ctx.createGain();
    this.delayWet.gain.value = 0.35;
    this.delay.connect(this.delayFb).connect(this.delay);
    this.delay.connect(this.delayWet).connect(this.gain);
  }

  start(fade: number): void {
    const t = this.ctx.currentTime;
    this.gain.gain.cancelScheduledValues(t);
    this.gain.gain.setValueAtTime(0, t);
    this.gain.gain.linearRampToValueAtTime(this.def.level, t + Math.max(0.05, fade));
    this.nextTime = t + 0.06;
    this.timer = window.setInterval(() => this.schedule(), 25);
    this.schedule();
  }

  stop(fade: number): void {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.ctx.currentTime;
    this.gain.gain.cancelScheduledValues(t);
    this.gain.gain.setValueAtTime(this.gain.gain.value, t);
    this.gain.gain.linearRampToValueAtTime(0, t + Math.max(0.05, fade));
    window.setTimeout(() => {
      if (this.timer !== null) clearInterval(this.timer);
      this.timer = null;
      this.gain.disconnect();
      this.delay.disconnect();
      this.delayFb.disconnect();
      this.delayWet.disconnect();
    }, (fade + 0.3) * 1000);
  }

  private schedule(): void {
    const stepDur = 60 / this.def.bpm / 4;
    while (this.nextTime < this.ctx.currentTime + 0.15) {
      if (!this.stopped) this.playStep(this.step, this.nextTime, stepDur);
      this.nextTime += stepDur;
      this.step++;
    }
  }

  private playStep(step: number, t: number, sd: number): void {
    const d = this.def;
    const s = step % 16;
    const bar = Math.floor(step / 16) % d.prog.length;
    const chord = d.prog[bar];
    const tones = [0, chord.minor ? 3 : 4, 7, 12];
    if (d.kick[s] === 'x') this.kick(t);
    if (d.snare[s] === 'x') this.snare(t);
    if (d.hat[s] === 'x' || d.hat[s] === 'o') this.hat(t, d.hat[s] === 'o');
    const b = d.bass[s];
    if (b !== '.') {
      const off = b === 'o' ? 12 : b === '5' ? 7 : 0;
      this.bass(t, mtof(chord.root - 24 + off), sd * 0.9);
    }
    const a = d.arp[s];
    if (a !== '.') this.arp(t, mtof(chord.root + d.arpOct + tones[Number(a)]), sd * 0.8);
    if (s === 0) this.pad(t, chord, sd * 16);
    if (d.lead && step % 2 === 0) {
      // 리드는 8분음표 단위로 진행
      const n = d.lead[(step / 2) % d.lead.length];
      if (n !== null && n !== undefined) this.lead(t, mtof(chord.root + 12 + n), sd * 1.8);
    }
  }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private kick(t: number): void {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
    this.env(g, t, 0.75, 0.003, 0.28);
    o.connect(g).connect(this.gain);
    o.start(t);
    o.stop(t + 0.32);
  }

  private snare(t: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1900;
    f.Q.value = 0.8;
    const g = this.ctx.createGain();
    this.env(g, t, 0.32, 0.002, 0.16);
    src.connect(f).connect(g).connect(this.gain);
    src.start(t);
    src.stop(t + 0.2);
    const o = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
    this.env(og, t, 0.22, 0.002, 0.09);
    o.connect(og).connect(this.gain);
    o.start(t);
    o.stop(t + 0.12);
  }

  private hat(t: number, open: boolean): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7500;
    const g = this.ctx.createGain();
    this.env(g, t, open ? 0.09 : 0.06, 0.001, open ? 0.18 : 0.035);
    src.connect(f).connect(g).connect(this.gain);
    src.start(t);
    src.stop(t + (open ? 0.22 : 0.06));
  }

  private bass(t: number, freq: number, dur: number): void {
    const o = this.ctx.createOscillator();
    o.type = this.def.bassWave;
    o.frequency.value = freq;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 6;
    f.frequency.setValueAtTime(this.def.bassCut * 2.2, t);
    f.frequency.exponentialRampToValueAtTime(this.def.bassCut * 0.5, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.2, t + 0.008);
    g.gain.setValueAtTime(0.2, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.gain);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private arp(t: number, freq: number, dur: number): void {
    const o = this.ctx.createOscillator();
    o.type = this.def.arpWave;
    o.frequency.value = freq;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 3200;
    const g = this.ctx.createGain();
    this.env(g, t, this.def.arpLevel, 0.004, dur);
    o.connect(f).connect(g);
    g.connect(this.gain);
    g.connect(this.delay);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private lead(t: number, freq: number, dur: number): void {
    const lv = this.def.leadLevel ?? 0.05;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(lv, t + 0.02);
    g.gain.setValueAtTime(lv, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2600;
    for (const det of [-7, 7]) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      o.detune.value = det;
      // 비브라토
      const lfo = this.ctx.createOscillator();
      const lg = this.ctx.createGain();
      lfo.frequency.value = 5.5;
      lg.gain.value = 6;
      lfo.connect(lg).connect(o.detune);
      lfo.start(t);
      lfo.stop(t + dur + 0.05);
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
    f.connect(g);
    g.connect(this.gain);
    g.connect(this.delay);
  }

  private pad(t: number, chord: Chord, dur: number): void {
    const lv = this.def.padLevel;
    if (lv <= 0) return;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(lv, t + dur * 0.25);
    g.gain.setValueAtTime(lv, t + dur * 0.75);
    g.gain.linearRampToValueAtTime(0.0001, t + dur * 1.02);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1100;
    f.connect(g).connect(this.gain);
    const notes = [0, chord.minor ? 3 : 4, 7];
    for (const n of notes) {
      for (const det of [-9, 9]) {
        const o = this.ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = mtof(chord.root + n);
        o.detune.value = det;
        o.connect(f);
        o.start(t);
        o.stop(t + dur * 1.05);
      }
    }
  }
}

/** 매니페스트 파일 재생 */
class FilePlayer implements Player {
  private howl: Howl;
  constructor(
    readonly id: TrackId,
    src: string,
  ) {
    this.howl = new Howl({ src: [src], loop: true, volume: 0 });
  }
  start(fade: number): void {
    this.howl.play();
    this.howl.fade(0, musicVolume(), fade * 1000);
  }
  stop(fade: number): void {
    this.howl.fade(this.howl.volume(), 0, fade * 1000);
    window.setTimeout(() => this.howl.unload(), fade * 1000 + 100);
  }
}

function musicVolume(): number {
  return settings.bgmVolume;
}

class MusicManager {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private current: Player | null = null;
  private desired: TrackId | null = null;

  /** 사운드 매니저가 오디오 컨텍스트를 연 뒤 호출 */
  unlock(ctx: AudioContext, destination: AudioNode): void {
    if (this.ctx) return;
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = musicVolume();
    this.out.connect(destination);
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    settingsEvents.on('changed', () => {
      if (this.out && this.ctx) this.out.gain.setTargetAtTime(musicVolume(), this.ctx.currentTime, 0.05);
    });
    if (this.desired) {
      const d = this.desired;
      this.desired = null;
      this.play(d, 1.5);
    }
  }

  get playing(): TrackId | null {
    return this.current?.id ?? this.desired;
  }

  play(id: TrackId, fade = 1.2): void {
    if (!this.ctx || !this.out || !this.noise) {
      this.desired = id;
      return;
    }
    if (this.current?.id === id) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    const file = getManifest().music[id];
    const next: Player = file ? new FilePlayer(id, file) : new SeqPlayer(id, this.ctx, this.out, this.noise, TRACKS[id]);
    this.current?.stop(fade);
    this.current = next;
    next.start(fade);
  }

  stop(fade = 1.2): void {
    this.desired = null;
    this.current?.stop(fade);
    this.current = null;
  }
}

export const music = new MusicManager();
