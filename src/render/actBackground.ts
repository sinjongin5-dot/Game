/**
 * 막별 전투 배경 (패럴랙스). 전부 절차적 벡터 드로잉이며, 매니페스트 backgrounds.act1~4 에
 * 이미지가 있으면 맨 뒤 레이어를 그 이미지로 교체한다.
 *
 *  1막: 네오 아르카 빌딩숲   2막: 바벨 아크 내부 기계 회랑
 *  3막: 고대 유적 상층       4막: 백지의 공간
 *
 * 레이어마다 깊이(depth)가 있어 시간에 따른 흐름과 포인터 위치에 따라 서로 다른 속도로 움직인다.
 */
import { Container, FillGradient, Graphics, Sprite } from 'pixi.js';
import { overrideTexture } from '../core/assets';
import { H, W } from './theme';

interface Layer {
  node: Container;
  depth: number; // 0 = 고정, 1 = 가장 가까움
  driftX: number; // 초당 px (루프 폭 = 2W)
  loop: boolean;
  baseX: number;
  baseY: number;
}

/** 시드 고정 의사난수 (배경은 런 RNG와 무관하게 항상 같은 모양) */
function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function vgrad(stops: [number, number][]): FillGradient {
  return new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    colorStops: stops.map(([offset, color]) => ({ offset, color })),
    textureSpace: 'local',
  });
}

export function actForFloor(floor: number): number {
  // 런의 층 키: 막마다 16칸 (15층 + 보스)
  if (floor <= 16) return 1;
  if (floor <= 32) return 2;
  if (floor <= 48) return 3;
  return 4;
}

export const ACT_NAMES: Record<number, string> = {
  1: '네오 아르카 빌딩숲',
  2: '바벨 아크 — 기계 회랑',
  3: '고대 유적 상층',
  4: '백지의 공간',
};

export class ActBackground extends Container {
  private layers: Layer[] = [];
  private time = 0;
  private spinners: { g: Container; speed: number }[] = [];
  private blinkers: { g: Graphics; phase: number; speed: number }[] = [];
  private floaters: { g: Container; baseY: number; amp: number; speed: number; phase: number }[] = [];

  constructor(readonly act: number) {
    super();
    const override = overrideTexture('backgrounds', `act${act}`);
    if (override) {
      const sp = new Sprite(override);
      sp.width = W * 1.06;
      sp.height = H * 1.06;
      sp.position.set(-W * 0.03, -H * 0.03);
      this.add(sp, 0.02, 0, false);
    }
    if (act === 1) this.buildCity(!!override);
    else if (act === 2) this.buildCorridor(!!override);
    else if (act === 3) this.buildRuins(!!override);
    else this.buildBlank(!!override);
  }

  private add(node: Container, depth: number, driftX: number, loop: boolean): Layer {
    const l: Layer = { node, depth, driftX, loop, baseX: node.x, baseY: node.y };
    this.addChild(node);
    this.layers.push(l);
    return l;
  }

  // ───────────────────────── 1막: 빌딩숲 ─────────────────────────

