/**
 * 절차적 카드 일러스트. 속성/종족/카드 종류에 따라 배경·문양·실루엣·파티클을 벡터로 그려
 * 텍스처로 굽는다(카드 id별 캐시). 매니페스트에 이미지가 있으면 그것을 우선 사용한다.
 * 마일스톤 3에서 각인 카드의 실시간 일러스트 생성에도 같은 모듈을 쓴다.
 */
import { Container, FillGradient, Graphics, Rectangle, Text, type Renderer, Texture } from 'pixi.js';
import { Rng } from '../core/rng';
import { overrideTexture } from '../core/assets';
import { ATTRIBUTES } from '../data/attributes';
import type { CardDef, Tribe } from '../engine/types';
import { COLORS, FONT_TITLE } from './theme';

export const ART_W = 212;
export const ART_H = 148;

let renderer: Renderer | null = null;
const cache = new Map<string, Texture>();

export function initCardArt(r: Renderer): void {
  renderer = r;
}

function lerpColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
}

function artPalette(def: CardDef): { main: number; glow: number; deep: number } {
  if (def.kind === 'spell') return { main: COLORS.spell, glow: 0xa8fff0, deep: 0x04201c };
  if (def.kind === 'trap') return { main: COLORS.trap, glow: 0xffb3d6, deep: 0x22041a };
  const a = ATTRIBUTES[def.attribute ?? 'light'];
  return { main: a.color, glow: a.glow, deep: lerpColor(a.color, 0x02030a, 0.88) };
}

function drawBackground(g: Graphics, rng: Rng, pal: { main: number; glow: number; deep: number }): void {
  const lin = new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: { x: 0.3, y: 1 },
    colorStops: [
      { offset: 0, color: lerpColor(pal.deep, pal.main, 0.25) },
      { offset: 0.6, color: pal.deep },
      { offset: 1, color: 0x020309 },
    ],
    textureSpace: 'local',
  });
  g.rect(0, 0, ART_W, ART_H).fill(lin);
  const rad = new FillGradient({
    type: 'radial',
    center: { x: 0.5, y: 0.45 },
    innerRadius: 0,
    outerCenter: { x: 0.5, y: 0.45 },
    outerRadius: 0.55,
    colorStops: [
      { offset: 0, color: `rgba(${(pal.glow >> 16) & 255},${(pal.glow >> 8) & 255},${pal.glow & 255},0.55)` },
      { offset: 1, color: 'rgba(0,0,0,0)' },
    ],
    textureSpace: 'local',
  });
  g.rect(0, 0, ART_W, ART_H).fill(rad);
  // 회로 패턴
  for (let i = 0; i < 14; i++) {
    let x = rng.int(0, ART_W);
    let y = rng.int(0, ART_H);
    g.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      if (rng.chance(0.5)) x += rng.int(-40, 40);
      else y += rng.int(-30, 30);
      g.lineTo(x, y);
    }
    g.stroke({ width: 1, color: pal.main, alpha: 0.22 });
    g.circle(x, y, 1.8).fill({ color: pal.glow, alpha: 0.5 });
  }
  // 수평 스캔라인
  for (let y = 0; y < ART_H; y += 4) g.rect(0, y, ART_W, 1).fill({ color: 0x000000, alpha: 0.12 });
}

function runeRing(g: Graphics, cx: number, cy: number, r: number, color: number, rng: Rng, alpha = 0.6): void {
  g.circle(cx, cy, r).stroke({ width: 1.5, color, alpha });
  g.circle(cx, cy, r - 7).stroke({ width: 1, color, alpha: alpha * 0.6 });
  const n = 18;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = cx + Math.cos(a) * (r - 3.5);
    const y = cy + Math.sin(a) * (r - 3.5);
    const k = rng.int(0, 3);
    if (k === 0) g.rect(x - 1.5, y - 1.5, 3, 3).fill({ color, alpha });
    else if (k === 1) g.moveTo(x - 2, y).lineTo(x + 2, y).stroke({ width: 1, color, alpha });
    else g.circle(x, y, 1.2).fill({ color, alpha });
  }
}

function glowStroke(g: Graphics, color: number, base = 2): void {
  g.stroke({ width: base + 6, color, alpha: 0.12 });
}

