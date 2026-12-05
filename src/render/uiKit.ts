/**
 * 공방·도감 화면용 UI 부품: 작업대 배경, 토스트, 확인 대화상자, 칩 버튼, 스테퍼, 스크롤 목록.
 * 모두 1920×1080 가상 좌표계 기준.
 */
import { Container, FederatedPointerEvent, FederatedWheelEvent, FillGradient, Graphics, Rectangle, Text, type Ticker } from 'pixi.js';
import gsap from 'gsap';
import { sound } from '../audio/sound';
import { COLORS, FONT_BODY, FONT_NUM, FONT_TITLE, H, TEXT_RES, W } from './theme';
import { HoloButton, holoPanel } from './widgets';

// ───────────────────────── 작업대 배경 ─────────────────────────

/** 어두운 각인 작업대: 돌판 그라데이션 + 새김 홈 + 떠다니는 먼지 + 중앙 빛 웅덩이 */
export class WorkbenchBackground extends Container {
  private dust: { g: Graphics; vx: number; vy: number; phase: number }[] = [];
  private glow = new Graphics();
  private t = 0;

  constructor(private focusX = W / 2, focusY = H * 0.45, accent: number = COLORS.cyan) {
    super();
    const bg = new Graphics();
    bg.rect(0, 0, W, H).fill(
      new FillGradient({
        type: 'linear',
        start: { x: 0, y: 0 },
        end: { x: 0, y: 1 },
        colorStops: [
          { offset: 0, color: 0x020309 },
          { offset: 0.5, color: 0x080b1c },
          { offset: 1, color: 0x0d0a16 },
        ],
        textureSpace: 'local',
      }),
    );
    this.addChild(bg);
    // 작업대 상판 (원근 사다리꼴) + 나뭇결 같은 새김 홈
    const bench = new Graphics();
    const top = H * 0.62;
    bench.poly([W * 0.08, top, W * 0.92, top, W * 1.05, H, -W * 0.05, H]).fill({ color: 0x0b0d18 });
    for (let i = 0; i < 14; i++) {
      const y = top + (i / 14) ** 1.6 * (H - top);
      bench.moveTo(W * 0.08 - (y - top) * 0.25, y).lineTo(W * 0.92 + (y - top) * 0.25, y);
    }
    bench.stroke({ width: 1, color: 0x1a2040, alpha: 0.6 });
    bench.moveTo(W * 0.08, top).lineTo(W * 0.92, top).stroke({ width: 2, color: accent, alpha: 0.25 });
    this.addChild(bench);
    // 벽면의 희미한 각인 원
    const wall = new Graphics();
    for (let k = 0; k < 3; k++) wall.circle(focusX, focusY, 260 + k * 120).stroke({ width: 1, color: accent, alpha: 0.06 - k * 0.015 });
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      wall.moveTo(focusX + Math.cos(a) * 380, focusY + Math.sin(a) * 380).lineTo(focusX + Math.cos(a) * 400, focusY + Math.sin(a) * 400);
    }
    wall.stroke({ width: 2, color: accent, alpha: 0.08 });
    this.addChild(wall, this.glow);
    this.glow.blendMode = 'add';
    for (let i = 0; i < 46; i++) {
      const g = new Graphics();
      g.circle(0, 0, 0.8 + Math.random() * 1.8).fill({ color: Math.random() < 0.7 ? 0xffd9a0 : accent });
      g.position.set(Math.random() * W, Math.random() * H);
      g.alpha = 0.15 + Math.random() * 0.4;
      this.addChild(g);
      this.dust.push({ g, vx: (Math.random() - 0.5) * 0.15, vy: -0.05 - Math.random() * 0.2, phase: Math.random() * 10 });
    }
    // 비네트
    const vig = new Graphics();
    for (let k = 0; k < 8; k++) vig.rect(-k * 6, -k * 6, W + k * 12, H + k * 12).stroke({ width: 60, color: 0x000000, alpha: 0.08 });
    this.addChild(vig);
    this.eventMode = 'none';
    this.drawGlow();
  }

  private drawGlow(): void {
    const g = this.glow;
    g.clear();
    const pulse = 0.85 + Math.sin(this.t * 1.3) * 0.15;
    for (let k = 0; k < 6; k++) g.ellipse(this.focusX, H * 0.66, 380 - k * 55, 60 - k * 9).fill({ color: COLORS.cyan, alpha: 0.025 * pulse });
  }

  tick(dt: number): void {
    this.t += dt / 60;
    for (const d of this.dust) {
      d.g.x += d.vx * dt + Math.sin(this.t + d.phase) * 0.1;
      d.g.y += d.vy * dt;
      if (d.g.y < -10) {
        d.g.y = H + 10;
        d.g.x = Math.random() * W;
      }
    }
    this.drawGlow();
  }
}