  private buildCity(hasImage: boolean): void {
    if (!hasImage) {
      const sky = new Graphics();
      sky.rect(-40, -40, W + 80, H + 80).fill(vgrad([[0, 0x050818], [0.45, 0x0d0f33], [0.62, 0x2a1043], [0.75, 0x120a26], [1, 0x04050d]]));
      // 홀로그램 달
      sky.circle(W * 0.78, H * 0.2, 90).fill({ color: 0xff3cac, alpha: 0.08 });
      sky.circle(W * 0.78, H * 0.2, 62).fill({ color: 0xff7ad0, alpha: 0.12 }).stroke({ width: 2, color: 0xff7ad0, alpha: 0.4 });
      for (let i = 0; i < 6; i++) sky.rect(W * 0.78 - 64, H * 0.2 - 40 + i * 14, 128, 2).fill({ color: 0x0d0f33, alpha: 0.6 });
      this.add(sky, 0.01, 0, false);
    }
    // 빌딩 3겹: 멀수록 어둡고 느리게
    const specs = [
      { depth: 0.04, color: 0x0b0d26, hMin: 220, hMax: 420, y: H * 0.66, win: 0.05, drift: 4, seed: 11 },
      { depth: 0.09, color: 0x080a1d, hMin: 260, hMax: 520, y: H * 0.74, win: 0.09, drift: 9, seed: 23 },
      { depth: 0.16, color: 0x05060f, hMin: 300, hMax: 640, y: H * 0.86, win: 0.12, drift: 16, seed: 37 },
    ];
    for (const sp of specs) {
      const c = new Container();
      const rnd = prng(sp.seed);
      const g = new Graphics();
      const wins = new Graphics();
      // 폭 W 구간을 만들고 +W 위치에 똑같이 복제 → 흐름이 끊김 없이 반복된다
      let x = -60;
      while (x < W - 60) {
        const bw = 60 + rnd() * 120;
        const bh = sp.hMin + rnd() * (sp.hMax - sp.hMin);
        const top = sp.y - bh;
        const antenna = rnd() < 0.35 ? 40 + rnd() * 60 : 0;
        const roof = rnd() < 0.25 ? 30 + rnd() * 40 : 0;
        const windows: [number, number, number, number][] = [];
        for (let wy = top + 14; wy < sp.y + 60; wy += 16) {
          for (let wx = x + 8; wx < x + bw - 10; wx += 13) {
            if (rnd() < sp.win) windows.push([wx, wy, rnd() < 0.6 ? 0x3cf0ff : rnd() < 0.5 ? 0xff3cac : 0xffd84a, 0.25 + rnd() * 0.45]);
          }
        }
        const sign = rnd() < 0.18 ? { col: rnd() < 0.5 ? 0xff3cac : 0x3cf0ff, phase: rnd() * 6, speed: 0.6 + rnd() * 2 } : null;
        for (const dx of [0, W]) {
          const bx = x + dx;
          g.rect(bx, top, bw, bh + 400).fill({ color: sp.color });
          if (antenna) g.rect(bx + bw / 2 - 2, top - antenna, 4, antenna + 20).fill({ color: sp.color });
          if (roof) g.poly([bx, top, bx + bw / 2, top - roof, bx + bw, top]).fill({ color: sp.color });
          for (const [wx, wy, col, a] of windows) wins.rect(wx + dx, wy, 6, 8).fill({ color: col, alpha: a });
          if (sign) {
            const sg = new Graphics();
            sg.roundRect(bx + 10, top + 30, Math.max(20, bw - 20), 26, 4).stroke({ width: 2, color: sign.col, alpha: 0.9 }).fill({ color: sign.col, alpha: 0.12 });
            sg.blendMode = 'add';
            c.addChild(sg);
            this.blinkers.push({ g: sg, phase: sign.phase, speed: sign.speed });
          }
        }
        x += bw + 6 + rnd() * 20;
      }
      wins.blendMode = 'add';
      c.addChildAt(g, 0);
      c.addChildAt(wins, 1);
      this.add(c, sp.depth, sp.drift, true);
    }
    // 안개 띠
    const fog = new Graphics();
    for (let i = 0; i < 2; i++) fog.rect(i * W, H * 0.6, W, 220).fill(vgrad([[0, 0x2a1043], [1, 0x05060f]]));
    fog.alpha = 0.35;
    this.add(fog, 0.2, 22, true);
    // 비행 차량 불빛
    const cars = new Container();
    const rnd = prng(91);
    for (let i = 0; i < 6; i++) {
      const col = rnd() < 0.5 ? 0xffd84a : 0xff3cac;
      const x = rnd() * W;
      const y = H * (0.18 + rnd() * 0.3);
      for (const dx of [0, W]) {
        const g = new Graphics().rect(0, 0, 18, 3).fill({ color: col });
        g.position.set(x + dx, y);
        g.blendMode = 'add';
        cars.addChild(g);
      }
    }
    this.add(cars, 0.12, 70, true);
  }

  // ───────────────────────── 2막: 기계 회랑 ─────────────────────────

