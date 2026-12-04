/** 공용 UI 위젯: 홀로 버튼, 화살표, 떠오르는 숫자, 파티클, 카드 상세 패널, 더미 열람 */
import { Container, FederatedPointerEvent, FillGradient, Graphics, Rectangle, Text } from 'pixi.js';
import gsap from 'gsap';
import type { CardDef } from '../engine/types';
import { glossaryFor } from '../engine/describe';
import { sound } from '../audio/sound';
import { CARD_H, CARD_W, CardView } from './cardView';
import { COLORS, FONT_BODY, FONT_NUM, FONT_TITLE, H, RARITY_COLORS, RARITY_NAMES, TEXT_RES, W } from './theme';

// ───────────────────────── 홀로 버튼 ─────────────────────────

export class HoloButton extends Container {
  private bg = new Graphics();
  private labelText: Text;
  private _enabled = true;
  private w: number;
  private h: number;
  private color: number;
  private hover = false;

  constructor(text: string, w: number, h: number, color: number = COLORS.cyan, onClick?: () => void, fontSize = 26) {
    super();
    this.w = w;
    this.h = h;
    this.color = color;
    this.labelText = new Text({ text, style: { fontFamily: FONT_TITLE, fontSize, fill: COLORS.white, letterSpacing: 2 }, resolution: TEXT_RES });
    this.labelText.anchor.set(0.5);
    this.addChild(this.bg, this.labelText);
    this.eventMode = 'static';
    this.cursor = 'pointer';
    this.hitArea = new Rectangle(-w / 2, -h / 2, w, h);
    this.on('pointerover', () => {
      if (!this._enabled) return;
      this.hover = true;
      sound.play('hover');
      gsap.to(this.scale, { x: 1.05, y: 1.05, duration: 0.15 });
      this.draw();
    });
    this.on('pointerout', () => {
      this.hover = false;
      gsap.to(this.scale, { x: 1, y: 1, duration: 0.15 });
      this.draw();
    });
    this.on('pointertap', (e: FederatedPointerEvent) => {
      if (e.button !== 0) return;
      if (!this._enabled) {
        sound.play('error');
        return;
      }
      sound.play('click');
      gsap.fromTo(this.scale, { x: 0.94, y: 0.94 }, { x: this.hover ? 1.05 : 1, y: this.hover ? 1.05 : 1, duration: 0.2, ease: 'back.out(3)' });
      onClick?.();
    });
    this.draw();
  }

  setText(t: string): void {
    this.labelText.text = t;
  }

  setColor(c: number): void {
    this.color = c;
    this.draw();
  }

  get enabled(): boolean {
    return this._enabled;
  }

  setEnabled(e: boolean): void {
    this._enabled = e;
    this.cursor = e ? 'pointer' : 'default';
    this.draw();
  }

  private draw(): void {
    const { w, h } = this;
    const g = this.bg;
    g.clear();
    const skew = 14;
    const pts = [-w / 2 + skew, -h / 2, w / 2, -h / 2, w / 2 - skew, h / 2, -w / 2, h / 2];
    const c = this._enabled ? this.color : 0x3a4466;
    const grad = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: this.hover ? 0x1c2c5c : 0x0f1838 },
        { offset: 1, color: 0x060a1a },
      ],
      textureSpace: 'local',
    });
    g.poly(pts).fill(grad);
    g.poly(pts).stroke({ width: 2.5, color: c, alpha: this._enabled ? 1 : 0.6 });
    if (this.hover && this._enabled) g.poly(pts).stroke({ width: 10, color: c, alpha: 0.18 });
    g.rect(-w / 2 + skew + 6, -h / 2 + 4, w * 0.35, 2).fill({ color: c, alpha: 0.7 });
    this.labelText.style.fill = this._enabled ? COLORS.white : 0x6a7699;
  }
}

// ───────────────────────── 홀로 패널 배경 ─────────────────────────

