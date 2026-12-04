/**
 * 시드 기반 결정론적 RNG (sfc32).
 * 같은 시드 → 같은 런. 시드는 사람이 공유하기 쉬운 8자리 코드(예: "K7Q2-M9XA")로 표현한다.
 */

const SEED_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 혼동되는 0/O/1/I 제외

function hashString(str: string): [number, number, number, number] {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

export interface RngState {
  a: number;
  b: number;
  c: number;
  d: number;
}

export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: string | RngState) {
    if (typeof seed === 'string') {
      const [a, b, c, d] = hashString(normalizeSeed(seed));
      this.a = a;
      this.b = b;
      this.c = c;
      this.d = d;
      for (let i = 0; i < 15; i++) this.nextU32();
    } else {
      this.a = seed.a;
      this.b = seed.b;
      this.c = seed.c;
      this.d = seed.d;
    }
  }

  /** 하위 스트림 파생: 맵/전투/보상 등 용도별로 독립된 RNG를 만들어 서로 간섭하지 않게 한다. */
  fork(label: string): Rng {
    const s = `${this.a.toString(36)}:${this.b.toString(36)}:${this.c.toString(36)}:${this.d.toString(36)}:${label}`;
    return new Rng(s);
  }

  getState(): RngState {
    return { a: this.a, b: this.b, c: this.c, d: this.d };
  }

  nextU32(): number {
    this.a >>>= 0;
    this.b >>>= 0;
    this.c >>>= 0;
    this.d >>>= 0;
    let t = (this.a + this.b) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.d = (this.d + 1) | 0;
    t = (t + this.d) | 0;
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** [0, 1) */
  next(): number {
    return this.nextU32() / 4294967296;
  }

  /** [min, max] 정수 */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(arr: readonly T[]): T {
    if (arr.length === 0) throw new Error('Rng.pick: empty array');
    return arr[Math.floor(this.next() * arr.length)];
  }

  weighted<T>(items: readonly T[], weight: (t: T) => number): T {
    let total = 0;
    for (const it of items) total += Math.max(0, weight(it));
    if (total <= 0) return this.pick(items);
    let r = this.next() * total;
    for (const it of items) {
      r -= Math.max(0, weight(it));
      if (r < 0) return it;
    }
    return items[items.length - 1];
  }

  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }
}

export function normalizeSeed(seed: string): string {
  return seed.trim().toUpperCase().replace(/[^0-9A-Z]/g, '');
}

/** 공유용 시드 코드 생성 (XXXX-XXXX) */
export function generateSeedCode(entropy: number = Date.now() ^ Math.floor(Math.random() * 0xffffffff)): string {
  const r = new Rng(String(entropy));
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += SEED_ALPHABET[r.int(0, SEED_ALPHABET.length - 1)];
    if (i === 3) out += '-';
  }
  return out;
}

export function formatSeed(seed: string): string {
  const n = normalizeSeed(seed);
  if (n.length === 8) return `${n.slice(0, 4)}-${n.slice(4)}`;
  return n;
}
