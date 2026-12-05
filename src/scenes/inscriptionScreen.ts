/**
 * 각인 화면: 어두운 작업대 위에 떠 있는 백지 카드에 모듈을 끌어다 새긴다.
 *  - 왼쪽: 단계 탭(종류 · 틀 · 효과 · 키워드 · 대가 · 이름)과 현재 새겨진 소켓
 *  - 가운데: 떠 있는 카드(실시간 컴파일·일러스트) + 카드 둘레를 도는 문양 + 파워 게이지
 *  - 오른쪽: 모듈 팔레트 (끌어다 카드나 소켓에 놓거나, 클릭으로 새긴다)
 * 모드: new(런 중 새 각인) / modify(개조) / fusion(융합) / sandbox(타이틀 공방)
 */
import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from 'pixi.js';
import gsap from 'gsap';
import type { GameApp } from '../render/app';
import { CARD_H, CARD_W, CardView } from '../render/cardView';
import { COLORS, FONT_BODY, FONT_NUM, FONT_TITLE, H, RARITY_COLORS, RARITY_NAMES, TEXT_RES, W } from '../render/theme';
import { HoloButton, burst, holoPanel, ring } from '../render/widgets';
import { Chip, Dialog, ScrollArea, Stepper, Toaster, WorkbenchBackground, addTicker, label, wrapText } from '../render/uiKit';
import { DomTextField } from '../render/domInput';
import { EngraveFilter, HoloScanFilter } from '../render/fx/filters';
import { sound } from '../audio/sound';
import { music } from '../audio/music';
import { describeCard } from '../engine/describe';
import type { Attribute, CardKind, Tribe } from '../engine/types';
import { ATTRIBUTES, TRIBES } from '../data/attributes';
import {
  CONDITION_BY_ID,
  CONDITION_MODULES,
  DRAWBACK_BY_ID,
  DRAWBACK_MODULES,
  EFFECT_BY_ID,
  EFFECT_MODULES,
  KEYWORD_BY_ID,
  KEYWORD_MODULES,
  TARGET_BY_ID,
  TRIGGER_BY_ID,
  TRIGGER_MODULES,
  type Motif,
} from '../data/inscription/modules';
import {
  COST_STEPS,
  FLAVOR_MAX,
  MAX_DRAWBACKS,
  MAX_KEYWORDS,
  MAX_SLOTS,
  NAME_MAX,
  STAT_CAP,
  blankRecipe,
  cloneRecipe,
  compileRecipe,
  displayName,
  hostOf,
  slotPower,
  slotTrigger,
  validateRecipe,
  type Recipe,
  type Validation,
} from '../inscription/recipe';
import { autoFlavor, autoName } from '../inscription/naming';
import {
  addDrawback,
  addKeyword,
  adjustStat,
  detachDrawback,
  isTriggerLocked,
  placeEffect,
  removeKeyword,
  removeSlot,
  setAttribute,
  setKind,
  setLevel,
  setSlotPart,
  setSpellType,
  setTier,
  setTiming,
  setTrapType,
  setTribe,
  triggerOptions,
  type EditResult,
  type SlotPart,
} from '../inscription/edit';
import { CodexScreen } from './codexScreen';

export type EditorMode = 'new' | 'modify' | 'fusion' | 'sandbox';

export interface EditorOptions {
  mode: EditorMode;
  base?: Recipe;
  title: string;
  subtitle: string;
  confirmLabel: string;
  onDone: (recipe: Recipe) => void;
  onCancel: () => void;
}

type Step = 'kind' | 'frame' | 'effects' | 'keywords' | 'drawbacks' | 'name';
const STEPS: { id: Step; label: string }[] = [
  { id: 'kind', label: '종류' },
  { id: 'frame', label: '틀' },
  { id: 'effects', label: '효과' },
  { id: 'keywords', label: '키워드' },
  { id: 'drawbacks', label: '대가' },
  { id: 'name', label: '이름' },
];

interface Focus {
  slot: number;
  part: SlotPart;
}

type TileSocket = 'kind' | 'attribute' | 'tribe' | 'spellType' | 'trapType' | 'timing' | SlotPart | 'keyword' | 'drawback';

interface TileSpec {
  key: string;
  socket: TileSocket;
  glyph: string;
  name: string;
  desc: string;
  badge?: string;
  color: number;
  selected?: boolean;
  error?: string | null;
  apply: () => EditResult;
}

interface Rune {
  view: Container;
  angle: number;
  target: number;
  engrave: EngraveFilter | null;
}

interface SocketRect {
  socket: TileSocket;
  slot: number;
  rect: Rectangle;
}

const MOTIF_COLORS: Record<Motif, number> = {
  blast: 0xff7a4a,
  heal: 0x8dffb4,
  knowledge: 0x9fd0ff,
  shatter: 0xe8f0ff,
  power: 0xffc94a,
  guard: 0x7fd4ff,
  chain: 0xc8ccd8,
  eye: 0xd3a6ff,
  void: 0xb070ff,
  clone: 0x7fe9ff,
  rise: 0xfff0b0,
  drain: 0xff5a6a,
  cycle: 0x3ff0ff,
  storm: 0xe8f0ff,
};

const KIND_INFO: Record<CardKind, { glyph: string; name: string; desc: string; color: number }> = {
  monster: { glyph: '獸', name: '몬스터', desc: '필드에 소환되어 싸운다. 레벨·속성·종족·ATK/DEF를 정하고, 효과는 없어도 된다.', color: COLORS.monster },
  spell: { glyph: '術', name: '마법', desc: '패에서 발동한다. 일반 마법은 즉시 효과 후 묘지로, 지속 마법은 필드에 남아 계속 작동한다.', color: COLORS.spell },
  trap: { glyph: '罠', name: '함정', desc: '세트해 두었다가 정해진 타이밍에 상대 턴에도 발동한다. 발동 타이밍을 반드시 정한다.', color: COLORS.trap },
};


// 레이아웃
const LX = 40;
const LY = 104;
const LW = 520;
const LH = 950;
const CX = 830;
const CY = 418;
const CARD_SCALE = 1.42;
const PX = 1400;
const PW = 480;
const TX = 1078;
const TW = 296;
const GX0 = 606;
const GX1 = 1374;
const GY = 768;

export class InscriptionScreen extends Container {
  private recipe: Recipe;
  private readonly initial: string;
  private history: Recipe[] = [];
  private step: Step = 'kind';
  private focus: Focus = { slot: 0, part: 'effect' };
  private validation!: Validation;

  private bg = new WorkbenchBackground(CX, CY);
  private stage = new Container();
  private left = new Container();
  private leftContent = new Container();
  private tabs: Chip[] = [];
  private paletteHeader!: Text;
  private paletteHint!: Text;
  private palette = new ScrollArea(PW, 820);
  private cardHolder = new Container();
  private dropGlow = new Graphics();
  private cardView: CardView | null = null;
  private runeLayer = new Container();
  private runes = new Map<string, Rune>();
  private textArea = new ScrollArea(TW, 560);
  private gaugeG = new Graphics();
  private gaugeLabels = new Container();
  private gaugeTop!: Text;
  private gaugeRight!: Text;
  private message!: Text;
  private confirmBtn!: HoloButton;
  private undoChip!: Chip;
  private fxLayer = new Container();
  private dragLayer = new Container();
  private overlay = new Container();
  private toaster = new Toaster(70);
  private nameField: DomTextField | null = null;
  private flavorField: DomTextField | null = null;
  private sockets: SocketRect[] = [];
  private drag: { tile: TileSpec; view: Container; ghost: Container | null; sx: number; sy: number } | null = null;
  private dialog: Dialog | null = null;
  private codex: CodexScreen | null = null;
  private busy = false;
  private t = 0;
  private disp = { net: 0, gross: 0 };
  private stopTick: () => void;
  private keyHandler: (e: KeyboardEvent) => void;
  private stageUp = (e: FederatedPointerEvent) => this.onPointerUp(e);

  constructor(
    private gameApp: GameApp,
    private opts: EditorOptions,
  ) {
    super();
    this.recipe = opts.base ? cloneRecipe(opts.base) : blankRecipe('monster');
    this.initial = JSON.stringify(this.recipe);
    music.play('workshop', 1.5);
    this.addChild(this.bg, this.stage, this.fxLayer, this.dragLayer, this.overlay, this.toaster);
    this.buildChrome();
    this.eventMode = 'static';
    this.on('globalpointermove', (e: FederatedPointerEvent) => this.onPointerMove(e));
    gameApp.app.stage.on('pointerup', this.stageUp);
    gameApp.app.stage.on('pointerupoutside', this.stageUp);
    this.keyHandler = (e: KeyboardEvent) => this.onKey(e);
    window.addEventListener('keydown', this.keyHandler);
    this.stopTick = addTicker(gameApp.app, (dt) => this.tick(dt));
    if (opts.mode === 'modify' || opts.mode === 'fusion') this.step = 'effects';
    this.refresh({ card: true, scan: false });
    if (opts.mode === 'fusion' && this.recipe.slots.length > MAX_SLOTS) {
      this.toaster.show(`두 카드의 효과가 합쳐졌다. 슬롯 ${this.recipe.slots.length}개 중 ${MAX_SLOTS}개만 남기도록 덜어내세요.`, 'warn', 4);
    }
    this.cardHolder.alpha = 0;
    gsap.to(this.cardHolder, { alpha: 1, duration: 0.6 });
  }

  // ───────────────────────── 골격 ─────────────────────────