/** 종족 실루엣. 좌표는 (cx, cy) 기준, 크기 s */
function silhouette(g: Graphics, tribe: Tribe, cx: number, cy: number, s: number, rim: number, rng: Rng): void {
  const dark = 0x05060d;
  const fill = { color: dark, alpha: 0.96 };
  const rimStroke = { width: 1.6, color: rim, alpha: 0.95 };
  const P = (pts: number[]) => pts.map((v, i) => (i % 2 === 0 ? cx + v * s : cy + v * s));
  switch (tribe) {
    case 'warrior': {
      // 망토 + 몸통 + 머리 + 검
      g.poly(P([-0.42, 0.62, -0.22, -0.05, 0.22, -0.05, 0.42, 0.62])).fill(fill).stroke(rimStroke);
      g.poly(P([-0.18, 0.0, -0.14, -0.28, 0.14, -0.28, 0.18, 0.0])).fill(fill).stroke(rimStroke);
      g.circle(cx, cy - 0.4 * s, 0.13 * s).fill(fill).stroke(rimStroke);
      g.poly(P([0.3, -0.75, 0.36, -0.75, 0.36, 0.1, 0.3, 0.1])).fill({ color: rim, alpha: 0.9 });
      g.poly(P([0.22, 0.08, 0.44, 0.08, 0.44, 0.13, 0.22, 0.13])).fill({ color: rim, alpha: 0.9 });
      g.poly(P([0.3, -0.75, 0.33, -0.88, 0.36, -0.75])).fill({ color: rim, alpha: 0.9 });
      // 방패
      g.poly(P([-0.46, -0.12, -0.24, -0.16, -0.22, 0.12, -0.35, 0.28, -0.48, 0.12])).fill(fill).stroke(rimStroke);
      break;
    }
    case 'machine': {
      // 톱니 + 몸체 + 단안
      const teeth = 10;
      const pts: number[] = [];
      for (let i = 0; i < teeth * 2; i++) {
        const a = (i / (teeth * 2)) * Math.PI * 2;
        const r = i % 2 === 0 ? 0.62 : 0.52;
        pts.push(Math.cos(a) * r, Math.sin(a) * r - 0.05);
      }
      g.poly(P(pts)).fill({ color: dark, alpha: 0.7 }).stroke({ width: 1, color: rim, alpha: 0.5 });
      g.roundRect(cx - 0.3 * s, cy - 0.35 * s, 0.6 * s, 0.62 * s, 0.08 * s).fill(fill).stroke(rimStroke);
      g.rect(cx - 0.42 * s, cy - 0.1 * s, 0.12 * s, 0.4 * s).fill(fill).stroke(rimStroke);
      g.rect(cx + 0.3 * s, cy - 0.1 * s, 0.12 * s, 0.4 * s).fill(fill).stroke(rimStroke);
      g.circle(cx, cy - 0.12 * s, 0.1 * s).fill({ color: rim, alpha: 1 });
      g.circle(cx, cy - 0.12 * s, 0.18 * s).fill({ color: rim, alpha: 0.18 });
      g.rect(cx - 0.18 * s, cy + 0.08 * s, 0.36 * s, 0.03 * s).fill({ color: rim, alpha: 0.7 });
      break;
    }
    case 'spellcaster': {
      g.poly(P([-0.38, 0.62, -0.16, -0.25, 0, -0.55, 0.16, -0.25, 0.38, 0.62])).fill(fill).stroke(rimStroke);
      g.poly(P([-0.1, -0.3, 0, -0.42, 0.1, -0.3, 0, -0.22])).fill({ color: rim, alpha: 0.35 });
      g.moveTo(cx + 0.42 * s, cy + 0.62 * s).lineTo(cx + 0.48 * s, cy - 0.5 * s).stroke({ width: 2.2, color: rim, alpha: 0.9 });
      g.circle(cx + 0.48 * s, cy - 0.58 * s, 0.09 * s).fill({ color: rim });
      g.circle(cx + 0.48 * s, cy - 0.58 * s, 0.2 * s).fill({ color: rim, alpha: 0.15 });
      break;
    }
    case 'dragon': {
      // 날개 두 장 + 몸통 + 목 + 머리
      g.poly(P([-0.05, -0.05, -0.75, -0.6, -0.55, -0.2, -0.85, -0.1, -0.5, 0.05, -0.7, 0.25, -0.1, 0.15])).fill(fill).stroke(rimStroke);
      g.poly(P([0.05, -0.05, 0.75, -0.6, 0.55, -0.2, 0.85, -0.1, 0.5, 0.05, 0.7, 0.25, 0.1, 0.15])).fill(fill).stroke(rimStroke);
      g.ellipse(cx, cy + 0.2 * s, 0.22 * s, 0.32 * s).fill(fill).stroke(rimStroke);
      g.poly(P([-0.06, -0.05, 0.06, -0.05, 0.1, -0.45, 0.0, -0.5])).fill(fill).stroke(rimStroke);
      g.poly(P([-0.06, -0.48, 0.2, -0.62, 0.12, -0.44, 0.02, -0.4])).fill(fill).stroke(rimStroke);
      g.circle(cx + 0.1 * s, cy - 0.53 * s, 0.025 * s).fill({ color: rim });
      g.poly(P([0.1, 0.45, 0.3, 0.7, 0.18, 0.48])).fill(fill).stroke(rimStroke);
      break;
    }
    case 'beast': {
      g.ellipse(cx, cy + 0.12 * s, 0.45 * s, 0.24 * s).fill(fill).stroke(rimStroke);
      g.poly(P([0.28, 0.0, 0.62, -0.28, 0.72, -0.12, 0.6, 0.05, 0.4, 0.15])).fill(fill).stroke(rimStroke);
      g.poly(P([0.58, -0.25, 0.6, -0.45, 0.66, -0.27])).fill(fill).stroke(rimStroke);
      g.circle(cx + 0.62 * s, cy - 0.15 * s, 0.025 * s).fill({ color: rim });
      for (const lx of [-0.32, -0.15, 0.15, 0.3]) g.rect(cx + lx * s, cy + 0.25 * s, 0.07 * s, 0.32 * s).fill(fill).stroke({ width: 1, color: rim, alpha: 0.6 });
      g.poly(P([-0.42, 0.05, -0.75, -0.2, -0.45, 0.15])).fill(fill).stroke(rimStroke);
      break;
    }
    case 'fiend': {
      g.poly(P([-0.05, -0.1, -0.7, -0.45, -0.55, 0.0, -0.75, 0.2, -0.15, 0.2])).fill({ color: dark, alpha: 0.8 }).stroke(rimStroke);
      g.poly(P([0.05, -0.1, 0.7, -0.45, 0.55, 0.0, 0.75, 0.2, 0.15, 0.2])).fill({ color: dark, alpha: 0.8 }).stroke(rimStroke);
      g.poly(P([-0.3, 0.62, -0.18, -0.15, 0.18, -0.15, 0.3, 0.62])).fill(fill).stroke(rimStroke);
      g.circle(cx, cy - 0.3 * s, 0.14 * s).fill(fill).stroke(rimStroke);
      g.poly(P([-0.1, -0.4, -0.24, -0.62, -0.06, -0.44])).fill(fill).stroke(rimStroke);
      g.poly(P([0.1, -0.4, 0.24, -0.62, 0.06, -0.44])).fill(fill).stroke(rimStroke);
      g.circle(cx - 0.05 * s, cy - 0.31 * s, 0.022 * s).fill({ color: rim });
      g.circle(cx + 0.05 * s, cy - 0.31 * s, 0.022 * s).fill({ color: rim });
      break;
    }
    case 'fairy': {
      g.ellipse(cx, cy - 0.62 * s, 0.16 * s, 0.04 * s).stroke({ width: 2, color: rim });
      for (const sx of [-1, 1]) {
        g.ellipse(cx + sx * 0.38 * s, cy - 0.22 * s, 0.32 * s, 0.14 * s).fill({ color: rim, alpha: 0.18 }).stroke({ width: 1, color: rim, alpha: 0.7 });
        g.ellipse(cx + sx * 0.32 * s, cy + 0.05 * s, 0.24 * s, 0.1 * s).fill({ color: rim, alpha: 0.14 }).stroke({ width: 1, color: rim, alpha: 0.6 });
      }
      g.poly(P([-0.2, 0.62, -0.1, -0.2, 0.1, -0.2, 0.2, 0.62])).fill(fill).stroke(rimStroke);
      g.circle(cx, cy - 0.38 * s, 0.12 * s).fill(fill).stroke(rimStroke);
      break;
    }
    case 'undead': {
      g.ellipse(cx, cy - 0.15 * s, 0.32 * s, 0.36 * s).fill(fill).stroke(rimStroke);
      g.rect(cx - 0.16 * s, cy + 0.15 * s, 0.32 * s, 0.18 * s).fill(fill).stroke(rimStroke);
      g.ellipse(cx - 0.12 * s, cy - 0.15 * s, 0.08 * s, 0.1 * s).fill({ color: rim, alpha: 0.9 });
      g.ellipse(cx + 0.12 * s, cy - 0.15 * s, 0.08 * s, 0.1 * s).fill({ color: rim, alpha: 0.9 });
      for (let i = -2; i <= 2; i++) g.rect(cx + i * 0.06 * s - 0.015 * s, cy + 0.17 * s, 0.03 * s, 0.12 * s).fill({ color: rim, alpha: 0.6 });
      break;
    }
    case 'elemental': {
      for (let k = 0; k < 3; k++) {
        const pts: number[] = [];
        const r0 = 0.5 - k * 0.13;
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          const r = r0 * (0.75 + 0.25 * Math.sin(a * 3 + k + rng.next()));
          pts.push(Math.cos(a) * r, Math.sin(a) * r * 1.1 - 0.05);
        }
        g.poly(P(pts)).fill({ color: k === 2 ? rim : dark, alpha: k === 2 ? 0.5 : 0.85 }).stroke({ width: 1.2, color: rim, alpha: 0.8 - k * 0.2 });
      }
      g.circle(cx, cy - 0.05 * s, 0.07 * s).fill({ color: 0xffffff, alpha: 0.9 });
      break;
    }
    case 'construct': {
      g.rect(cx - 0.3 * s, cy - 0.2 * s, 0.6 * s, 0.5 * s).fill(fill).stroke(rimStroke);
      g.rect(cx - 0.16 * s, cy - 0.46 * s, 0.32 * s, 0.24 * s).fill(fill).stroke(rimStroke);
      g.rect(cx - 0.52 * s, cy - 0.18 * s, 0.2 * s, 0.5 * s).fill(fill).stroke(rimStroke);
      g.rect(cx + 0.32 * s, cy - 0.18 * s, 0.2 * s, 0.5 * s).fill(fill).stroke(rimStroke);
      g.rect(cx - 0.26 * s, cy + 0.3 * s, 0.18 * s, 0.32 * s).fill(fill).stroke(rimStroke);
      g.rect(cx + 0.08 * s, cy + 0.3 * s, 0.18 * s, 0.32 * s).fill(fill).stroke(rimStroke);
      g.rect(cx - 0.1 * s, cy - 0.38 * s, 0.2 * s, 0.04 * s).fill({ color: rim });
      for (let i = 0; i < 4; i++) g.moveTo(cx - 0.25 * s + i * 0.15 * s, cy - 0.15 * s).lineTo(cx - 0.2 * s + i * 0.12 * s, cy + 0.25 * s).stroke({ width: 1, color: rim, alpha: 0.5 });
      break;
    }
  }
}