  private buildCorridor(hasImage: boolean): void {
    if (!hasImage) {
      const bg = new Graphics();
      bg.rect(-40, -40, W + 80, H + 80).fill(vgrad([[0, 0x07080c], [0.5, 0x141822], [1, 0x050608]]));
      this.add(bg, 0.01, 0, false);
    }
    // 원근 아치 (소실점 중앙)
    const arches = new Graphics();
    const cx = W / 2;
    const cy = H * 0.46;
    for (let i = 1; i <= 9; i++) {
      const k = i / 9;
      const hw = 80 + 1100 * k * k;
      const hh = 50 + 640 * k * k;
      arches.roundRect(cx - hw, cy - hh, hw * 2, hh * 2, 30 * k).stroke({ width: 3 + 10 * k, color: 0x1c2230, alpha: 0.9 });
      arches.roundRect(cx - hw, cy - hh, hw * 2, hh * 2, 30 * k).stroke({ width: 1.5, color: 0xffb347, alpha: 0.08 + 0.12 * k });
    }
    this.add(arches, 0.05, 0, false);
    // 파이프
    const pipes = new Graphics();
    for (let i = 0; i < 5; i++) {
      const y = 80 + i * 38;
      pipes.rect(-40, y, W + 80, 14).fill({ color: 0x1a1f2a }).stroke({ width: 1, color: 0x2c3444 });
      pipes.rect(-40, H - y - 14, W + 80, 14).fill({ color: 0x1a1f2a }).stroke({ width: 1, color: 0x2c3444 });
    }
    pipes.alpha = 0.7;
    this.add(pipes, 0.08, 0, false);
    // 톱니바퀴
    const gearLayer = new Container();
    const rnd = prng(7);
    for (let i = 0; i < 7; i++) {
      const r = 70 + rnd() * 140;
      const gear = this.gear(r, 10 + Math.floor(rnd() * 8), rnd() < 0.5 ? 0x232a38 : 0x2a2318);
      gear.position.set(rnd() < 0.5 ? rnd() * W * 0.25 : W - rnd() * W * 0.25, rnd() * H);
      gear.alpha = 0.75;
      gearLayer.addChild(gear);
      this.spinners.push({ g: gear, speed: (rnd() < 0.5 ? -1 : 1) * (0.05 + rnd() * 0.15) * (120 / r) });
    }
    this.add(gearLayer, 0.12, 0, false);
    // 경고등
    const lamps = new Container();
    for (let i = 0; i < 6; i++) {
      const g = new Graphics().circle(0, 0, 10).fill({ color: 0xffb347 });
      g.position.set(i < 3 ? 140 : W - 140, 260 + (i % 3) * 260);
      g.blendMode = 'add';
      lamps.addChild(g);
      this.blinkers.push({ g, phase: i * 1.3, speed: 1.6 });
    }
    this.add(lamps, 0.12, 0, false);
  }

  private gear(r: number, teeth: number, color: number): Container {
    const c = new Container();
    const g = new Graphics();
    const pts: number[] = [];
    for (let i = 0; i < teeth * 2; i++) {
      const a = (i / (teeth * 2)) * Math.PI * 2;
      const rr = i % 2 === 0 ? r : r * 0.84;
      const a2 = a + Math.PI / (teeth * 2);
      pts.push(Math.cos(a) * rr, Math.sin(a) * rr, Math.cos(a2) * rr, Math.sin(a2) * rr);
    }
    g.poly(pts).fill({ color }).stroke({ width: 2, color: 0x3a4458, alpha: 0.8 });
    g.circle(0, 0, r * 0.32).fill({ color: 0x0b0d12 }).stroke({ width: 2, color: 0x3a4458 });
    c.addChild(g);
    return c;
  }

  // ───────────────────────── 3막: 고대 유적 ─────────────────────────