  private buildChrome(): void {
    const o = this.opts;
    const title = new Text({ text: o.title, style: { fontFamily: FONT_TITLE, fontSize: 44, fill: COLORS.white, letterSpacing: 3, dropShadow: { color: COLORS.cyan, blur: 16, distance: 0, alpha: 0.6 } }, resolution: TEXT_RES });
    title.position.set(LX, 24);
    const sub = label(o.subtitle, 18, COLORS.dim, '400');
    sub.position.set(LX + title.width + 24, 46);
    this.stage.addChild(title, sub);

    // 왼쪽 패널
    const lp = holoPanel(LW, LH, COLORS.panelEdge, 0.78);
    lp.position.set(LX, LY);
    this.left.addChild(lp);
    STEPS.forEach((s, i) => {
      const c = new Chip(`${i + 1} ${s.label}`, 80, 46, COLORS.cyan, () => this.goStep(s.id), 17);
      c.position.set(LX + 12 + i * 84, LY + 14);
      this.tabs.push(c);
      this.left.addChild(c);
    });
    this.leftContent.position.set(LX + 20, LY + 82);
    this.left.addChild(this.leftContent);
    this.stage.addChild(this.left);

    // 카드 + 문양
    this.cardHolder.position.set(CX, CY);
    this.stage.addChild(this.dropGlow, this.runeLayer, this.cardHolder);

    // 카드 텍스트 패널
    const tp = holoPanel(TW + 20, 610, COLORS.panelEdge, 0.7);
    tp.position.set(TX - 10, LY);
    const tt = label('카드 텍스트', 17, COLORS.gold, '900');
    tt.position.set(TX + 4, LY + 12);
    this.textArea.position.set(TX, LY + 42);
    this.stage.addChild(tp, tt, this.textArea);

    // 파워 게이지
    this.gaugeTop = label('', 19, COLORS.white, '700');
    this.gaugeTop.position.set(GX0, GY - 50);
    this.gaugeRight = new Text({ text: '', style: { fontFamily: FONT_TITLE, fontSize: 30, fill: COLORS.white }, resolution: TEXT_RES });
    this.gaugeRight.anchor.set(1, 0);
    this.gaugeRight.position.set(GX1, GY - 58);
    this.stage.addChild(this.gaugeG, this.gaugeLabels, this.gaugeTop, this.gaugeRight);
    this.message = wrapText('', GX1 - GX0, 18, COLORS.dim, 26);
    this.message.position.set(GX0, GY + 62);
    this.stage.addChild(this.message);

    const cancel = new HoloButton('그만두기', 250, 72, COLORS.magenta, () => this.requestCancel(), 26);
    cancel.position.set(GX0 + 125, 990);
    this.confirmBtn = new HoloButton(o.confirmLabel, 400, 80, COLORS.gold, () => void this.forge(), 30);
    this.confirmBtn.position.set(GX1 - 200, 986);
    this.stage.addChild(cancel, this.confirmBtn);

    // 상단 도구
    this.undoChip = new Chip('되돌리기', 110, 40, COLORS.cyan, () => this.undo(), 16);
    this.undoChip.position.set(GX1 - 110, 30);
    const reset = new Chip('초기화', 96, 40, COLORS.magenta, () => this.requestReset(), 16);
    reset.position.set(GX1 - 216, 30);
    this.stage.addChild(this.undoChip, reset);
    if (o.mode === 'new' || o.mode === 'sandbox') {
      const load = new Chip('도감에서 불러오기', 180, 40, COLORS.gold, () => this.openCodexPicker(), 16);
      load.position.set(GX1 - 406, 30);
      this.stage.addChild(load);
    }

    // 팔레트
    const pp = holoPanel(PW + 20, LH, COLORS.panelEdge, 0.78);
    pp.position.set(PX - 10, LY);
    this.paletteHeader = label('', 24, COLORS.white, '900', FONT_TITLE);
    this.paletteHeader.position.set(PX + 8, LY + 16);
    this.paletteHint = wrapText('', PW - 20, 15, COLORS.dim, 21);
    this.paletteHint.position.set(PX + 8, LY + 52);
    this.palette.position.set(PX, LY + 112);
    this.stage.addChild(pp, this.paletteHeader, this.paletteHint, this.palette);
  }

  // ───────────────────────── 갱신 ─────────────────────────

  private refresh(o: { card: boolean; scan: boolean }): void {
    this.validation = validateRecipe(this.recipe);
    this.gaugeDirty = true;
    this.tabs.forEach((c, i) => c.setSelected(STEPS[i].id === this.step));
    this.undoChip.setEnabled(this.history.length > 0);
    this.normalizeFocus();
    this.buildLeft();
    this.buildPalette();
    this.buildText();
    this.updateMessage();
    this.syncRunes();
    if (o.card) this.rebuildCard(o.scan);
  }

  private normalizeFocus(): void {
    const n = this.recipe.slots.length;
    if (this.focus.slot > n || (this.focus.slot === n && (this.focus.part !== 'effect' || n >= MAX_SLOTS))) {
      this.focus = n === 0 ? { slot: 0, part: 'effect' } : { slot: Math.min(this.focus.slot, n - 1), part: this.focus.slot >= n ? 'effect' : this.focus.part };
    }
    if (this.focus.slot >= n && n >= MAX_SLOTS) this.focus = { slot: n - 1, part: 'effect' };
  }

  private rebuildCard(scan: boolean): void {
    const def = compileRecipe(this.recipe);
    const old = this.cardView;
    const cv = new CardView(1, def);
    cv.scale.set(CARD_SCALE);
    cv.eventMode = 'static';
    cv.on('pointerover', () => (cv.hovered = true));
    cv.on('pointerout', () => (cv.hovered = false));
    this.cardHolder.addChild(cv);
    this.cardView = cv;
    if (old) {
      cv.setTiltTarget(0, 0);
      old.destroy({ children: true });
    }
    if (scan) {
      const holo = new HoloScanFilter(COLORS.cyan);
      cv.filters = [holo.filter];
      const o = { p: 0 };
      gsap.to(o, {
        p: 1,
        duration: 0.45,
        ease: 'power2.out',
        onUpdate: () => {
          holo.progress = o.p;
          holo.time = this.t;
        },
        onComplete: () => {
          if (!cv.destroyed) cv.filters = [];
        },
      });
    }
  }

  // ───────────────────────── 왼쪽: 단계별 소켓 ─────────────────────────

  private clearLeft(): void {
    this.leftContent.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.sockets = [];
    if (this.step !== 'name') {
      this.nameField?.destroy();
      this.flavorField?.destroy();
      this.nameField = this.flavorField = null;
    }
  }

  private heading(text: string, desc: string): number {
    const h = label(text, 26, COLORS.white, '900', FONT_TITLE);
    this.leftContent.addChild(h);
    const d = wrapText(desc, LW - 40, 16, COLORS.dim, 23);
    d.position.set(0, 40);
    this.leftContent.addChild(d);
    return 40 + d.height + 18;
  }

  /** 새겨진 모듈 하나를 보여 주는 소켓 */
  private socketBox(
    x: number,
    y: number,
    w: number,
    h: number,
    o: { caption: string; glyph?: string; name?: string; color: number; empty?: string; active?: boolean; locked?: boolean; onClick?: () => void; onRemove?: () => void; socket?: TileSocket; slot?: number },
  ): Container {
    const c = new Container();
    c.position.set(x, y);
    const g = new Graphics();
    const filled = !!o.name;
    g.roundRect(0, 0, w, h, 6).fill({ color: o.active ? 0x16244e : 0x080d22, alpha: 0.95 });
    if (filled) g.roundRect(0, 0, w, h, 6).stroke({ width: o.active ? 2.5 : 1.5, color: o.color, alpha: o.active ? 1 : 0.75 });
    else {
      // 빈 소켓: 점선
      const dash = 8;
      for (let px = 4; px < w - 4; px += dash * 2) {
        g.moveTo(px, 0).lineTo(Math.min(px + dash, w - 4), 0);
        g.moveTo(px, h).lineTo(Math.min(px + dash, w - 4), h);
      }
      g.moveTo(0, 6).lineTo(0, h - 6).moveTo(w, 6).lineTo(w, h - 6);
      g.stroke({ width: 1.5, color: o.active ? COLORS.cyan : 0x34407a, alpha: 0.9 });
    }
    if (o.active) g.roundRect(-3, -3, w + 6, h + 6, 8).stroke({ width: 6, color: o.color, alpha: 0.15 });
    c.addChild(g);
    const cap = label(o.caption + (o.locked ? ' · 고정' : ''), 12, o.active ? COLORS.cyan : COLORS.dim, '700');
    cap.position.set(10, 5);
    c.addChild(cap);
    if (filled) {
      const gl = new Text({ text: o.glyph ?? '', style: { fontFamily: FONT_TITLE, fontSize: 22, fill: o.color }, resolution: TEXT_RES });
      gl.anchor.set(0.5);
      gl.position.set(22, h / 2 + 7);
      const n = label(o.name ?? '', 16, COLORS.white, '700');
      n.position.set(40, h / 2 - 3);
      const maxW = w - 48 - (o.onRemove ? 30 : 0);
      if (n.width > maxW) n.scale.set(maxW / n.width);
      c.addChild(gl, n);
    } else {
      const e = label(o.empty ?? '비어 있음', 15, 0x56628c, '400');
      e.position.set(12, h / 2 - 2);
      c.addChild(e);
    }
    if (o.onClick) {
      c.eventMode = 'static';
      c.cursor = 'pointer';
      c.hitArea = new Rectangle(0, 0, w, h);
      c.on('pointertap', (ev: FederatedPointerEvent) => {
        if (ev.button !== 0) return;
        sound.play('click', { volume: 0.5 });
        o.onClick!();
      });
    }
    if (o.onRemove) {
      const x2 = new Chip('✕', 26, 26, COLORS.red, () => o.onRemove!(), 14);
      x2.position.set(w - 32, (h - 26) / 2 + 4);
      c.addChild(x2);
    }
    this.leftContent.addChild(c);
    if (o.socket) {
      const gp = this.leftContent.toGlobal({ x, y });
      const lp = this.toLocal(gp);
      this.sockets.push({ socket: o.socket, slot: o.slot ?? 0, rect: new Rectangle(lp.x, lp.y, w, h) });
    }
    return c;
  }

