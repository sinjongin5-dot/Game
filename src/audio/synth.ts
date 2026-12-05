/**
 * 효과음 합성기. 오프라인으로 PCM을 만들어 WAV(data URI)로 인코딩한다 → Howler로 재생.
 * 실제 음원으로 교체하려면 assets.json 의 sounds 항목에 경로를 넣으면 된다.
 */

const SR = 44100;

type Gen = (t: number, i: number) => number;

function render(duration: number, gen: Gen): Float32Array {
  const n = Math.floor(duration * SR);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = gen(i / SR, i);
  return out;
}

function env(t: number, a: number, d: number, total: number): number {
  if (t < a) return t / a;
  const r = (t - a) / Math.max(0.0001, total - a);
  return Math.max(0, Math.pow(1 - Math.min(1, r), d));
}

let noiseSeed = 1;
function noise(): number {
  noiseSeed = (noiseSeed * 16807) % 2147483647;
  return (noiseSeed / 2147483647) * 2 - 1;
}

const sin = (f: number, t: number) => Math.sin(2 * Math.PI * f * t);
const saw = (f: number, t: number) => 2 * ((f * t) % 1) - 1;
const sq = (f: number, t: number) => (sin(f, t) >= 0 ? 1 : -1);

function lowpass(buf: Float32Array, k: number): Float32Array {
  let y = 0;
  for (let i = 0; i < buf.length; i++) {
    y += k * (buf[i] - y);
    buf[i] = y;
  }
  return buf;
}

function mix(...bufs: Float32Array[]): Float32Array {
  const n = Math.max(...bufs.map((b) => b.length));
  const out = new Float32Array(n);
  for (const b of bufs) for (let i = 0; i < b.length; i++) out[i] += b[i];
  return out;
}

function normalize(buf: Float32Array, peak = 0.85): Float32Array {
  let m = 0;
  for (const v of buf) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < buf.length; i++) buf[i] = (buf[i] / m) * peak;
  return buf;
}