// ───────────────────────── 토스트 ─────────────────────────

export class Toaster extends Container {
  private current: Container | null = null;

  constructor(private baseY = 96) {
    super();
    this.eventMode = 'none';
  }

  show(text: string, kind: 'info' | 'warn' | 'bad' | 'good' = 'info', dur = 2.2): void {
    if (this.current) {
      gsap.killTweensOf(this.current);
      this.current.destroy({ children: true });
    }
    const col = kind === 'bad' ? COLORS.red : kind === 'warn' ? COLORS.gold : kind === 'good' ? COLORS.green : COLORS.cyan;
    const c = new Container();
    const t = new Text({ text, style: { fontFamily: FONT_BODY, fontSize: 22, fontWeight: '700', fill: COLORS.white, wordWrap: true, wordWrapWidth: 900, align: 'center' }, resolution: TEXT_RES });
    t.anchor.set(0.5);
    const bw = t.width + 60;
    const bh = t.height + 26;
    const bg = new Graphics().roundRect(-bw / 2, -bh / 2, bw, bh, 8).fill({ color: 0x050816, alpha: 0.94 }).stroke({ width: 2, color: col });
    c.addChild(bg, t);
    c.position.set(W / 2, this.baseY);
    this.addChild(c);
    this.current = c;
    gsap.fromTo(c, { alpha: 0, y: this.baseY - 16 }, { alpha: 1, y: this.baseY, duration: 0.2 });
    gsap.to(c, {
      alpha: 0,
      duration: 0.3,
      delay: dur,
      onComplete: () => {
        if (this.current === c) this.current = null;
        c.destroy({ children: true });
      },
    });
  }
}

// ───────────────────────── 확인 대화상자 ─────────────────────────

export interface DialogButton {
  label: string;
  color?: number;
  onClick: () => void;
}

/** 모달 대화상자. 바깥 클릭은 막고, ESC는 마지막 버튼(보통 '취소')을 누른다. */
export class Dialog extends Container {
  private keyHandler: (e: KeyboardEvent) => void;

  constructor(title: string, body: string, buttons: DialogButton[], extra?: Container, width = 760) {
    super();
    const dim = new Graphics().rect(0, 0, W, H).fill({ color: 0x01020a, alpha: 0.78 });
    dim.eventMode = 'static';
    this.addChild(dim);
    const t = new Text({ text: title, style: { fontFamily: FONT_TITLE, fontSize: 38, fill: COLORS.gold, letterSpacing: 2 }, resolution: TEXT_RES });
    const b = new Text({
      text: body,
      style: { fontFamily: FONT_BODY, fontSize: 21, lineHeight: 31, fill: 0xd6e0ff, wordWrap: true, breakWords: true, wordWrapWidth: width - 80 },
      resolution: TEXT_RES,
    });
    const extraH = extra ? extra.height + 20 : 0;
    const h = 70 + t.height + 20 + b.height + extraH + 120;
    const panel = holoPanel(width, h, COLORS.gold, 0.96);
    const px = (W - width) / 2;
    const py = (H - h) / 2;
    panel.position.set(px, py);
    t.position.set(px + 40, py + 34);
    b.position.set(px + 40, py + 54 + t.height);
    this.addChild(panel, t, b);
    if (extra) {
      extra.position.set(px + 40, b.y + b.height + 20);
      this.addChild(extra);
    }
    const bw = Math.min(300, (width - 80 - (buttons.length - 1) * 20) / buttons.length);
    buttons.forEach((bt, i) => {
      const btn = new HoloButton(bt.label, bw, 64, bt.color ?? COLORS.cyan, () => bt.onClick(), 24);
      btn.position.set(px + width - 40 - bw / 2 - (buttons.length - 1 - i) * (bw + 20), py + h - 62);
      this.addChild(btn);
    });
    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        buttons[buttons.length - 1]?.onClick();
      }
    };
    window.addEventListener('keydown', this.keyHandler, true);
    this.alpha = 0;
    gsap.to(this, { alpha: 1, duration: 0.15 });
  }

  override destroy(): void {
    window.removeEventListener('keydown', this.keyHandler, true);
    gsap.killTweensOf(this);
    super.destroy({ children: true });
  }
}