  private buildLeft(): void {
    this.clearLeft();
    const r = this.recipe;
    const locked = this.opts.mode === 'modify' || this.opts.mode === 'fusion';
    switch (this.step) {
      case 'kind': {
        let y = this.heading('카드 종류', '백지 카드에 어떤 형태를 새길지 정한다. 오른쪽 모듈을 카드 위로 끌어다 놓거나 클릭한다.');
        const k = KIND_INFO[r.kind];
        this.socketBox(0, y, LW - 40, 72, { caption: '종류', glyph: k.glyph, name: k.name, color: k.color, socket: 'kind' });
        y += 92;
        const d = wrapText(k.desc, LW - 40, 17, 0xc8d4f4, 26);
        d.position.set(0, y);
        this.leftContent.addChild(d);
        y += d.height + 20;
        if (locked) {
          const n = wrapText('개조·융합 중에는 카드 종류를 바꿀 수 없다.', LW - 40, 16, COLORS.gold, 23);
          n.position.set(0, y);
          this.leftContent.addChild(n);
        } else if (r.slots.length + r.keywords.length + r.drawbacks.length > 0) {
          const n = wrapText('종류를 바꾸면 새 종류에 맞지 않는 모듈은 떨어져 나간다.', LW - 40, 16, COLORS.dim, 23);
          n.position.set(0, y);
          this.leftContent.addChild(n);
        }
        break;
      }
      case 'frame':
        this.buildFrameLeft();
        break;
      case 'effects':
        this.buildEffectsLeft();
        break;
      case 'keywords': {
        let y = this.heading('키워드', `카드 전체에 붙는 고유 능력. 최대 ${MAX_KEYWORDS}개.`);
        for (let i = 0; i < MAX_KEYWORDS; i++) {
          const id = r.keywords[i];
          const m = id ? KEYWORD_BY_ID.get(id) : undefined;
          this.socketBox(0, y, LW - 40, 64, {
            caption: `키워드 ${i + 1}`,
            glyph: m?.glyph,
            name: m?.name,
            color: COLORS.gold,
            empty: '키워드 모듈을 끌어다 놓는다',
            onRemove: m ? () => this.apply({ ok: true, recipe: removeKeyword(r, id) }, null) : undefined,
            socket: 'keyword',
          });
          y += 76;
          if (m) {
            const d = wrapText(m.desc, LW - 60, 14, COLORS.dim, 20);
            d.position.set(10, y - 6);
            this.leftContent.addChild(d);
            y += d.height + 8;
          }
        }
        break;
      }
      case 'drawbacks': {
        const p = this.validation.power;
        let y = this.heading('대가', `순 파워가 예산 ${p.cap}을 넘으면 대가를 붙여야만 새길 수 있다. 최대 ${MAX_DRAWBACKS}개.`);
        for (let i = 0; i < MAX_DRAWBACKS; i++) {
          const id = r.drawbacks[i];
          const m = id ? DRAWBACK_BY_ID.get(id) : undefined;
          this.socketBox(0, y, LW - 40, 64, {
            caption: `대가 ${i + 1}`,
            glyph: m?.glyph,
            name: m?.name,
            color: COLORS.red,
            empty: '대가 모듈을 끌어다 놓는다',
            onRemove: m ? () => this.apply({ ok: true, recipe: detachDrawback(r, id) }, null) : undefined,
            socket: 'drawback',
          });
          y += 76;
          if (m) {
            const d = wrapText(m.desc, LW - 60, 14, 0xd89aa4, 20);
            d.position.set(10, y - 6);
            this.leftContent.addChild(d);
            y += d.height + 8;
          }
        }
        if (r.removed.length) {
          const t = label('각인소에서 떼어낸 대가', 16, COLORS.gold, '700');
          t.position.set(0, y + 6);
          this.leftContent.addChild(t);
          y += 34;
          for (const id of r.removed) {
            const m = DRAWBACK_BY_ID.get(id);
            const l2 = label(`${m?.glyph ?? ''}  ${m?.name ?? id}  (예산 +${m?.relief ?? 0})`, 15, COLORS.dim, '400');
            l2.position.set(10, y);
            this.leftContent.addChild(l2);
            y += 24;
          }
        }
        break;
      }
      case 'name':
        this.buildNameLeft();
        break;
    }
  }

  private buildFrameLeft(): void {
    const r = this.recipe;
    if (r.kind === 'monster') {
      let y = this.heading('기본 틀 — 몬스터', '레벨과 스탯을 정하고, 속성·종족 모듈을 새긴다.');
      const a = ATTRIBUTES[r.attribute];
      this.socketBox(0, y, 230, 64, { caption: '속성', glyph: a.glyph, name: a.name, color: a.color, socket: 'attribute' });
      this.socketBox(250, y, 230, 64, { caption: '종족', glyph: TRIBES[r.tribe].name[0], name: TRIBES[r.tribe].name, color: COLORS.monster, socket: 'tribe' });
      y += 86;
      const cap = STAT_CAP[r.level];
      const lv = new Stepper('레벨', [{ text: '◀', delta: -1 }, { text: '▶', delta: 1 }], (d) => this.apply({ ok: true, recipe: setLevel(r, r.level + d) }, null, { quiet: true }), LW - 40);
      lv.setValue(`★ ${r.level}`, COLORS.gold);
      lv.position.set(0, y);
      this.leftContent.addChild(lv);
      y += 82;
      const trib = r.level >= 7 ? '제물 2체가 필요하다.' : r.level >= 5 ? '제물 1체가 필요하다.' : '제물 없이 소환할 수 있다.';
      const tn = label(`${trib}  ATK+DEF 상한 ${cap}`, 15, COLORS.dim, '400');
      tn.position.set(0, y);
      this.leftContent.addChild(tn);
      y += 34;
      const steps = [
        { text: '-500', delta: -500 },
        { text: '-100', delta: -100 },
        { text: '+100', delta: 100 },
        { text: '+500', delta: 500 },
      ];
      const atk = new Stepper('ATK', steps, (d) => this.apply({ ok: true, recipe: adjustStat(r, 'atk', d) }, null, { quiet: true }), LW - 40);
      atk.setValue(String(r.atk), 0xffb36b);
      atk.position.set(0, y);
      this.leftContent.addChild(atk);
      y += 86;
      const def = new Stepper('DEF', steps, (d) => this.apply({ ok: true, recipe: adjustStat(r, 'def', d) }, null, { quiet: true }), LW - 40);
      def.setValue(String(r.def), 0x7fd4ff);
      def.position.set(0, y);
      this.leftContent.addChild(def);
      y += 90;
      // 배분 막대
      const bar = new Graphics();
      const bw = LW - 40;
      const fa = (r.atk / cap) * bw;
      const fd = (r.def / cap) * bw;
      bar.roundRect(0, 0, bw, 16, 4).fill({ color: 0x0a1028 }).stroke({ width: 1, color: 0x2a3a78 });
      if (fa > 0) bar.roundRect(0, 0, fa, 16, 4).fill({ color: 0xff9a4a, alpha: 0.85 });
      if (fd > 0) bar.roundRect(fa, 0, fd, 16, 4).fill({ color: 0x4aa8ff, alpha: 0.85 });
      bar.position.set(0, y);
      const rest = label(`남은 포인트 ${cap - r.atk - r.def}`, 15, cap - r.atk - r.def > 0 ? COLORS.green : COLORS.dim, '700');
      rest.position.set(0, y + 24);
      this.leftContent.addChild(bar, rest);
    } else if (r.kind === 'spell') {
      let y = this.heading('기본 틀 — 마법', '일반 마법은 발동하면 효과를 내고 묘지로 간다. 지속 마법은 필드에 남는다.');
      this.socketBox(0, y, LW - 40, 64, { caption: '마법 유형', glyph: r.spellType === 'continuous' ? '續' : '一', name: r.spellType === 'continuous' ? '지속 마법' : '일반 마법', color: COLORS.spell, socket: 'spellType' });
      y += 84;
    } else {
      let y = this.heading('기본 틀 — 함정', '함정은 세트해 두고, 발동 타이밍이 오면 발동한다. 첫 효과 슬롯의 트리거는 발동 타이밍으로 고정된다.');
      this.socketBox(0, y, LW - 40, 64, { caption: '함정 유형', glyph: r.trapType === 'continuous' ? '續' : '一', name: r.trapType === 'continuous' ? '지속 함정' : '일반 함정', color: COLORS.trap, socket: 'trapType' });
      y += 84;
      const t = TRIGGER_BY_ID.get(r.timing);
      this.socketBox(0, y, LW - 40, 64, { caption: '발동 타이밍', glyph: t?.glyph, name: t?.name, color: COLORS.trap, empty: '타이밍 모듈을 끌어다 놓는다', socket: 'timing' });
    }
  }