function spellSigil(g: Graphics, cx: number, cy: number, r: number, color: number, rng: Rng): void {
  const points = rng.pick([5, 6, 7, 8]);
  const step = rng.pick([2, 3]);
  const verts: [number, number][] = [];
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2 - Math.PI / 2;
    verts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  g.moveTo(verts[0][0], verts[0][1]);
  for (let i = 1; i <= points; i++) {
    const v = verts[(i * step) % points];
    g.lineTo(v[0], v[1]);
  }
  g.stroke({ width: 2, color, alpha: 0.95 });
  glowStroke(g, color);
  g.circle(cx, cy, r * 0.32).fill({ color, alpha: 0.25 }).stroke({ width: 1.5, color });
  g.circle(cx, cy, r * 0.12).fill({ color: 0xffffff, alpha: 0.95 });
  for (const [x, y] of verts) g.circle(x, y, 3).fill({ color: 0xffffff, alpha: 0.9 });
}

function trapMark(g: Graphics, cx: number, cy: number, r: number, color: number, rng: Rng): void {
  // 갈라진 균열 + 발톱
  for (let k = 0; k < 3; k++) {
    const off = (k - 1) * r * 0.42;
    g.moveTo(cx + off - r * 0.3, cy - r * 0.8);
    let x = cx + off - r * 0.3;
    let y = cy - r * 0.8;
    for (let i = 0; i < 5; i++) {
      x += r * 0.12 + rng.next() * r * 0.06;
      y += r * 0.32;
      g.lineTo(x + (i % 2 === 0 ? -6 : 6), y);
    }
    g.stroke({ width: 3, color, alpha: 0.95 });
    glowStroke(g, color, 3);
  }
  g.rect(cx - r, cy - 2, r * 2, 4).fill({ color, alpha: 0.35 });
  g.poly([cx - r * 0.9, cy + r * 0.9, cx, cy + r * 0.55, cx + r * 0.9, cy + r * 0.9]).stroke({ width: 1.5, color, alpha: 0.7 });
}