  private buildRuins(hasImage: boolean): void {
    if (!hasImage) {
      const sky = new Graphics();
      sky.rect(-40, -40, W + 80, H + 80).fill(vgrad([[0, 0x061218], [0.45, 0x0d2a2e], [0.62, 0x3a2a16], [0.8, 0x0f0d0a], [1, 0x050504]]));
      this.add(sky, 0.01, 0, false);
    }
    // 먼 석주
    const far = new Graphics();
    const rnd = prng(57);
    for (let i = 0; i < 8; i++) {
      const x = rnd() * W;
      const w = 30 + rnd() * 50;
      const h = 200 + rnd() * 380;
      for (const dx of [0, W]) {
        far.rect(x + dx, H * 0.75 - h, w, h + 300).fill({ color: 0x14130f });
        far.rect(x + dx - 8, H * 0.75 - h, w + 16, 14).fill({ color: 0x1b1914 });
      }
    }
    this.add(far, 0.05, 6, true);
    // 떠 있는 유적 파편
    const floats = new Container();
    for (let i = 0; i < 9; i++) {
      const c = new Container();
      const g = new Graphics();
      const s = 40 + rnd() * 110;
      g.poly([-s, -s * 0.3, s * 0.7, -s * 0.45, s, s * 0.2, s * 0.2, s * 0.6, -s * 0.8, s * 0.4]).fill({ color: 0x1d1a14 }).stroke({ width: 2, color: 0xd9b25a, alpha: 0.25 });
      // 빛나는 문양
      const rune = new Graphics().circle(0, 0, s * 0.22).stroke({ width: 2, color: 0x5df2d6, alpha: 0.7 });
      rune.blendMode = 'add';
      c.addChild(g, rune);
      const y = 120 + rnd() * (H - 300);
      c.position.set(rnd() < 0.5 ? rnd() * W * 0.3 : W - rnd() * W * 0.3, y);
      floats.addChild(c);
      this.floaters.push({ g: c, baseY: y, amp: 8 + rnd() * 16, speed: 0.3 + rnd() * 0.5, phase: rnd() * 6 });
      this.blinkers.push({ g: rune, phase: rnd() * 6, speed: 0.5 + rnd() });
    }
    this.add(floats, 0.14, 0, false);
    // 부유 입자
    const motes = new Graphics();
    for (let i = 0; i < 45; i++) {
      const x = rnd() * W;
      const y = rnd() * H;
      const r = 1 + rnd() * 2.5;
      const col = rnd() < 0.5 ? 0xd9b25a : 0x5df2d6;
      const a = 0.2 + rnd() * 0.5;
      for (const dx of [0, W]) motes.circle(x + dx, y, r).fill({ color: col, alpha: a });
    }
    motes.blendMode = 'add';
    this.add(motes, 0.22, 12, true);
  }

  // ───────────────────────── 4막: 백지의 공간 ─────────────────────────

  private buildBlank(hasImage: boolean): void {
    if (!hasImage) {
      const bg = new Graphics();
      bg.rect(-40, -40, W + 80, H + 80).fill(vgrad([[0, 0x1b1e27], [0.5, 0x3a3f4d], [1, 0x14161d]]));
      // 종이 결
      const rnd = prng(3);
      for (let i = 0; i < 160; i++) bg.rect(rnd() * W, rnd() * H, 40 + rnd() * 160, 1).fill({ color: 0xffffff, alpha: 0.03 });
      this.add(bg, 0.01, 0, false);
    }
    // 떠다니는 백지 카드
    const cards = new Container();
    const rnd = prng(19);
    for (let i = 0; i < 14; i++) {
      const c = new Container();
      const s = 0.4 + rnd() * 0.9;
      const g = new Graphics().roundRect(-60 * s, -84 * s, 120 * s, 168 * s, 8 * s).fill({ color: 0xf2f0ea, alpha: 0.08 + rnd() * 0.08 }).stroke({ width: 1.5, color: 0xffffff, alpha: 0.25 });
      c.addChild(g);
      const y = rnd() * H;
      c.position.set(rnd() * W, y);
      c.rotation = (rnd() - 0.5) * 0.8;
      cards.addChild(c);
      this.floaters.push({ g: c, baseY: y, amp: 10 + rnd() * 20, speed: 0.2 + rnd() * 0.3, phase: rnd() * 6 });
      this.spinners.push({ g: c, speed: (rnd() - 0.5) * 0.04 });
    }
    this.add(cards, 0.1, 0, false);
    // 잉크 방울
    const ink = new Graphics();
    for (let i = 0; i < 15; i++) {
      const x = rnd() * W;
      const y = rnd() * H;
      const r = 2 + rnd() * 6;
      for (const dx of [0, W]) ink.circle(x + dx, y, r).fill({ color: 0x0a0b10, alpha: 0.5 });
    }
    this.add(ink, 0.18, 10, true);
  }

  /** dt: 초 / px, py: 포인터 위치 (-1..1) */
  update(dt: number, px: number, py: number): void {
    this.time += dt;
    for (const l of this.layers) {
      let x = l.baseX - px * 40 * l.depth * 4;
      if (l.loop) {
        const off = (this.time * l.driftX) % W;
        x -= off;
      }
      l.node.x = x;
      l.node.y = l.baseY - py * 24 * l.depth * 4;
    }
    for (const s of this.spinners) s.g.rotation += s.speed * dt;
    for (const b of this.blinkers) b.g.alpha = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(this.time * b.speed * 2 + b.phase));
    for (const f of this.floaters) f.g.y = f.baseY + Math.sin(this.time * f.speed + f.phase) * f.amp;
  }
}