  private buildEffectsLeft(): void {
    const r = this.recipe;
    let y = this.heading('효과 슬롯', `[트리거] + [조건] + [효과] + [대상]. 최대 ${MAX_SLOTS}개. 소켓을 눌러 바꿀 부품을 고른다.`);
    const sw = (LW - 40 - 12) / 2;
    r.slots.forEach((s, i) => {
      const errs = this.validation.slotErrors[i] ?? [];
      const head = label(`슬롯 ${i + 1}`, 18, errs.length ? COLORS.red : COLORS.white, '900');
      head.position.set(0, y);
      const pw = label(`파워 ${slotPower(r, s, i)}`, 15, COLORS.cyan, '700');
      pw.position.set(90, y + 2);
      this.leftContent.addChild(head, pw);
      const del = new Chip('슬롯 비우기', 110, 28, COLORS.red, () => this.apply({ ok: true, recipe: removeSlot(r, i) }, null), 14);
      del.position.set(LW - 40 - 110, y - 2);
      this.leftContent.addChild(del);
      y += 32;
      const trig = TRIGGER_BY_ID.get(slotTrigger(r, s, i));
      const cond = s.condition ? CONDITION_BY_ID.get(s.condition) : undefined;
      const eff = EFFECT_BY_ID.get(s.effect);
      const tgt = s.target ? TARGET_BY_ID.get(s.target) : undefined;
      const act = (p: SlotPart) => this.focus.slot === i && this.focus.part === p;
      this.socketBox(0, y, sw, 56, { caption: '트리거', glyph: trig?.glyph, name: trig?.name, color: COLORS.cyan, active: act('trigger'), locked: isTriggerLocked(r, i), onClick: () => this.setFocus(i, 'trigger'), socket: 'trigger', slot: i });
      this.socketBox(sw + 12, y, sw, 56, {
        caption: '조건 (선택)',
        glyph: cond?.glyph,
        name: cond?.name,
        color: COLORS.gold,
        empty: '없음',
        active: act('condition'),
        onClick: () => this.setFocus(i, 'condition'),
        onRemove: cond ? () => this.apply(setSlotPart(r, i, 'condition', null), null) : undefined,
        socket: 'condition',
        slot: i,
      });
      y += 64;
      this.socketBox(0, y, sw, 56, { caption: '효과', glyph: eff?.glyph, name: eff?.name, color: eff ? MOTIF_COLORS[eff.motif] : COLORS.spell, active: act('effect'), onClick: () => this.setFocus(i, 'effect'), socket: 'effect', slot: i });
      this.socketBox(sw + 12, y, sw, 56, {
        caption: '대상',
        glyph: tgt?.glyph,
        name: tgt?.name,
        color: 0xeaf6ff,
        empty: eff?.targets ? '대상을 정한다' : '대상 없음',
        active: act('target'),
        onClick: eff?.targets ? () => this.setFocus(i, 'target') : undefined,
        socket: 'target',
        slot: i,
      });
      y += 64;
      if (eff && eff.tiers.length > 1) {
        const tl = label('세기', 15, COLORS.dim, '700');
        tl.position.set(0, y + 6);
        this.leftContent.addChild(tl);
        eff.tiers.forEach((tier, k) => {
          const c = new Chip(tier.label, Math.min(96, (LW - 100) / eff.tiers.length - 6), 32, MOTIF_COLORS[eff.motif], () => this.apply(setTier(r, i, k), null, { quiet: true }), 14);
          c.setSelected(k === s.tier);
          c.position.set(54 + k * (Math.min(96, (LW - 100) / eff.tiers.length - 6) + 6), y);
          this.leftContent.addChild(c);
        });
        y += 40;
      }
      if (errs.length) {
        const e = wrapText(errs[0], LW - 40, 14, COLORS.red, 19);
        e.position.set(0, y);
        this.leftContent.addChild(e);
        y += e.height + 4;
      }
      y += 16;
    });
    if (r.slots.length < MAX_SLOTS) {
      const active = this.focus.slot === r.slots.length;
      this.socketBox(0, y, LW - 40, 64, {
        caption: `새 슬롯 (${r.slots.length + 1}/${MAX_SLOTS})`,
        color: COLORS.cyan,
        empty: '효과 모듈을 카드에 끌어다 놓아 새 슬롯을 만든다',
        active,
        onClick: () => this.setFocus(r.slots.length, 'effect'),
        socket: 'effect',
        slot: r.slots.length,
      });
    } else if (r.slots.length > MAX_SLOTS) {
      const e = wrapText(`슬롯이 ${r.slots.length}개다. ${r.slots.length - MAX_SLOTS}개를 비워야 새길 수 있다.`, LW - 40, 16, COLORS.red, 22);
      e.position.set(0, y);
      this.leftContent.addChild(e);
    }
  }

  private buildNameLeft(): void {
    const r = this.recipe;
    let y = this.heading('이름 · 플레이버', `비워 두면 새긴 모듈을 보고 자동으로 짓는다. 이름 ${NAME_MAX}자, 플레이버 ${FLAVOR_MAX}자까지.`);
    const nl = label('카드 이름', 16, COLORS.gold, '700');
    nl.position.set(0, y);
    this.leftContent.addChild(nl);
    y += 28;
    const fieldX = LX + 20;
    const baseY = LY + 82;
    if (!this.nameField) {
      this.nameField = new DomTextField(this.gameApp, {
        x: fieldX,
        y: baseY + y,
        w: LW - 40,
        h: 52,
        value: r.name,
        placeholder: autoName(r),
        maxLength: NAME_MAX,
        fontSize: 24,
        onInput: (v) => this.setText('name', v),
      });
    } else this.nameField.moveTo(fieldX, baseY + y);
    this.nameField.setPlaceholder(autoName(r));
    y += 66;
    const auto = new Chip('자동 이름 사용', 150, 34, COLORS.cyan, () => {
      this.nameField?.setValue('');
      this.setText('name', '');
    }, 14);
    auto.position.set(0, y);
    this.leftContent.addChild(auto);
    y += 60;
    const fl = label('플레이버 텍스트', 16, COLORS.gold, '700');
    fl.position.set(0, y);
    this.leftContent.addChild(fl);
    y += 28;
    if (!this.flavorField) {
      this.flavorField = new DomTextField(this.gameApp, {
        x: fieldX,
        y: baseY + y,
        w: LW - 40,
        h: 120,
        value: r.flavor,
        placeholder: autoFlavor(r),
        maxLength: FLAVOR_MAX,
        multiline: true,
        fontSize: 19,
        onInput: (v) => this.setText('flavor', v.replace(/\n/g, ' ')),
      });
    } else this.flavorField.moveTo(fieldX, baseY + y);
    this.flavorField.setPlaceholder(autoFlavor(r));
    y += 134;
    const auto2 = new Chip('자동 플레이버 사용', 170, 34, COLORS.cyan, () => {
      this.flavorField?.setValue('');
      this.setText('flavor', '');
    }, 14);
    auto2.position.set(0, y);
    this.leftContent.addChild(auto2);
  }

  /** 이름·플레이버 입력: 카드만 다시 그린다 (기록은 입력이 멈춘 뒤 한 번) */
  private textTimer: gsap.core.Tween | null = null;
  private setText(field: 'name' | 'flavor', v: string): void {
    if (this.busy) return;
    if (!this.textTimer) this.history.push(cloneRecipe(this.recipe));
    this.textTimer?.kill();
    this.textTimer = gsap.delayedCall(0.8, () => (this.textTimer = null));
    this.recipe = cloneRecipe(this.recipe);
    this.recipe[field] = v;
    this.validation = validateRecipe(this.recipe);
    this.gaugeDirty = true;
    this.undoChip.setEnabled(true);
    this.rebuildCard(false);
    this.buildText();
    this.updateMessage();
  }

  private setFocus(slot: number, part: SlotPart): void {
    this.focus = { slot, part };
    this.buildLeft();
    this.buildPalette();
  }

  private goStep(s: Step): void {
    if (this.busy || this.step === s) return;
    this.step = s;
    this.refresh({ card: false, scan: false });
    this.palette.scrollTo(0);
  }

  // ───────────────────────── 팔레트 ─────────────────────────

  private tilesFor(): { header: string; hint: string; sections: { title?: string; tiles: TileSpec[] }[] } {
    const r = this.recipe;
    const host = hostOf(r);
    const locked = this.opts.mode === 'modify' || this.opts.mode === 'fusion';
    switch (this.step) {
      case 'kind':
        return {
          header: '종류 모듈',
          hint: '카드 위로 끌어다 놓으면 백지에 형태가 새겨진다.',
          sections: [
            {
              tiles: (['monster', 'spell', 'trap'] as CardKind[]).map((k) => ({
                key: `kind:${k}`,
                socket: 'kind',
                glyph: KIND_INFO[k].glyph,
                name: KIND_INFO[k].name,
                desc: KIND_INFO[k].desc,
                color: KIND_INFO[k].color,
                selected: r.kind === k,
                error: locked && r.kind !== k ? '개조·융합 중에는 바꿀 수 없다.' : null,
                apply: () => setKind(r, k),
              })),
            },
          ],
        };
      case 'frame':
        if (r.kind === 'monster') {
          return {
            header: '속성 · 종족',
            hint: '속성은 상성(우위 속성에게 ATK +300)과 일러스트의 색을, 종족은 실루엣과 종족 시너지를 정한다.',
            sections: [
              {
                title: '속성',
                tiles: (Object.keys(ATTRIBUTES) as Attribute[]).map((a) => ({
                  key: `attr:${a}`,
                  socket: 'attribute',
                  glyph: ATTRIBUTES[a].glyph,
                  name: ATTRIBUTES[a].name,
                  desc: `${ATTRIBUTES[a].name} 속성.`,
                  color: ATTRIBUTES[a].color,
                  selected: r.attribute === a,
                  apply: () => ({ ok: true, recipe: setAttribute(r, a) }),
                })),
              },
              {
                title: '종족',
                tiles: (Object.keys(TRIBES) as Tribe[]).map((t) => ({
                  key: `tribe:${t}`,
                  socket: 'tribe',
                  glyph: TRIBES[t].name[0],
                  name: TRIBES[t].name,
                  desc: '같은 종족이 필드에 모이면 시너지가 생긴다.',
                  color: COLORS.monster,
                  selected: r.tribe === t,
                  apply: () => ({ ok: true, recipe: setTribe(r, t) }),
                })),
              },
            ],
          };
        }
        if (r.kind === 'spell') {
          return {
            header: '마법 유형',
            hint: '지속 마법은 필드에 남아 매 턴·상시 효과를 낼 수 있다 (파워 +1).',
            sections: [
              {
                tiles: (['normal', 'continuous'] as const).map((t) => ({
                  key: `st:${t}`,
                  socket: 'spellType',
                  glyph: t === 'continuous' ? '續' : '一',
                  name: t === 'continuous' ? '지속 마법' : '일반 마법',
                  desc: t === 'continuous' ? '발동 후 필드에 남는다. 다양한 트리거를 쓸 수 있다.' : '발동하면 효과를 내고 묘지로 간다. 트리거는 「발동 시」 고정.',
                  color: COLORS.spell,
                  selected: r.spellType === t,
                  apply: () => setSpellType(r, t),
                })),
              },
            ],
          };
        }
        return {
          header: '함정 유형 · 발동 타이밍',
          hint: '함정은 정해진 타이밍에만 발동할 수 있다.',
          sections: [
            {
              title: '유형',
              tiles: (['normal', 'continuous'] as const).map((t) => ({
                key: `tt:${t}`,
                socket: 'trapType',
                glyph: t === 'continuous' ? '續' : '一',
                name: t === 'continuous' ? '지속 함정' : '일반 함정',
                desc: t === 'continuous' ? '발동 후 필드에 남는다. 두 번째 슬롯부터 다른 트리거를 쓸 수 있다.' : '한 번 발동하고 묘지로 간다.',
                color: COLORS.trap,
                selected: r.trapType === t,
                apply: () => setTrapType(r, t),
              })),
            },
            {
              title: '발동 타이밍',
              tiles: TRIGGER_MODULES.filter((t) => t.timing).map((t) => ({
                key: `tm:${t.id}`,
                socket: 'timing',
                glyph: t.glyph,
                name: t.name,
                desc: t.desc,
                color: COLORS.trap,
                selected: r.timing === t.id,
                apply: () => setTiming(r, t.id),
              })),
            },
          ],
        };
      case 'effects':
        return this.slotTiles();
      case 'keywords':
        return {
          header: '키워드 모듈',
          hint: `카드 전체에 붙는 능력. 남은 칸 ${MAX_KEYWORDS - r.keywords.length}.`,
          sections: [
            {
              tiles: KEYWORD_MODULES.filter((m) => m.hosts.includes(host)).map((m) => {
                const res = addKeyword(r, m.id);
                return {
                  key: `kw:${m.id}`,
                  socket: 'keyword',
                  glyph: m.glyph,
                  name: m.name,
                  desc: m.desc,
                  badge: `파워 +${m.pow}`,
                  color: COLORS.gold,
                  selected: r.keywords.includes(m.id),
                  error: res.ok ? null : res.error,
                  apply: () => res,
                };
              }),
            },
          ],
        };
      case 'drawbacks':
        return {
          header: '대가 모듈',
          hint: '대가는 카드를 약하게 만드는 대신 파워 예산을 되돌려 준다.',
          sections: [
            {
              tiles: DRAWBACK_MODULES.filter((m) => m.hosts.includes(host)).map((m) => {
                const res = addDrawback(r, m.id);
                return {
                  key: `db:${m.id}`,
                  socket: 'drawback',
                  glyph: m.glyph,
                  name: m.name,
                  desc: m.desc,
                  badge: `파워 −${m.relief}`,
                  color: COLORS.red,
                  selected: r.drawbacks.includes(m.id),
                  error: res.ok ? null : res.error,
                  apply: () => res,
                };
              }),
            },
          ],
        };
      case 'name':
        return {
          header: '이름 짓기',
          hint: '이름과 플레이버는 파워에 영향을 주지 않는다. 공유 코드에도 함께 담긴다.',
          sections: [],
        };
    }
  }