function particles(g: Graphics, rng: Rng, color: number, n = 26): void {
  for (let i = 0; i < n; i++) {
    const x = rng.next() * ART_W;
    const y = rng.next() * ART_H;
    const r = rng.next() * 1.8 + 0.4;
    g.circle(x, y, r).fill({ color: rng.chance(0.3) ? 0xffffff : color, alpha: 0.35 + rng.next() * 0.5 });
  }
}

/**
 * 각인 카드 효과 문양. 효과 모듈의 모티프마다 고유한 도형을 일러스트 위에 겹친다.
 * strength: 첫 모티프 1, 이후 점점 옅게.
 */
function motifOverlay(g: Graphics, motif: string, cx: number, cy: number, color: number, rng: Rng, strength: number): void {
  const a = (v: number) => Math.min(1, v * strength);
  switch (motif) {
    case 'blast': {
      // 위로 튀는 불꽃 파편
      for (let i = 0; i < 9; i++) {
        const ang = -Math.PI / 2 + (rng.next() - 0.5) * 2.2;
        const d = 34 + rng.next() * 34;
        const x = cx + Math.cos(ang) * d;
        const y = cy + Math.sin(ang) * d;
        const len = 8 + rng.next() * 10;
        const nx = Math.cos(ang);
        const ny = Math.sin(ang);
        g.poly([x - ny * 3, y + nx * 3, x + nx * len, y + ny * len, x + ny * 3, y - nx * 3]).fill({ color: 0xffb060, alpha: a(0.75) });
        g.poly([x - ny * 1.4, y + nx * 1.4, x + nx * len * 0.7, y + ny * len * 0.7, x + ny * 1.4, y - nx * 1.4]).fill({ color: 0xfff2c0, alpha: a(0.9) });
      }
      break;
    }
    case 'heal': {
      // 머리 위 후광 + 십자 광점
      g.ellipse(cx, cy - 52, 30, 7).stroke({ width: 2.5, color: 0xfff4c8, alpha: a(0.85) });
      g.ellipse(cx, cy - 52, 30, 7).stroke({ width: 8, color: 0xfff4c8, alpha: a(0.15) });
      for (let i = 0; i < 5; i++) {
        const x = 20 + rng.next() * (ART_W - 40);
        const y = 20 + rng.next() * (ART_H - 40);
        g.rect(x - 1, y - 5, 2, 10).fill({ color: 0xd8ffe0, alpha: a(0.8) });
        g.rect(x - 5, y - 1, 10, 2).fill({ color: 0xd8ffe0, alpha: a(0.8) });
      }
      break;
    }
    case 'knowledge': {
      // 떠다니는 책장
      for (let i = 0; i < 4; i++) {
        const x = 18 + rng.next() * (ART_W - 46);
        const y = 14 + rng.next() * (ART_H - 46);
        const rot = (rng.next() - 0.5) * 0.8;
        const c = Math.cos(rot);
        const sn = Math.sin(rot);
        const local: [number, number][] = [[0, 0], [18, 0], [18, 24], [0, 24]];
        const pts = local.flatMap(([px, py]) => [x + px * c - py * sn, y + px * sn + py * c]);
        g.poly(pts).fill({ color: 0xf4ecd8, alpha: a(0.22) }).stroke({ width: 1, color: 0xf4ecd8, alpha: a(0.7) });
        for (let l = 0; l < 4; l++) {
          const ly = 5 + l * 5;
          g.moveTo(x + 3 * c - ly * sn, y + 3 * sn + ly * c).lineTo(x + 15 * c - ly * sn, y + 15 * sn + ly * c);
        }
        g.stroke({ width: 0.8, color: color, alpha: a(0.7) });
      }
      break;
    }
    case 'shatter': {
      // 중심에서 퍼지는 균열
      for (let i = 0; i < 6; i++) {
        let ang = (i / 6) * Math.PI * 2 + rng.next() * 0.5;
        let x = cx;
        let y = cy;
        g.moveTo(x, y);
        for (let k = 0; k < 5; k++) {
          ang += (rng.next() - 0.5) * 0.7;
          x += Math.cos(ang) * (10 + rng.next() * 8);
          y += Math.sin(ang) * (10 + rng.next() * 8);
          g.lineTo(x, y);
        }
      }
      g.stroke({ width: 1.4, color: 0xffffff, alpha: a(0.7) });
      break;
    }
    case 'power': {
      // 상승 쉐브론
      for (let i = 0; i < 3; i++) {
        const y = cy + 40 - i * 16;
        g.poly([cx - 70, y + 8, cx - 58, y, cx - 46, y + 8, cx - 46, y + 13, cx - 58, y + 5, cx - 70, y + 13]).fill({ color: 0xffd27a, alpha: a(0.85 - i * 0.2) });
        g.poly([cx + 46, y + 8, cx + 58, y, cx + 70, y + 8, cx + 70, y + 13, cx + 58, y + 5, cx + 46, y + 13]).fill({ color: 0xffd27a, alpha: a(0.85 - i * 0.2) });
      }
      break;
    }
    case 'guard': {
      // 육각 방벽
      const pts: number[] = [];
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
        pts.push(cx + Math.cos(ang) * 62, cy + Math.sin(ang) * 62);
      }
      g.poly(pts).fill({ color: 0x8fd8ff, alpha: a(0.08) }).stroke({ width: 2, color: 0x9fe0ff, alpha: a(0.8) });
      for (let i = 0; i < 6; i++) g.moveTo(cx, cy).lineTo(pts[i * 2], pts[i * 2 + 1]);
      g.stroke({ width: 0.8, color: 0x9fe0ff, alpha: a(0.25) });
      break;
    }
    case 'chain': {
      // 대각선 사슬
      for (let i = 0; i < 9; i++) {
        const x = 8 + i * 24;
        const y = 12 + i * 15;
        g.ellipse(x, y, 9, 5).stroke({ width: 2.4, color: 0xc8ccd8, alpha: a(0.8) });
      }
      break;
    }
    case 'eye': {
      // 위에서 내려다보는 눈
      const ey = 26;
      g.moveTo(cx - 30, ey).quadraticCurveTo(cx, ey - 18, cx + 30, ey).quadraticCurveTo(cx, ey + 18, cx - 30, ey);
      g.fill({ color: 0x000000, alpha: a(0.5) }).stroke({ width: 1.6, color, alpha: a(0.95) });
      g.circle(cx, ey, 7).fill({ color, alpha: a(0.9) });
      g.circle(cx, ey, 3).fill({ color: 0x000000, alpha: a(1) });
      for (let i = 0; i < 7; i++) {
        const ang = Math.PI + (i / 6) * Math.PI;
        g.moveTo(cx + Math.cos(ang) * 36, ey + Math.sin(ang) * 18).lineTo(cx + Math.cos(ang) * 46, ey + Math.sin(ang) * 24);
      }
      g.stroke({ width: 1, color, alpha: a(0.6) });
      break;
    }
    case 'void': {
      // 소용돌이
      for (let arm = 0; arm < 3; arm++) {
        const off = (arm / 3) * Math.PI * 2;
        g.moveTo(cx, cy);
        for (let t = 0; t <= 1; t += 0.04) {
          const ang = off + t * Math.PI * 3;
          g.lineTo(cx + Math.cos(ang) * t * 70, cy + Math.sin(ang) * t * 50);
        }
      }
      g.stroke({ width: 1.6, color: 0xb070ff, alpha: a(0.6) });
      g.circle(cx, cy, 10).fill({ color: 0x000000, alpha: a(0.7) });
      break;
    }
    case 'clone': {
      // 어긋난 잔상 테두리
      for (let i = 1; i <= 2; i++) {
        g.roundRect(cx - 44 + i * 9, cy - 54 - i * 4, 70, 100, 8).stroke({ width: 1.4, color, alpha: a(0.55 / i) });
        g.roundRect(cx - 26 - i * 9, cy - 46 + i * 4, 70, 100, 8).stroke({ width: 1.4, color, alpha: a(0.55 / i) });
      }
      break;
    }
    case 'rise': {
      // 하늘에서 내리꽂는 빛기둥
      for (let i = 0; i < 4; i++) {
        const x = 24 + rng.next() * (ART_W - 48);
        const w = 4 + rng.next() * 10;
        g.poly([x - w * 0.3, 0, x + w * 0.3, 0, x + w, ART_H, x - w, ART_H]).fill({ color: 0xfff6d8, alpha: a(0.14) });
      }
      break;
    }
    case 'drain': {
      // 떠오르는 핏방울
      for (let i = 0; i < 7; i++) {
        const x = 16 + rng.next() * (ART_W - 32);
        const y = 30 + rng.next() * (ART_H - 40);
        const r = 2.5 + rng.next() * 3;
        g.circle(x, y, r).fill({ color: 0xd03040, alpha: a(0.85) });
        g.poly([x - r * 0.8, y - r * 0.5, x, y - r * 2.6, x + r * 0.8, y - r * 0.5]).fill({ color: 0xd03040, alpha: a(0.85) });
      }
      break;
    }
    case 'cycle': {
      // 순환 화살표
      const R = 66;
      for (let k = 0; k < 2; k++) {
        const s0 = k * Math.PI + 0.3;
        const s1 = s0 + Math.PI - 0.6;
        g.arc(cx, cy, R, s0, s1).stroke({ width: 2.2, color, alpha: a(0.8) });
        const hx = cx + Math.cos(s1) * R;
        const hy = cy + Math.sin(s1) * R;
        const tx = -Math.sin(s1);
        const ty = Math.cos(s1);
        g.poly([hx + tx * 8, hy + ty * 8, hx + Math.cos(s1) * 5, hy + Math.sin(s1) * 5, hx - Math.cos(s1) * 5, hy - Math.sin(s1) * 5]).fill({ color, alpha: a(0.9) });
      }
      break;
    }
    case 'storm': {
      // 번개
      for (let b = 0; b < 2; b++) {
        let x = 30 + rng.next() * (ART_W - 60);
        let y = 0;
        g.moveTo(x, y);
        while (y < ART_H * 0.75) {
          x += (rng.next() - 0.5) * 26;
          y += 10 + rng.next() * 12;
          g.lineTo(x, y);
        }
        g.stroke({ width: 2, color: 0xe8f0ff, alpha: a(0.9) });
      }
      break;
    }
    default:
      break;
  }
}