export function holoPanel(w: number, h: number, color: number = COLORS.panelEdge, alpha = 0.82): Graphics {
  const g = new Graphics();
  const cut = 16;
  const pts = [cut, 0, w, 0, w, h - cut, w - cut, h, 0, h, 0, cut];
  const grad = new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: { x: 1, y: 1 },
    colorStops: [
      { offset: 0, color: `rgba(16,26,64,${alpha})` },
      { offset: 1, color: `rgba(5,8,22,${alpha})` },
    ],
    textureSpace: 'local',
  });
  g.poly(pts).fill(grad);
  g.poly(pts).stroke({ width: 1.5, color, alpha: 0.9 });
  g.rect(cut + 4, 3, w * 0.3, 2).fill({ color, alpha: 0.8 });
  return g;
}

// ───────────────────────── 화살표 ─────────────────────────

export function drawArrow(
  g: Graphics,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: number,
  phase: number,
  opts: { width?: number; curve?: number; dashed?: boolean; alpha?: number } = {},
): void {
  const width = opts.width ?? 8;
  const alpha = opts.alpha ?? 1;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 10) return;
  const nx = -dy / len;
  const ny = dx / len;
  const curve = opts.curve ?? 0.18;
  const cx = (x0 + x1) / 2 + nx * len * curve;
  const cy = (y0 + y1) / 2 + ny * len * curve;
  const pt = (t: number) => {
    const u = 1 - t;
    return { x: u * u * x0 + 2 * u * t * cx + t * t * x1, y: u * u * y0 + 2 * u * t * cy + t * t * y1 };
  };
  const steps = Math.max(12, Math.floor(len / 14));
  const end = 1 - 26 / len;
  // 바깥 광채
  g.moveTo(x0, y0);
  for (let i = 1; i <= steps; i++) {
    const p = pt((i / steps) * end);
    g.lineTo(p.x, p.y);
  }
  g.stroke({ width: width + 10, color, alpha: 0.12 * alpha, cap: 'round' });
  // 흐르는 대시
  const segLen = 0.06;
  for (let t = ((phase % 1) + 1) % 1 * segLen * 2 - segLen * 2; t < end; t += segLen * 2) {
    const a = Math.max(0, t);
    const b = Math.min(end, t + segLen);
    if (b <= a) continue;
    const p0 = pt(a);
    g.moveTo(p0.x, p0.y);
    const sub = 4;
    for (let k = 1; k <= sub; k++) {
      const p = pt(a + ((b - a) * k) / sub);
      g.lineTo(p.x, p.y);
    }
    g.stroke({ width, color, alpha: 0.95 * alpha, cap: 'round' });
  }
  // 화살촉
  const tip = pt(1);
  const pre = pt(end);
  const ang = Math.atan2(tip.y - pre.y, tip.x - pre.x);
  const hs = 26;
  g.poly([
    tip.x,
    tip.y,
    tip.x - Math.cos(ang - 0.45) * hs,
    tip.y - Math.sin(ang - 0.45) * hs,
    tip.x - Math.cos(ang) * hs * 0.6,
    tip.y - Math.sin(ang) * hs * 0.6,
    tip.x - Math.cos(ang + 0.45) * hs,
    tip.y - Math.sin(ang + 0.45) * hs,
  ]).fill({ color, alpha });
}

// ───────────────────────── 떠오르는 텍스트 ─────────────────────────

export function floatText(layer: Container, x: number, y: number, text: string, color: number, size = 44, rise = 70, dur = 1.0): Promise<void> {
  const t = new Text({
    text,
    style: { fontFamily: FONT_NUM, fontSize: size, fontWeight: '900', fill: color, stroke: { color: 0x000000, width: 6 }, dropShadow: { color, blur: 12, distance: 0, alpha: 0.7 } },
    resolution: TEXT_RES,
  });
  t.anchor.set(0.5);
  t.position.set(x, y);
  t.scale.set(0.3);
  layer.addChild(t);
  return new Promise((resolve) => {
    const tl = gsap.timeline({
      onComplete: () => {
        t.destroy();
        resolve();
      },
    });
    tl.to(t.scale, { x: 1.15, y: 1.15, duration: 0.14, ease: 'back.out(3)' })
      .to(t.scale, { x: 1, y: 1, duration: 0.1 })
      .to(t, { y: y - rise, duration: dur, ease: 'power2.out' }, 0.05)
      .to(t, { alpha: 0, duration: 0.35 }, dur - 0.2);
  });
}

// ───────────────────────── 파티클 버스트 ─────────────────────────