  private slotTiles(): { header: string; hint: string; sections: { title?: string; tiles: TileSpec[] }[] } {
    const r = this.recipe;
    const host = hostOf(r);
    const { slot, part } = this.focus;
    const s = r.slots[slot];
    const slotLabel = `슬롯 ${slot + 1}`;
    if (part === 'effect' || !s) {
      const isNew = slot >= r.slots.length;
      const tiles: TileSpec[] = EFFECT_MODULES.filter((e) => !e.hosts || e.hosts.includes(host)).map((e) => {
        const res = placeEffect(r, slot, e.id);
        const idx = isNew ? r.slots.length : slot;
        return {
          key: `ef:${e.id}`,
          socket: 'effect' as const,
          glyph: e.glyph,
          name: e.name,
          desc: e.desc,
          badge: res.ok ? `파워 ${slotPower(res.recipe, res.recipe.slots[idx], idx)}` : undefined,
          color: MOTIF_COLORS[e.motif],
          selected: !!s && s.effect === e.id,
          error: res.ok ? null : res.error,
          apply: () => res,
        };
      });
      return { header: isNew ? '효과 모듈 — 새 슬롯' : `효과 모듈 — ${slotLabel}`, hint: '효과를 새기면 트리거와 대상이 자동으로 맞춰진다. 소켓을 눌러 바꿀 수 있다.', sections: [{ tiles }] };
    }
    if (part === 'trigger') {
      const opts = triggerOptions(r, slot);
      const lockedNote = isTriggerLocked(r, slot) ? '이 슬롯의 트리거는 카드 종류 때문에 고정되어 있다. ' : '';
      const tiles: TileSpec[] = (isTriggerLocked(r, slot) ? opts : TRIGGER_MODULES.filter((t) => t.hosts.includes(host))).map((t) => {
        const res = setSlotPart(r, slot, 'trigger', t.id);
        return {
          key: `tr:${t.id}`,
          socket: 'trigger' as const,
          glyph: t.glyph,
          name: t.name,
          desc: t.desc,
          badge: `×${t.mult}`,
          color: COLORS.cyan,
          selected: slotTrigger(r, s, slot) === t.id,
          error: slotTrigger(r, s, slot) === t.id ? null : res.ok ? null : res.error,
          apply: () => res,
        };
      });
      return { header: `트리거 — ${slotLabel}`, hint: `${lockedNote}언제 효과가 일어나는가. 자주 일어날수록 파워 배율이 높다.`, sections: [{ tiles }] };
    }
    if (part === 'condition') {
      const tiles: TileSpec[] = CONDITION_MODULES.filter((c) => !c.hosts || c.hosts.includes(host)).map((c) => {
        const res = setSlotPart(r, slot, 'condition', c.id);
        return {
          key: `c:${c.id}`,
          socket: 'condition' as const,
          glyph: c.glyph,
          name: c.name,
          desc: c.desc,
          badge: `×${c.mult}`,
          color: COLORS.gold,
          selected: s.condition === c.id,
          error: res.ok ? null : res.error,
          apply: () => res,
        };
      });
      return { header: `조건 — ${slotLabel}`, hint: '조건을 걸면 효과가 덜 자주 일어나는 대신 파워가 줄어든다. 비워 둬도 된다.', sections: [{ tiles }] };
    }
    const eff = EFFECT_BY_ID.get(s.effect);
    const keys = eff?.targets ? Object.keys(eff.targets) : [];
    const tiles: TileSpec[] = keys.map((id) => {
      const tg = TARGET_BY_ID.get(id)!;
      const res = setSlotPart(r, slot, 'target', id);
      return {
        key: `tg:${id}`,
        socket: 'target' as const,
        glyph: tg.glyph,
        name: tg.name,
        desc: tg.desc,
        badge: `×${eff!.targets![id]}`,
        color: 0xeaf6ff,
        selected: s.target === id,
        error: res.ok ? null : res.error,
        apply: () => res,
      };
    });
    return { header: `대상 — ${slotLabel}`, hint: eff?.targets ? `「${eff.name}」이(가) 향할 곳. 넓게 칠수록 파워 배율이 높다.` : '이 효과는 대상을 정하지 않는다.', sections: [{ tiles }] };
  }

  private buildPalette(): void {
    const { header, hint, sections } = this.tilesFor();
    this.paletteHeader.text = header;
    this.paletteHint.text = hint;
    const content = this.palette.content;
    content.removeChildren().forEach((c) => c.destroy({ children: true }));
    let y = 0;
    for (const sec of sections) {
      if (sec.title) {
        const t = label(sec.title, 17, COLORS.gold, '900');
        t.position.set(4, y + 4);
        content.addChild(t);
        y += 34;
      }
      for (const tile of sec.tiles) {
        const v = this.tileView(tile);
        v.position.set(0, y);
        content.addChild(v);
        y += v.height + 8;
      }
      y += 10;
    }
    if (sections.length === 0) {
      const tips = [
        '· 카드 텍스트는 새긴 모듈로부터 자동으로 쓰인다.',
        '· 자동 이름은 가장 강한 효과와 대가, 속성·종족을 보고 짓는다.',
        '· 완성한 카드는 각인 도감에 기록되고, 공유 코드로 내보낼 수 있다.',
      ];
      const t = wrapText(tips.join('\n\n'), PW - 30, 17, 0xc8d4f4, 26);
      t.position.set(6, 6);
      content.addChild(t);
      y = t.height + 20;
    }
    this.palette.setContentHeight(y);
  }

  private tileView(tile: TileSpec): Container {
    const c = new Container();
    const w = PW - 16;
    const invalid = !!tile.error;
    const name = label(tile.name, 19, invalid ? 0x8a94b8 : COLORS.white, '900');
    name.position.set(62, 10);
    const desc = wrapText(tile.desc, w - 76, 14, invalid ? 0x6a7699 : 0xb8c6ec, 19);
    desc.position.set(62, 38);
    let h = 38 + desc.height + 12;
    let err: Text | null = null;
    if (invalid) {
      err = wrapText(tile.error!, w - 76, 13, 0xff7a88, 18);
      err.position.set(62, h - 4);
      h += err.height + 4;
    }
    h = Math.max(70, h);
    const g = new Graphics();
    const draw = (hover: boolean) => {
      g.clear();
      g.roundRect(0, 0, w, h, 8).fill({ color: hover && !invalid ? 0x14204a : 0x0a1028, alpha: 0.95 });
      g.roundRect(0, 0, w, h, 8).stroke({ width: tile.selected ? 2.5 : 1.2, color: tile.selected ? COLORS.gold : invalid ? 0x2a3358 : tile.color, alpha: tile.selected ? 1 : hover ? 0.95 : 0.5 });
      g.circle(32, 35, 22).fill({ color: 0x050816 }).stroke({ width: 2, color: tile.color, alpha: invalid ? 0.35 : 0.9 });
    };
    draw(false);
    const glyph = new Text({ text: tile.glyph, style: { fontFamily: FONT_TITLE, fontSize: 24, fill: tile.color }, resolution: TEXT_RES });
    glyph.anchor.set(0.5);
    glyph.position.set(32, 36);
    glyph.alpha = invalid ? 0.45 : 1;
    c.addChild(g, glyph, name, desc);
    if (err) c.addChild(err);
    if (tile.badge || tile.selected) {
      const b = label(tile.selected ? '새겨짐' : tile.badge!, 14, tile.selected ? COLORS.gold : COLORS.cyan, '700', FONT_BODY);
      b.anchor.set(1, 0);
      b.position.set(w - 12, 12);
      c.addChild(b);
    }
    c.eventMode = 'static';
    c.cursor = invalid ? 'not-allowed' : 'grab';
    c.hitArea = new Rectangle(0, 0, w, h);
    c.on('pointerover', () => {
      draw(true);
      if (!invalid) sound.play('hover', { volume: 0.25, throttleMs: 50 });
    });
    c.on('pointerout', () => draw(false));
    c.on('pointerdown', (e: FederatedPointerEvent) => {
      if (e.button !== 0 || this.busy) return;
      const p = this.toLocal(e.global);
      this.drag = { tile, view: c, ghost: null, sx: p.x, sy: p.y };
    });
    return c;
  }