/** 대가의 흔적: 붉은 균열 혈관 + 테두리 물듦 */
function curseVeins(g: Graphics, curse: number, rng: Rng): void {
  if (curse <= 0) return;
  const n = 2 + curse * 2;
  for (let i = 0; i < n; i++) {
    const fromLeft = rng.chance(0.5);
    let x = fromLeft ? 0 : ART_W;
    let y = rng.next() * ART_H;
    let ang = fromLeft ? 0 : Math.PI;
    g.moveTo(x, y);
    const steps = 4 + curse * 2;
    for (let k = 0; k < steps; k++) {
      ang += (rng.next() - 0.5) * 1.1;
      x += Math.cos(ang) * 9;
      y += Math.sin(ang) * 9;
      g.lineTo(x, y);
    }
  }
  g.stroke({ width: 1.2, color: 0xff2a3a, alpha: 0.4 + curse * 0.15 });
  g.rect(0, 0, ART_W, ART_H).stroke({ width: 6 + curse * 4, color: 0x700010, alpha: 0.18 + curse * 0.1 });
}

/** 카드 일러스트 텍스처 (캐시) */
export function getCardArt(def: CardDef): Texture {
  const key = def.art ?? def.id;
  const over = overrideTexture('cards', key);
  if (over) return over;
  // 각인 카드는 시각 요소만으로 키를 만든다 (편집 중 텍스처가 무한히 늘지 않게)
  const insc = def.inscription;
  const cacheKey = def.inscribed
    ? `insc|${def.kind}|${def.spellType ?? ''}|${def.trapType ?? ''}|${def.attribute ?? ''}|${def.tribe ?? ''}|${insc?.motifs.join(',') ?? ''}|${insc?.curse ?? 0}`
    : key;
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  if (!renderer) return Texture.WHITE;
  const rng = new Rng(`art:${cacheKey}`);
  const pal = artPalette(def);
  const root = new Container();
  const g = new Graphics();
  root.addChild(g);
  drawBackground(g, rng, pal);
  const cx = ART_W / 2;
  const cy = ART_H / 2 + 4;
  runeRing(g, cx, cy, 58, pal.glow, rng, 0.45);
  if (def.kind === 'monster') {
    const fg = new Graphics();
    // 바닥 광원
    fg.ellipse(cx, cy + 56, 70, 10).fill({ color: pal.main, alpha: 0.35 });
    silhouette(fg, def.tribe ?? 'warrior', cx, cy + 6, 88, pal.glow, rng);
    root.addChild(fg);
    const glyph = new Text({
      text: ATTRIBUTES[def.attribute ?? 'light'].glyph,
      style: { fontFamily: FONT_TITLE, fontSize: 28, fill: pal.glow },
      resolution: 2,
    });
    glyph.alpha = 0.55;
    glyph.position.set(8, 4);
    root.addChild(glyph);
  } else if (def.kind === 'spell') {
    const fg = new Graphics();
    spellSigil(fg, cx, cy, 46, pal.glow, rng);
    root.addChild(fg);
  } else {
    const fg = new Graphics();
    trapMark(fg, cx, cy, 44, pal.glow, rng);
    root.addChild(fg);
  }
  if (insc) {
    const mg = new Graphics();
    insc.motifs.slice(0, 3).forEach((m, i) => motifOverlay(mg, m, cx, cy, pal.glow, rng, 1 - i * 0.25));
    curseVeins(mg, insc.curse, rng);
    root.addChild(mg);
  }
  const pg = new Graphics();
  particles(pg, rng, pal.glow);
  // 비네트
  pg.rect(0, 0, ART_W, ART_H).stroke({ width: 10, color: 0x000000, alpha: 0.35 });
  root.addChild(pg);
  const tex = renderer.generateTexture({ target: root, frame: new Rectangle(0, 0, ART_W, ART_H), resolution: 2 });
  root.destroy({ children: true });
  cache.set(cacheKey, tex);
  return tex;
}