// ───────────────────────── 칩 버튼 ─────────────────────────

/** 작은 선택형 버튼 (탭, 토글, 스테퍼 화살표) */
export class Chip extends Container {
  private bg = new Graphics();
  private labelText: Text;
  private hover = false;
  selected = false;
  private _enabled = true;

  constructor(
    text: string,
    private w: number,
    private h: number,
    private color: number = COLORS.cyan,
    private onClick?: () => void,
    fontSize = 18,
  ) {
    super();
    this.labelText = new Text({ text, style: { fontFamily: FONT_BODY, fontSize, fontWeight: '700', fill: COLORS.white }, resolution: TEXT_RES });
    this.labelText.anchor.set(0.5);
    this.labelText.position.set(w / 2, h / 2);
    this.addChild(this.bg, this.labelText);
    this.eventMode = 'static';
    this.cursor = 'pointer';
    this.hitArea = new Rectangle(0, 0, w, h);
    this.on('pointerover', () => {
      this.hover = true;
      if (this._enabled) sound.play('hover', { volume: 0.35, throttleMs: 40 });
      this.draw();
    });
    this.on('pointerout', () => {
      this.hover = false;
      this.draw();
    });
    this.on('pointertap', (e: FederatedPointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      if (!this._enabled) {
        sound.play('error');
        return;
      }
      sound.play('click', { volume: 0.6 });
      this.onClick?.();
    });
    this.draw();
  }

  setText(t: string): void {
    this.labelText.text = t;
  }

  setSelected(s: boolean): void {
    this.selected = s;
    this.draw();
  }

  setEnabled(e: boolean): void {
    this._enabled = e;
    this.cursor = e ? 'pointer' : 'default';
    this.draw();
  }

  setColor(c: number): void {
    this.color = c;
    this.draw();
  }

  private draw(): void {
    const g = this.bg;
    g.clear();
    const c = this._enabled ? this.color : 0x3a4466;
    const fill = this.selected ? 0x1a2a5c : this.hover && this._enabled ? 0x121d44 : 0x0a1028;
    g.roundRect(0, 0, this.w, this.h, 6).fill({ color: fill, alpha: 0.95 }).stroke({ width: this.selected ? 2.5 : 1.5, color: c, alpha: this.selected ? 1 : 0.7 });
    if (this.selected) g.roundRect(-3, -3, this.w + 6, this.h + 6, 8).stroke({ width: 6, color: c, alpha: 0.16 });
    this.labelText.style.fill = this._enabled ? (this.selected ? c : COLORS.white) : 0x5a6688;
  }
}

/** ◀ 값 ▶ 스테퍼 */
export class Stepper extends Container {
  private valueText: Text;

  constructor(label: string, steps: { text: string; delta: number }[], onStep: (delta: number) => void, width = 470) {
    super();
    const l = new Text({ text: label, style: { fontFamily: FONT_BODY, fontSize: 17, fontWeight: '700', fill: COLORS.dim }, resolution: TEXT_RES });
    l.position.set(0, 0);
    this.addChild(l);
    this.valueText = new Text({ text: '', style: { fontFamily: FONT_NUM, fontSize: 30, fontWeight: '900', fill: COLORS.white }, resolution: TEXT_RES });
    this.valueText.anchor.set(0.5);
    this.valueText.position.set(width / 2, 50);
    this.addChild(this.valueText);
    const neg = steps.filter((s) => s.delta < 0);
    const pos = steps.filter((s) => s.delta > 0);
    neg.forEach((s, i) => {
      const c = new Chip(s.text, 56, 40, COLORS.cyan, () => onStep(s.delta), 16);
      c.position.set(i * 62, 30);
      this.addChild(c);
    });
    pos.forEach((s, i) => {
      const c = new Chip(s.text, 56, 40, COLORS.cyan, () => onStep(s.delta), 16);
      c.position.set(width - (pos.length - i) * 62 + 6, 30);
      this.addChild(c);
    });
  }

  setValue(v: string, color: number = COLORS.white): void {
    this.valueText.text = v;
    this.valueText.style.fill = color;
  }
}

// ───────────────────────── 스크롤 목록 ─────────────────────────