  // ───────────────────────── 드래그 앤 드롭 ─────────────────────────

  private onPointerMove(e: FederatedPointerEvent): void {
    const d = this.drag;
    if (!d) return;
    const p = this.toLocal(e.global);
    if (!d.ghost) {
      const dx = p.x - d.sx;
      const dy = p.y - d.sy;
      if (Math.hypot(dx, dy) < 10) return;
      // 처음 움직임이 세로 위주면 팔레트 스크롤, 가로 위주(카드 쪽)면 모듈 끌기
      if (this.palette.dragged || Math.abs(dy) > Math.abs(dx) * 1.2 || d.tile.error) {
        this.drag = null;
        return;
      }
      this.palette.cancelDragScroll();
      d.ghost = this.makeGhost(d.tile);
      this.dragLayer.addChild(d.ghost);
      d.view.alpha = 0.4;
      sound.play('draw', { volume: 0.5 });
    }
    d.ghost.position.set(p.x, p.y);
    d.ghost.rotation = Math.sin(this.t * 6) * 0.05;
    this.drawDropGlow(this.dropTarget(p.x, p.y) !== null);
  }

  private makeGhost(tile: TileSpec): Container {
    const g = new Container();
    const ring2 = new Graphics();
    ring2.circle(0, 0, 34).fill({ color: 0x050816, alpha: 0.9 }).stroke({ width: 3, color: tile.color });
    ring2.circle(0, 0, 44).stroke({ width: 8, color: tile.color, alpha: 0.2 });
    const t = new Text({ text: tile.glyph, style: { fontFamily: FONT_TITLE, fontSize: 34, fill: tile.color, dropShadow: { color: tile.color, blur: 12, distance: 0, alpha: 0.9 } }, resolution: TEXT_RES });
    t.anchor.set(0.5);
    const n = label(tile.name, 16, COLORS.white, '700');
    n.anchor.set(0.5, 0);
    n.position.set(0, 48);
    g.addChild(ring2, t, n);
    g.scale.set(0.6);
    gsap.to(g.scale, { x: 1, y: 1, duration: 0.15, ease: 'back.out(2)' });
    return g;
  }

  /** 놓을 곳: 카드 영역이면 현재 포커스, 같은 종류의 소켓이면 그 소켓 */
  private dropTarget(x: number, y: number, tile: TileSpec | undefined = this.drag?.tile): { slot: number | null } | null {
    if (!tile) return null;
    const hw = (CARD_W * CARD_SCALE) / 2 + 40;
    const hh = (CARD_H * CARD_SCALE) / 2 + 40;
    if (Math.abs(x - CX) < hw && Math.abs(y - this.cardHolder.y) < hh) return { slot: null };
    for (const s of this.sockets) if (s.socket === tile.socket && s.rect.contains(x, y)) return { slot: s.slot };
    return null;
  }

  private drawDropGlow(on: boolean): void {
    const g = this.dropGlow;
    g.clear();
    if (!this.drag?.ghost) return;
    const w = CARD_W * CARD_SCALE + 30;
    const h = CARD_H * CARD_SCALE + 30;
    const a = on ? 0.9 : 0.35;
    g.roundRect(CX - w / 2, this.cardHolder.y - h / 2, w, h, 24).stroke({ width: on ? 4 : 2, color: this.drag.tile.color, alpha: a });
    g.roundRect(CX - w / 2 - 8, this.cardHolder.y - h / 2 - 8, w + 16, h + 16, 30).stroke({ width: 12, color: this.drag.tile.color, alpha: a * 0.18 });
  }