/** 카드 뒷면 텍스처 */
let backTex: Texture | null = null;
export function getCardBack(): Texture {
  if (backTex) return backTex;
  if (!renderer) return Texture.WHITE;
  const w = 240, h = 336;
  const root = new Container();
  const g = new Graphics();
  const grad = new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: { x: 1, y: 1 },
    colorStops: [
      { offset: 0, color: 0x101a40 },
      { offset: 0.5, color: 0x060a1c },
      { offset: 1, color: 0x14082a },
    ],
    textureSpace: 'local',
  });
  g.roundRect(0, 0, w, h, 14).fill(grad);
  g.roundRect(8, 8, w - 16, h - 16, 10).stroke({ width: 2, color: COLORS.cyan, alpha: 0.6 });
  const rng = new Rng('cardback');
  for (let i = 0; i < 22; i++) {
    let x = rng.int(14, w - 14);
    let y = rng.int(14, h - 14);
    g.moveTo(x, y);
    for (let s = 0; s < 3; s++) {
      if (rng.chance(0.5)) x = Math.max(14, Math.min(w - 14, x + rng.int(-30, 30)));
      else y = Math.max(14, Math.min(h - 14, y + rng.int(-30, 30)));
      g.lineTo(x, y);
    }
    g.stroke({ width: 1, color: COLORS.cyan, alpha: 0.18 });
  }
  runeRing(g, w / 2, h / 2, 74, COLORS.gold, rng, 0.8);
  runeRing(g, w / 2, h / 2, 52, COLORS.magenta, rng, 0.6);
  g.poly([w / 2, h / 2 - 36, w / 2 + 26, h / 2, w / 2, h / 2 + 36, w / 2 - 26, h / 2]).fill({ color: 0xffffff, alpha: 0.9 });
  g.poly([w / 2, h / 2 - 24, w / 2 + 16, h / 2, w / 2, h / 2 + 24, w / 2 - 16, h / 2]).fill({ color: 0x0a1030 });
  root.addChild(g);
  const t = new Text({ text: 'BLANK DUEL', style: { fontFamily: 'Orbitron', fontSize: 16, fontWeight: '900', fill: COLORS.gold, letterSpacing: 4 }, resolution: 2 });
  t.anchor.set(0.5);
  t.position.set(w / 2, h - 34);
  root.addChild(t);
  backTex = renderer.generateTexture({ target: root, frame: new Rectangle(0, 0, w, h), resolution: 2 });
  root.destroy({ children: true });
  return backTex;
}