export function burst(layer: Container, x: number, y: number, color: number, n = 24, speed = 260, size = 5): void {
  for (let i = 0; i < n; i++) {
    const p = new Graphics();
    const s = size * (0.4 + Math.random() * 0.8);
    if (Math.random() < 0.5) p.rect(-s / 2, -s / 2, s, s).fill({ color: Math.random() < 0.3 ? 0xffffff : color });
    else p.circle(0, 0, s / 2).fill({ color: Math.random() < 0.3 ? 0xffffff : color });
    p.position.set(x, y);
    p.rotation = Math.random() * Math.PI;
    layer.addChild(p);
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.3 + Math.random() * 0.9);
    gsap.to(p, {
      x: x + Math.cos(a) * v,
      y: y + Math.sin(a) * v,
      rotation: p.rotation + (Math.random() - 0.5) * 6,
      alpha: 0,
      duration: 0.5 + Math.random() * 0.5,
      ease: 'power2.out',
      onComplete: () => p.destroy(),
    });
  }
}

export function ring(layer: Container, x: number, y: number, color: number, r0 = 20, r1 = 160, dur = 0.5, width = 6): void {
  const g = new Graphics();
  g.position.set(x, y);
  layer.addChild(g);
  const o = { r: r0, a: 1 };
  gsap.to(o, {
    r: r1,
    a: 0,
    duration: dur,
    ease: 'power2.out',
    onUpdate: () => {
      g.clear();
      g.circle(0, 0, o.r).stroke({ width, color, alpha: o.a });
      g.circle(0, 0, o.r * 0.8).stroke({ width: width / 2, color, alpha: o.a * 0.5 });
    },
    onComplete: () => g.destroy(),
  });
}

// ───────────────────────── 카드 상세 패널 ─────────────────────────

export class InspectPanel extends Container {
  private cardHolder = new Container();
  private gloss = new Container();
  private currentId: string | null = null;

  constructor() {
    super();
    this.addChild(this.cardHolder, this.gloss);
    this.visible = false;
    this.eventMode = 'none';
  }

  show(def: CardDef | null, faceDownLabel?: string): void {
    if (!def) {
      this.visible = false;
      this.currentId = null;
      return;
    }
    this.visible = true;
    const key = def.id + (def.inscribed ? JSON.stringify(def.effects) : '');
    if (key === this.currentId) return;
    this.currentId = key;
    this.cardHolder.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.gloss.removeChildren().forEach((c) => c.destroy({ children: true }));
    const cv = new CardView(-1, def);
    cv.scale.set(1.25);
    cv.position.set(CARD_W * 0.625, CARD_H * 0.625);
    this.cardHolder.addChild(cv);
    let y = CARD_H * 1.25 + 14;
    const rar = new Text({
      text: `${RARITY_NAMES[def.rarity]}${faceDownLabel ? ` · ${faceDownLabel}` : ''}`,
      style: { fontFamily: FONT_BODY, fontSize: 15, fontWeight: '700', fill: RARITY_COLORS[def.rarity] },
      resolution: TEXT_RES,
    });
    rar.position.set(4, y);
    this.gloss.addChild(rar);
    y += 26;
    for (const g of glossaryFor(def)) {
      const box = new Container();
      const title = new Text({ text: g.name, style: { fontFamily: FONT_BODY, fontSize: 16, fontWeight: '900', fill: COLORS.gold }, resolution: TEXT_RES });
      const desc = new Text({
        text: g.desc,
        style: { fontFamily: FONT_BODY, fontSize: 14, lineHeight: 19, fill: 0xd0dcff, wordWrap: true, breakWords: true, wordWrapWidth: CARD_W * 1.25 - 24 },
        resolution: TEXT_RES,
      });
      desc.position.set(0, 22);
      const bh = desc.height + 34;
      const bg = holoPanel(CARD_W * 1.25, bh, COLORS.gold, 0.9);
      title.position.set(12, 6);
      desc.x = 12;
      box.addChild(bg, title, desc);
      box.position.set(0, y);
      this.gloss.addChild(box);
      y += bh + 8;
    }
    if (def.flavor && def.effects.length + (def.keywords?.length ?? 0) > 0) {
      const fl = new Text({
        text: `“${def.flavor}”`,
        style: { fontFamily: FONT_BODY, fontSize: 13, fontStyle: 'italic', lineHeight: 18, fill: 0x8f9cc4, wordWrap: true, breakWords: true, wordWrapWidth: CARD_W * 1.25 - 8 },
        resolution: TEXT_RES,
      });
      fl.position.set(4, y);
      this.gloss.addChild(fl);
    }
  }
}