  private onPointerUp(e: FederatedPointerEvent): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.dropGlow.clear();
    if (!d.view.destroyed) d.view.alpha = 1;
    const p = this.toLocal(e.global);
    if (!d.ghost) {
      // 클릭: 바로 새긴다 (스크롤 드래그였다면 무시)
      if (this.palette.dragged) return;
      if (d.tile.error) {
        sound.play('error');
        this.toaster.show(d.tile.error, 'warn');
        return;
      }
      const gp = d.view.toGlobal({ x: 32, y: 35 });
      const lp = this.toLocal(gp);
      this.apply(d.tile.apply(), { x: lp.x, y: lp.y, glyph: d.tile.glyph, color: d.tile.color });
      return;
    }
    const ghost = d.ghost;
    const target = this.dropTarget(p.x, p.y, d.tile);
    if (!target) {
      gsap.to(ghost, { alpha: 0, duration: 0.15, onComplete: () => ghost.destroy({ children: true }) });
      return;
    }
    ghost.destroy({ children: true });
    let res = d.tile.apply();
    // 다른 슬롯의 소켓에 놓았다면 그 슬롯 기준으로 다시 계산
    if (target.slot !== null && target.slot !== this.focus.slot && this.step === 'effects') {
      this.focus = { slot: target.slot, part: d.tile.socket as SlotPart };
      const fresh = this.slotTiles().sections[0].tiles.find((t) => t.key === d.tile.key);
      if (fresh) res = fresh.apply();
    }
    this.apply(res, { x: p.x, y: p.y, glyph: d.tile.glyph, color: d.tile.color });
  }

  // ───────────────────────── 적용 + 연출 ─────────────────────────

  private apply(res: EditResult, fx: { x: number; y: number; glyph: string; color: number } | null, o: { quiet?: boolean } = {}): void {
    if (this.busy) return;
    if (!res.ok) {
      sound.play('error');
      this.toaster.show(res.error, 'warn');
      return;
    }
    if (JSON.stringify(res.recipe) === JSON.stringify(this.recipe)) {
      if (fx) sound.play('click', { volume: 0.4 });
      return;
    }
    this.history.push(cloneRecipe(this.recipe));
    if (this.history.length > 60) this.history.shift();
    const prev = this.recipe;
    this.recipe = res.recipe;
    if (res.dropped?.length) this.toaster.show(`새 형태에 맞지 않아 떨어져 나갔다: ${res.dropped.join(', ')}`, 'warn', 3.2);
    // 효과를 새로 새겼으면 다음 소켓으로 포커스를 옮긴다
    if (this.step === 'effects' && fx) this.advanceFocus(prev);
    this.refresh({ card: true, scan: !o.quiet });
    if (fx) this.engraveFx(fx);
    else if (!o.quiet) sound.play('unengrave', { volume: 0.7 });
    else sound.play('position', { volume: 0.5 });
  }

  private advanceFocus(prev: Recipe): void {
    const r = this.recipe;
    const { slot, part } = this.focus;
    if (part === 'effect' && r.slots.length > prev.slots.length) {
      const eff = EFFECT_BY_ID.get(r.slots[slot]?.effect ?? '');
      this.focus = { slot, part: isTriggerLocked(r, slot) ? (eff?.targets ? 'target' : 'condition') : 'trigger' };
    }
  }

  private engraveFx(fx: { x: number; y: number; glyph: string; color: number }): void {
    sound.play('engrave', { volume: 0.8 });
    const g = new Text({ text: fx.glyph, style: { fontFamily: FONT_TITLE, fontSize: 52, fill: fx.color, dropShadow: { color: fx.color, blur: 18, distance: 0, alpha: 1 } }, resolution: TEXT_RES });
    g.anchor.set(0.5);
    g.position.set(fx.x, fx.y);
    this.fxLayer.addChild(g);
    const tx = CX;
    const ty = this.cardHolder.y;
    gsap
      .timeline({ onComplete: () => g.destroy() })
      .to(g, { x: tx, y: ty, duration: 0.28, ease: 'power3.in' })
      .to(g.scale, { x: 2.6, y: 2.6, duration: 0.3, ease: 'power2.out' }, '>')
      .to(g, { alpha: 0, duration: 0.3 }, '<');
    gsap.delayedCall(0.28, () => {
      ring(this.fxLayer, tx, ty, fx.color, 40, 320, 0.55, 6);
      burst(this.fxLayer, tx, ty, fx.color, 26, 300, 6);
      gsap.fromTo(this.cardHolder.scale, { x: 1.04, y: 1.04 }, { x: 1, y: 1, duration: 0.35, ease: 'back.out(2)' });
    });
  }

  // ───────────────────────── 카드 둘레 문양 ─────────────────────────

  private runeSpecs(): { key: string; glyph: string; color: number }[] {
    const r = this.recipe;
    const out: { key: string; glyph: string; color: number }[] = [];
    out.push({ key: `kind:${r.kind}`, glyph: KIND_INFO[r.kind].glyph, color: KIND_INFO[r.kind].color });
    if (r.kind === 'monster') out.push({ key: `attr:${r.attribute}`, glyph: ATTRIBUTES[r.attribute].glyph, color: ATTRIBUTES[r.attribute].color });
    if (r.kind === 'trap') out.push({ key: `tm:${r.timing}`, glyph: TRIGGER_BY_ID.get(r.timing)?.glyph ?? '', color: COLORS.trap });
    r.slots.forEach((s, i) => {
      const trig = TRIGGER_BY_ID.get(slotTrigger(r, s, i));
      const eff = EFFECT_BY_ID.get(s.effect);
      if (trig && !(r.kind === 'trap' && i === 0)) out.push({ key: `s${i}t:${trig.id}`, glyph: trig.glyph, color: COLORS.cyan });
      if (s.condition) out.push({ key: `s${i}c:${s.condition}`, glyph: CONDITION_BY_ID.get(s.condition)?.glyph ?? '', color: COLORS.gold });
      if (eff) out.push({ key: `s${i}e:${eff.id}`, glyph: eff.glyph, color: MOTIF_COLORS[eff.motif] });
      if (s.target) out.push({ key: `s${i}g:${s.target}`, glyph: TARGET_BY_ID.get(s.target)?.glyph ?? '', color: 0xeaf6ff });
    });
    for (const k of r.keywords) out.push({ key: `k:${k}`, glyph: KEYWORD_BY_ID.get(k)?.glyph ?? '', color: COLORS.gold });
    for (const d of r.drawbacks) out.push({ key: `d:${d}`, glyph: DRAWBACK_BY_ID.get(d)?.glyph ?? '', color: COLORS.red });
    return out;
  }

  private syncRunes(): void {
    const specs = this.runeSpecs();
    const keys = new Set(specs.map((s) => s.key));
    for (const [k, rune] of this.runes) {
      if (keys.has(k)) continue;
      this.runes.delete(k);
      const v = rune.view;
      gsap.to(v, { alpha: 0, duration: 0.3, onComplete: () => v.destroy({ children: true }) });
      gsap.to(v.scale, { x: 0.3, y: 0.3, duration: 0.3 });
    }
    const n = specs.length;
    specs.forEach((s, i) => {
      const target = (i / Math.max(1, n)) * Math.PI * 2;
      let rune = this.runes.get(s.key);
      if (!rune) {
        const v = new Container();
        const halo = new Graphics().circle(0, 0, 22).fill({ color: s.color, alpha: 0.08 }).stroke({ width: 1.2, color: s.color, alpha: 0.5 });
        const t = new Text({ text: s.glyph, style: { fontFamily: FONT_TITLE, fontSize: 26, fill: s.color, dropShadow: { color: s.color, blur: 10, distance: 0, alpha: 0.9 } }, resolution: TEXT_RES });
        t.anchor.set(0.5);
        v.addChild(halo, t);
        this.runeLayer.addChild(v);
        const engrave = new EngraveFilter(s.color);
        v.filters = [engrave.filter];
        rune = { view: v, angle: target, target, engrave };
        this.runes.set(s.key, rune);
        const r2 = rune;
        const o = { p: 0 };
        gsap.to(o, {
          p: 1,
          duration: 0.9,
          ease: 'power1.inOut',
          onUpdate: () => {
            if (r2.engrave) r2.engrave.progress = o.p;
          },
          onComplete: () => {
            if (!v.destroyed) v.filters = [];
            r2.engrave = null;
          },
        });
      }
      rune.target = target;
    });
  }

  // ───────────────────────── 카드 텍스트 · 게이지 · 안내 ─────────────────────────

  private buildText(): void {
    const c = this.textArea.content;
    c.removeChildren().forEach((x) => x.destroy({ children: true }));
    const def = compileRecipe(this.recipe);
    let y = 0;
    const nm = label(def.name, 20, COLORS.white, '900');
    nm.position.set(4, y);
    c.addChild(nm);
    y += 30;
    const lines = describeCard(def);
    const body = wrapText(lines.length ? lines.join('\n') : '(효과 없음)', TW - 16, 15, lines.length ? 0xdfe8ff : COLORS.dim, 22);
    body.position.set(4, y);
    c.addChild(body);
    y += body.height + 12;
    const fl = wrapText(`“${def.flavor}”`, TW - 16, 13, 0x8792b8, 19);
    fl.style.fontStyle = 'italic';
    fl.position.set(4, y);
    c.addChild(fl);
    y += fl.height + 18;
    const ph = label('파워 내역', 16, COLORS.gold, '900');
    ph.position.set(4, y);
    c.addChild(ph);
    y += 28;
    for (const l of this.validation.power.lines) {
      const a = label(l.label, 14, 0xb8c6ec, '400');
      a.position.set(4, y);
      const maxW = TW - 70;
      if (a.width > maxW) a.scale.set(maxW / a.width);
      const b = label(l.pow > 0 ? `+${l.pow}` : String(l.pow), 14, l.pow < 0 ? 0xff7a88 : COLORS.cyan, '700');
      b.anchor.set(1, 0);
      b.position.set(TW - 14, y);
      c.addChild(a, b);
      y += 22;
    }
    this.textArea.setContentHeight(y + 10);
  }

  private updateMessage(): void {
    const v = this.validation;
    if (v.ok) {
      this.message.text = '각인할 준비가 되었다.';
      this.message.style.fill = COLORS.green;
    } else {
      this.message.text = v.errors.slice(0, 2).join('\n');
      this.message.style.fill = v.power.overBudget ? COLORS.red : 0xffb36b;
    }
    this.confirmBtn.setEnabled(v.ok && !this.busy);
  }

  private drawGauge(): void {
    const p = this.validation.power;
    const g = this.gaugeG;
    g.clear();
    const max = Math.max(45, p.gross + 5, p.cap + 6);
    const X = (v: number) => GX0 + (Math.max(0, Math.min(max, v)) / max) * (GX1 - GX0);
    const h = 22;
    g.roundRect(GX0, GY, GX1 - GX0, h, 6).fill({ color: 0x060a1c }).stroke({ width: 1.5, color: 0x2a3a78 });
    // 코스트 구간
    const zoneColors = [0x1a3a40, 0x1a3050, 0x22305a, 0x2a2a5a, 0x3a2050, 0x401a30];
    let prev = 0;
    for (let i = 0; i <= COST_STEPS.length; i++) {
      const lim = i < COST_STEPS.length ? COST_STEPS[i] : max;
      g.rect(X(prev) + 1, GY + 1, Math.max(0, X(lim) - X(prev) - 1), h - 2).fill({ color: zoneColors[i], alpha: 0.5 });
      prev = lim;
    }
    // 총 파워(대가로 상쇄된 부분)는 빗금, 순 파워는 채움
    const over = p.overBudget;
    const netCol = over ? COLORS.red : COLORS.cyan;
    if (this.disp.gross > this.disp.net) {
      g.rect(X(this.disp.net), GY + 4, X(this.disp.gross) - X(this.disp.net), h - 8).fill({ color: COLORS.red, alpha: 0.18 });
      for (let x = X(this.disp.net); x < X(this.disp.gross); x += 8) g.moveTo(x, GY + h - 4).lineTo(Math.min(x + 6, X(this.disp.gross)), GY + 4);
      g.stroke({ width: 1.2, color: COLORS.red, alpha: 0.6 });
    }
    g.roundRect(GX0 + 1, GY + 3, Math.max(0, X(this.disp.net) - GX0 - 2), h - 6, 4).fill({ color: netCol, alpha: 0.85 });
    g.roundRect(GX0 + 1, GY + 3, Math.max(0, X(this.disp.net) - GX0 - 2), 4, 2).fill({ color: 0xffffff, alpha: 0.4 });
    // 예산 한계선
    const cx = X(p.cap);
    g.rect(cx - 1.5, GY - 10, 3, h + 20).fill({ color: COLORS.red });
    g.poly([cx - 7, GY - 16, cx + 7, GY - 16, cx, GY - 8]).fill({ color: COLORS.red });
    for (const s of COST_STEPS) {
      if (s >= max) continue;
      g.rect(X(s) - 0.5, GY, 1, h).fill({ color: 0xffffff, alpha: 0.25 });
    }
  }

  private layoutGaugeLabels(): void {
    const p = this.validation.power;
    const c = this.gaugeLabels;
    c.removeChildren().forEach((x) => x.destroy());
    const max = Math.max(45, p.gross + 5, p.cap + 6);
    const X = (v: number) => GX0 + (Math.max(0, Math.min(max, v)) / max) * (GX1 - GX0);
    let prev = 0;
    for (let i = 0; i <= COST_STEPS.length; i++) {
      const lim = i < COST_STEPS.length ? Math.min(COST_STEPS[i], max) : max;
      if (X(lim) - X(prev) > 26) {
        const t = new Text({ text: `${i}`, style: { fontFamily: FONT_NUM, fontSize: 13, fontWeight: '900', fill: p.cost === i ? COLORS.cyan : 0x56628c }, resolution: TEXT_RES });
        t.anchor.set(0.5, 0);
        t.position.set((X(prev) + X(lim)) / 2, GY + 28);
        c.addChild(t);
      }
      prev = lim;
      if (lim >= max) break;
    }
    const cap = label(`예산 ${p.cap}`, 13, COLORS.red, '700');
    cap.anchor.set(0.5, 1);
    cap.position.set(X(p.cap), GY - 17);
    c.addChild(cap);
    const ct = label('코스트', 12, 0x56628c, '400');
    ct.anchor.set(1, 0);
    ct.position.set(GX0 - 6, GY + 28);
    c.addChild(ct);
    this.gaugeTop.text = p.relief > 0 ? `파워 ${p.gross}  −  대가 ${p.relief}  =  ${p.net}` : `파워 ${p.net}`;
    this.gaugeTop.style.fill = p.overBudget ? COLORS.red : COLORS.white;
    this.gaugeRight.text = `${p.cost} 에너지 · ${RARITY_NAMES[p.rarity]}`;
    this.gaugeRight.style.fill = RARITY_COLORS[p.rarity];
  }

  // ───────────────────────── 실행 취소 · 초기화 · 취소 ─────────────────────────

  private undo(): void {
    if (this.busy || this.history.length === 0) return;
    this.recipe = this.history.pop()!;
    this.textTimer?.kill();
    this.textTimer = null;
    if (this.step === 'name') {
      this.nameField?.setValue(this.recipe.name);
      this.flavorField?.setValue(this.recipe.flavor);
    }
    sound.play('unengrave', { volume: 0.6 });
    this.refresh({ card: true, scan: true });
  }

  private requestReset(): void {
    if (this.busy) return;
    const base = this.opts.base ? cloneRecipe(this.opts.base) : blankRecipe('monster');
    this.confirm('처음으로 되돌릴까?', this.opts.base ? '이번에 바꾼 모든 모듈을 되돌린다.' : '새긴 모듈을 모두 지우고 백지로 돌아간다.', '되돌리기', () => {
      this.history.push(cloneRecipe(this.recipe));
      this.recipe = base;
      this.nameField?.setValue(base.name);
      this.flavorField?.setValue(base.flavor);
      this.focus = { slot: 0, part: 'effect' };
      sound.play('unengrave');
      this.refresh({ card: true, scan: true });
    });
  }

  private requestCancel(): void {
    if (this.busy) return;
    if (JSON.stringify(this.recipe) === this.initial) {
      this.opts.onCancel();
      return;
    }
    const lose = this.opts.mode === 'sandbox' ? '새긴 모듈은 사라진다.' : '새긴 모듈은 사라지고, 재료와 파편은 소모되지 않는다.';
    this.confirm('각인을 그만둘까?', lose, '그만두기', () => this.opts.onCancel());
  }

  private confirm(title: string, body: string, ok: string, onOk: () => void): void {
    if (this.dialog) return;
    this.setFieldsVisible(false);
    const close = () => {
      this.dialog?.destroy();
      this.dialog = null;
      this.setFieldsVisible(true);
    };
    this.dialog = new Dialog(title, body, [
      {
        label: ok,
        color: COLORS.magenta,
        onClick: () => {
          close();
          onOk();
        },
      },
      { label: '계속 각인', onClick: close },
    ]);
    this.overlay.addChild(this.dialog);
  }

  private setFieldsVisible(v: boolean): void {
    this.nameField?.setVisible(v);
    this.flavorField?.setVisible(v);
  }

  private openCodexPicker(): void {
    if (this.busy || this.codex) return;
    this.setFieldsVisible(false);
    this.codex = new CodexScreen(this.gameApp, {
      mode: 'pick',
      onPick: (recipe) => {
        this.closeCodex();
        const r = cloneRecipe(recipe);
        // 떼어낸 대가는 그 카드에 치른 값이므로 본을 떠 올 때는 따라오지 않는다
        r.removed = [];
        this.apply({ ok: true, recipe: r }, { x: CX, y: CY, glyph: KIND_INFO[r.kind].glyph, color: COLORS.gold });
        this.toaster.show(`「${displayName(r)}」을(를) 본으로 불러왔다.`, 'good');
      },
      onClose: () => this.closeCodex(),
    });
    this.overlay.addChild(this.codex);
  }

  private closeCodex(): void {
    this.codex?.destroy();
    this.codex = null;
    this.setFieldsVisible(true);
  }

  private onKey(e: KeyboardEvent): void {
    if (this.dialog || this.codex || this.busy) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.requestCancel();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      this.undo();
    }
  }

  // ───────────────────────── 각인 의식 ─────────────────────────

  private async forge(): Promise<void> {
    if (this.busy) return;
    const v = validateRecipe(this.recipe);
    if (!v.ok) {
      sound.play('error');
      this.toaster.show(v.errors[0], 'warn');
      return;
    }
    this.busy = true;
    this.confirmBtn.setEnabled(false);
    this.drag = null;
    this.setFieldsVisible(false);
    this.stage.interactiveChildren = false;
    const recipe = cloneRecipe(this.recipe);
    const def = compileRecipe(recipe);
    const rc = RARITY_COLORS[def.rarity] ?? COLORS.gold;
    const wait = (s: number) => new Promise<void>((res) => gsap.delayedCall(s, res));
    // 1) 주변이 어두워지고 카드가 작업대 한가운데로
    for (const ch of this.stage.children) if (ch !== this.cardHolder && ch !== this.runeLayer) gsap.to(ch, { alpha: 0, duration: 0.5 });
    gsap.to(this.cardHolder, { x: W / 2, y: H * 0.46, duration: 0.8, ease: 'power2.inOut' });
    gsap.to(this.cardHolder.scale, { x: 1.12, y: 1.12, duration: 0.8, ease: 'power2.inOut' });
    // 2) 문양이 소용돌이치며 카드로 빨려 든다
    const runes = [...this.runes.values()];
    runes.forEach((r, i) => {
      gsap.to(r.view, { x: W / 2, y: H * 0.46, alpha: 0, duration: 0.7, delay: 0.5 + i * 0.05, ease: 'power3.in' });
      gsap.to(r.view.scale, { x: 0.2, y: 0.2, duration: 0.7, delay: 0.5 + i * 0.05 });
    });
    this.runes.clear();
    sound.play('engrave');
    await wait(0.8 + runes.length * 0.05);
    // 3) 섬광 + 각인 셰이더로 카드 전체가 새로 새겨진다
    const cv = this.cardView;
    if (!cv) return;
    const flash = new Graphics().rect(0, 0, W, H).fill({ color: 0xffffff });
    flash.blendMode = 'add';
    this.fxLayer.addChild(flash);
    gsap.fromTo(flash, { alpha: 0.85 }, { alpha: 0, duration: 0.6, onComplete: () => flash.destroy() });
    sound.play('forge');
    const engrave = new EngraveFilter(rc);
    cv.filters = [engrave.filter];
    const o = { p: 0 };
    const big = def.rarity === 'ultra' || def.rarity === 'secret';
    ring(this.fxLayer, W / 2, H * 0.46, rc, 60, 700, 0.9, 10);
    burst(this.fxLayer, W / 2, H * 0.46, rc, big ? 90 : 50, big ? 700 : 480, big ? 10 : 7);
    await new Promise<void>((res) =>
      gsap.to(o, {
        p: 1,
        duration: 1.3,
        ease: 'power1.inOut',
        onUpdate: () => {
          engrave.progress = o.p;
          engrave.time = this.t;
        },
        onComplete: res,
      }),
    );
    if (!cv.destroyed) cv.filters = [];
    if (big) {
      ring(this.fxLayer, W / 2, H * 0.46, 0xffffff, 40, 900, 1.1, 14);
      burst(this.fxLayer, W / 2, H * 0.46, 0xffffff, 40, 600, 6);
      gsap.fromTo(this, { x: -8 }, { x: 0, duration: 0.4, ease: 'elastic.out(1, 0.3)' });
    }
    // 4) 이름과 레어도
    const nm = new Text({ text: def.name, style: { fontFamily: FONT_TITLE, fontSize: 54, fill: COLORS.white, letterSpacing: 4, dropShadow: { color: rc, blur: 22, distance: 0, alpha: 1 } }, resolution: TEXT_RES });
    nm.anchor.set(0.5);
    nm.position.set(W / 2, 110);
    const rar = new Text({ text: `${RARITY_NAMES[def.rarity]}  ·  ${def.cost} 에너지  ·  각인 완료`, style: { fontFamily: FONT_BODY, fontSize: 24, fontWeight: '900', fill: rc, letterSpacing: 3 }, resolution: TEXT_RES });
    rar.anchor.set(0.5);
    rar.position.set(W / 2, 170);
    const ok = new HoloButton('확인', 300, 76, rc, () => this.opts.onDone(recipe), 30);
    ok.position.set(W / 2, H - 90);
    this.fxLayer.addChild(nm, rar, ok);
    gsap.fromTo(nm, { alpha: 0, y: 80 }, { alpha: 1, y: 110, duration: 0.5, ease: 'power3.out' });
    gsap.fromTo(rar, { alpha: 0 }, { alpha: 1, duration: 0.5, delay: 0.2 });
    gsap.fromTo(ok, { alpha: 0 }, { alpha: 1, duration: 0.4, delay: 0.5 });
  }

  // ───────────────────────── 매 프레임 ─────────────────────────

  private tick(dt: number): void {
    this.t += dt / 60;
    this.bg.tick(dt);
    if (!this.busy) this.cardHolder.y = CY + Math.sin(this.t * 1.2) * 8;
    this.cardView?.tick(dt);
    // 문양 회전
    const spin = this.t * 0.12;
    const k = Math.min(1, 0.12 * dt);
    const ry = (CARD_H * CARD_SCALE) / 2 + 26;
    const rx = (CARD_W * CARD_SCALE) / 2 + 52;
    for (const r of this.runes.values()) {
      let d = r.target - r.angle;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      r.angle += d * k;
      const a = r.angle + spin;
      r.view.position.set(CX + Math.cos(a) * rx, this.cardHolder.y + Math.sin(a) * ry);
      if (r.engrave) r.engrave.time = this.t;
    }
    // 게이지 수치를 부드럽게
    const p = this.validation.power;
    const kk = Math.min(1, 0.18 * dt);
    const dn = p.net - this.disp.net;
    const dg = p.gross - this.disp.gross;
    if (Math.abs(dn) > 0.01 || Math.abs(dg) > 0.01 || this.gaugeDirty) {
      this.disp.net += dn * kk;
      this.disp.gross += dg * kk;
      this.drawGauge();
      if (this.gaugeDirty) this.layoutGaugeLabels();
      this.gaugeDirty = false;
    }
  }

  private gaugeDirty = true;

  override destroy(): void {
    this.stopTick();
    window.removeEventListener('keydown', this.keyHandler);
    this.gameApp.app.stage.off('pointerup', this.stageUp);
    this.gameApp.app.stage.off('pointerupoutside', this.stageUp);
    this.textTimer?.kill();
    this.nameField?.destroy();
    this.flavorField?.destroy();
    this.dialog?.destroy();
    this.codex?.destroy();
    gsap.killTweensOf(this.cardHolder);
    gsap.killTweensOf(this.cardHolder.scale);
    super.destroy({ children: true });
  }
}