/** 마스크 + 휠/드래그 스크롤 + 스크롤바. content에 자식을 세로로 쌓고 setContentHeight를 부른다. */
export class ScrollArea extends Container {
  readonly content = new Container();
  private maskG = new Graphics();
  private bar = new Graphics();
  private scroll = 0;
  private contentH = 0;
  private dragStart: { y: number; scroll: number } | null = null;
  dragged = false;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    super();
    this.maskG.rect(0, 0, w, h).fill(0xffffff);
    this.addChild(this.content, this.maskG, this.bar);
    this.content.mask = this.maskG;
    this.eventMode = 'static';
    this.hitArea = new Rectangle(0, 0, w, h);
    this.on('wheel', (e: FederatedWheelEvent) => {
      this.scrollTo(this.scroll + e.deltaY * 0.8);
    });
    // 빈 곳을 끌어서 스크롤 (터치 대응)
    this.on('pointerdown', (e: FederatedPointerEvent) => {
      this.dragStart = { y: e.global.y, scroll: this.scroll };
      this.dragged = false;
    });
    this.on('globalpointermove', (e: FederatedPointerEvent) => {
      if (!this.dragStart || !e.buttons) {
        this.dragStart = null;
        return;
      }
      const s = this.toLocal(e.global).y - this.toLocal({ x: 0, y: this.dragStart.y }).y;
      if (Math.abs(s) > 8) this.dragged = true;
      if (this.dragged) this.scrollTo(this.dragStart.scroll - s);
    });
    this.on('pointerup', () => (this.dragStart = null));
    this.on('pointerupoutside', () => (this.dragStart = null));
  }

  /** 끌어 스크롤이 시작되지 않도록 (항목을 드래그해 옮길 때) */
  cancelDragScroll(): void {
    // 문턱을 넘기 전 살짝 밀린 스크롤은 되돌린다
    if (this.dragStart) this.scrollTo(this.dragStart.scroll);
    this.dragStart = null;
    this.dragged = false;
  }

  setContentHeight(h: number, keepScroll = true): void {
    this.contentH = h;
    this.scrollTo(keepScroll ? this.scroll : 0);
  }

  get maxScroll(): number {
    return Math.max(0, this.contentH - this.h);
  }

  scrollTo(v: number): void {
    this.scroll = Math.max(0, Math.min(this.maxScroll, v));
    this.content.y = -this.scroll;
    const b = this.bar;
    b.clear();
    if (this.maxScroll > 0) {
      const th = Math.max(40, (this.h * this.h) / this.contentH);
      const ty = (this.scroll / this.maxScroll) * (this.h - th);
      b.roundRect(this.w - 6, 0, 4, this.h, 2).fill({ color: 0x1a2550, alpha: 0.8 });
      b.roundRect(this.w - 7, ty, 6, th, 3).fill({ color: COLORS.cyan, alpha: 0.7 });
    }
  }

  /** 항목이 보이도록 스크롤 */
  reveal(y: number, h: number): void {
    if (y < this.scroll) this.scrollTo(y - 10);
    else if (y + h > this.scroll + this.h) this.scrollTo(y + h - this.h + 10);
  }
}

// ───────────────────────── 기타 ─────────────────────────

export function label(text: string, size = 18, color: number = COLORS.dim, weight: '400' | '700' | '900' = '700', font = FONT_BODY): Text {
  // 제목 폰트(Black Han Sans)는 굵기가 하나뿐이다. 굵기를 더 주면 브라우저가 가짜 굵게를 입혀 뭉개진다.
  const w = font === FONT_TITLE ? '400' : weight;
  return new Text({ text, style: { fontFamily: font, fontSize: size, fontWeight: w, fill: color }, resolution: TEXT_RES });
}

export function wrapText(text: string, width: number, size = 16, color: number = 0xc8d4f4, lineHeight = size * 1.45): Text {
  return new Text({
    text,
    style: { fontFamily: FONT_BODY, fontSize: size, lineHeight, fill: color, wordWrap: true, breakWords: true, wordWrapWidth: width },
    resolution: TEXT_RES,
  });
}

/** 씬 공통 틱 등록 헬퍼 */
export function addTicker(app: { ticker: { add: (fn: (t: Ticker) => void) => void; remove: (fn: (t: Ticker) => void) => void } }, fn: (dt: number) => void): () => void {
  const f = (t: Ticker) => fn(t.deltaTime);
  app.ticker.add(f);
  return () => app.ticker.remove(f);
}