// ───────────────────────── 더미 열람 오버레이 ─────────────────────────

export class PileViewer extends Container {
  private content = new Container();
  private scrollY = 0;
  private maxScroll = 0;
  onHoverCard: ((def: CardDef | null) => void) | null = null;

  constructor() {
    super();
    this.visible = false;
    this.eventMode = 'static';
  }

  open(title: string, cards: CardDef[], subtitle = ''): void {
    this.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.content = new Container();
    this.scrollY = 0;
    const dim = new Graphics().rect(0, 0, W, H).fill({ color: 0x01020a, alpha: 0.88 });
    dim.eventMode = 'static';
    dim.on('pointertap', () => this.close());
    this.addChild(dim);
    const t = new Text({ text: title, style: { fontFamily: FONT_TITLE, fontSize: 48, fill: COLORS.cyan, letterSpacing: 4 }, resolution: TEXT_RES });
    t.anchor.set(0.5, 0);
    t.position.set(W / 2, 34);
    const st = new Text({
      text: `${cards.length}장${subtitle ? ` · ${subtitle}` : ''}   (클릭 또는 ESC로 닫기 · 휠로 스크롤)`,
      style: { fontFamily: FONT_BODY, fontSize: 18, fill: COLORS.dim },
      resolution: TEXT_RES,
    });
    st.anchor.set(0.5, 0);
    st.position.set(W / 2, 96);
    this.addChild(t, st);
    const mask = new Graphics().rect(0, 140, W, H - 150).fill(0xffffff);
    this.addChild(this.content, mask);
    this.content.mask = mask;
    const cols = 7;
    const scale = 0.72;
    const cw = CARD_W * scale + 24;
    const ch = CARD_H * scale + 24;
    const x0 = W / 2 - ((cols - 1) * cw) / 2;
    cards.forEach((def, i) => {
      const cv = new CardView(-1000 - i, def);
      cv.scale.set(scale);
      cv.position.set(x0 + (i % cols) * cw, 150 + ch / 2 + Math.floor(i / cols) * ch);
      cv.eventMode = 'static';
      cv.on('pointerover', () => {
        gsap.to(cv.scale, { x: scale * 1.08, y: scale * 1.08, duration: 0.12 });
        this.onHoverCard?.(def);
      });
      cv.on('pointerout', () => {
        gsap.to(cv.scale, { x: scale, y: scale, duration: 0.12 });
        this.onHoverCard?.(null);
      });
      this.content.addChild(cv);
    });
    if (cards.length === 0) {
      const e = new Text({ text: '비어 있음', style: { fontFamily: FONT_BODY, fontSize: 28, fill: COLORS.dim }, resolution: TEXT_RES });
      e.anchor.set(0.5);
      e.position.set(W / 2, H / 2);
      this.addChild(e);
    }
    const rows = Math.ceil(cards.length / cols);
    this.maxScroll = Math.max(0, rows * ch + 20 - (H - 150));
    this.on('wheel', this.onWheel);
    this.visible = true;
    this.alpha = 0;
    gsap.to(this, { alpha: 1, duration: 0.2 });
  }

  private onWheel = (e: { deltaY: number }) => {
    this.scrollY = Math.max(0, Math.min(this.maxScroll, this.scrollY + e.deltaY));
    this.content.y = -this.scrollY;
  };

  close(): void {
    if (!this.visible) return;
    this.off('wheel', this.onWheel);
    this.onHoverCard?.(null);
    gsap.to(this, {
      alpha: 0,
      duration: 0.15,
      onComplete: () => {
        this.visible = false;
        this.removeChildren().forEach((c) => c.destroy({ children: true }));
      },
    });
  }
}

/** 큰 숫자 텍스트 헬퍼 */
export function numText(text: string, size: number, color: number): Text {
  return new Text({ text, style: { fontFamily: FONT_NUM, fontSize: size, fontWeight: '900', fill: color }, resolution: TEXT_RES });
}