export const SFX_RECIPES: Record<string, () => Float32Array> = {
  hover: () => render(0.05, (t) => sin(2400, t) * env(t, 0.002, 3, 0.05) * 0.3),
  click: () => render(0.08, (t) => (sin(1200 - t * 6000, t) * 0.7 + noise() * 0.1) * env(t, 0.001, 4, 0.08)),
  draw: () => lowpass(render(0.16, (t) => noise() * env(t, 0.01, 2, 0.16) * (0.6 + sin(3000 + t * 4000, t) * 0.4)), 0.35),
  cardPlace: () => mix(render(0.12, (t) => sin(180 - t * 400, t) * env(t, 0.001, 3, 0.12)), lowpass(render(0.08, (t) => noise() * env(t, 0.001, 5, 0.08) * 0.5), 0.5)),
  summon: () =>
    normalize(
      mix(
        render(0.9, (t) => sin(110 + t * 440, t) * env(t, 0.05, 1.5, 0.9) * 0.6),
        render(0.9, (t) => saw(220 + t * 660, t) * env(t, 0.1, 2, 0.9) * 0.2),
        lowpass(render(0.9, (t) => noise() * env(t, 0.3, 2, 0.9) * 0.3), 0.08),
      ),
    ),
  bigSummon: () =>
    normalize(
      mix(
        render(1.8, (t) => sin(55 + t * 30, t) * env(t, 0.02, 1.2, 1.8)),
        render(1.8, (t) => saw(110 + t * 220, t) * env(t, 0.3, 1.5, 1.8) * 0.3),
        render(1.8, (t) => sin(880 + sin(6, t) * 30, t) * env(t, 0.6, 2, 1.8) * 0.25),
        lowpass(render(1.8, (t) => noise() * env(t, 0.5, 1.5, 1.8) * 0.5), 0.05),
      ),
    ),
  attack: () => lowpass(render(0.25, (t) => noise() * env(t, 0.03, 1.5, 0.25) * (1 - t * 2)), 0.25),
  hit: () =>
    normalize(
      mix(
        render(0.35, (t) => sin(90 - t * 120, t) * env(t, 0.001, 2.5, 0.35)),
        lowpass(render(0.2, (t) => noise() * env(t, 0.001, 3, 0.2) * 0.8), 0.6),
      ),
    ),
  destroy: () =>
    normalize(
      mix(
        lowpass(render(0.7, (t) => noise() * env(t, 0.005, 1.8, 0.7)), 0.2),
        render(0.7, (t) => sq(70 - t * 60, t) * env(t, 0.005, 3, 0.7) * 0.3),
        render(0.7, (t) => sin(1800 - t * 2400, t) * env(t, 0.01, 2, 0.7) * 0.15),
      ),
    ),
  trap: () =>
    normalize(
      mix(
        render(0.5, (t) => sq(440, t) * env(t, 0.001, 2, 0.12) * 0.3),
        render(0.5, (t) => saw(330 + (t > 0.1 ? 220 : 0), t) * env(t, 0.001, 1.5, 0.5) * 0.4),
        lowpass(render(0.5, (t) => noise() * env(t, 0.001, 4, 0.5) * 0.6), 0.3),
      ),
    ),
  chain: () => render(0.4, (t) => (sin(660, t) + sin(990, t) * 0.5) * env(t, 0.005, 2, 0.4) * 0.5),
  spell: () =>
    normalize(
      mix(
        render(0.6, (t) => sin(660 + sin(8, t) * 40 + t * 600, t) * env(t, 0.02, 2, 0.6) * 0.5),
        render(0.6, (t) => sin(1320 + t * 900, t) * env(t, 0.05, 2.5, 0.6) * 0.25),
      ),
    ),
  lpTick: () => render(0.03, (t) => sq(1800, t) * env(t, 0.001, 3, 0.03) * 0.2),
  lpBig: () => normalize(mix(render(0.6, (t) => sin(60, t) * env(t, 0.001, 1.5, 0.6)), lowpass(render(0.4, (t) => noise() * env(t, 0.001, 2, 0.4) * 0.5), 0.15))),
  heal: () => render(0.6, (t) => (sin(523, t) * (t < 0.15 ? 1 : 0) + sin(659, t) * (t >= 0.15 && t < 0.3 ? 1 : 0) + sin(784, t) * (t >= 0.3 ? 1 : 0)) * env(t, 0.01, 1.5, 0.6) * 0.5),
  error: () => render(0.2, (t) => sq(140, t) * env(t, 0.002, 2, 0.2) * 0.35),
  turn: () =>
    normalize(
      mix(
        render(0.7, (t) => sin(392, t) * env(t, 0.01, 2, 0.35) * 0.6),
        render(0.7, (t) => (t > 0.12 ? sin(587, t) * env(t - 0.12, 0.01, 2, 0.58) * 0.6 : 0)),
        lowpass(render(0.7, (t) => noise() * env(t, 0.01, 3, 0.7) * 0.2), 0.1),
      ),
    ),
  victory: () =>
    normalize(
      mix(
        ...[523, 659, 784, 1046].map((f, k) => render(1.6, (t) => (t > k * 0.12 ? sin(f, t) * env(t - k * 0.12, 0.01, 1.2, 1.6 - k * 0.12) * 0.4 : 0))),
      ),
    ),
  defeat: () => normalize(mix(...[392, 349, 311, 262].map((f, k) => render(1.8, (t) => (t > k * 0.25 ? saw(f, t) * env(t - k * 0.25, 0.02, 1.5, 1.8 - k * 0.25) * 0.2 : 0))))),
  position: () => render(0.12, (t) => sin(500 + t * 2000, t) * env(t, 0.005, 2, 0.12) * 0.4),
  /** 각인: 금속성 차임 + 지글거리는 각인 소리 */
  engrave: () =>
    normalize(
      mix(
        render(0.7, (t) => (sin(1318, t) * 0.5 + sin(1975, t) * 0.3 + sin(2637, t) * 0.2) * env(t, 0.002, 1.6, 0.7) * 0.45),
        lowpass(render(0.35, (t) => noise() * env(t, 0.01, 2.5, 0.35) * 0.35), 0.6),
        render(0.25, (t) => sin(220 - t * 300, t) * env(t, 0.001, 4, 0.25) * 0.5),
      ),
    ),
  /** 모듈 해제: 내려가는 짧은 음 */
  unengrave: () => render(0.18, (t) => sin(900 - t * 2600, t) * env(t, 0.002, 3, 0.18) * 0.4),
  /** 각인 완성 의식: 상승 화음 + 저음 충격 */
  forge: () =>
    normalize(
      mix(
        ...[392, 523, 659, 784, 1046].map((f, k) => render(2.2, (t) => (t > k * 0.09 ? (sin(f, t) + sin(f * 2.01, t) * 0.25) * env(t - k * 0.09, 0.01, 0.9, 2.2 - k * 0.09) * 0.32 : 0))),
        render(1.0, (t) => sin(55, t) * env(t, 0.002, 1.4, 1.0) * 0.9),
        lowpass(render(0.6, (t) => noise() * env(t, 0.001, 2, 0.6) * 0.4), 0.2),
      ),
    ),
  /** 골드: 짧은 동전 두 번 */
  coin: () =>
    normalize(
      mix(
        render(0.25, (t) => sin(1568, t) * env(t, 0.001, 3, 0.25) * 0.5),
        render(0.35, (t) => (t > 0.07 ? sin(2093, t) * env(t - 0.07, 0.001, 2.5, 0.28) * 0.5 : 0)),
      ),
    ),
  /** 유물 획득·발동: 반짝이는 상승 아르페지오 */
  relic: () =>
    normalize(
      mix(
        ...[784, 988, 1175, 1568].map((f, k) => render(1.0, (t) => (t > k * 0.06 ? (sin(f, t) + sin(f * 3, t) * 0.15) * env(t - k * 0.06, 0.002, 1.8, 1.0 - k * 0.06) * 0.3 : 0))),
      ),
    ),
  /** 상자 열기: 둔탁한 걸쇠 + 반짝임 */
  chest: () =>
    normalize(
      mix(
        render(0.3, (t) => sin(110 - t * 120, t) * env(t, 0.001, 3, 0.3) * 0.8),
        lowpass(render(0.2, (t) => noise() * env(t, 0.001, 4, 0.2) * 0.6), 0.4),
        ...[1046, 1318, 1568, 2093].map((f, k) => render(1.2, (t) => (t > 0.15 + k * 0.07 ? sin(f, t) * env(t - 0.15 - k * 0.07, 0.002, 1.5, 1.0) * 0.22 : 0))),
      ),
    ),
  negate: () => normalize(mix(render(0.5, (t) => saw(200 - t * 150, t) * env(t, 0.001, 1.5, 0.5) * 0.4), lowpass(render(0.5, (t) => noise() * env(t, 0.001, 2, 0.5)), 0.2))),
};

/** Float32 PCM → 16bit WAV data URI */
export function toWavDataUri(pcm: Float32Array): string {
  const n = pcm.length;
  const buffer = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buffer);
  const w = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  w(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, SR, true);
  v.setUint32(28, SR * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return `data:audio/wav;base64,${btoa(bin)}`;
}
