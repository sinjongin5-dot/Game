/**
 * 각인소: 런 중에 들르는 작업실. 백지 카드와 각인 파편으로
 *  - 새 각인 (백지 1장)        - 개조: 모듈 교체 (파편 2)
 *  - 대가 제거 (파편 4)        - 융합: 두 카드를 하나로 (파편 3)
 * 결과는 곧바로 런의 덱에 반영되고 각인 도감에 기록된다.
 */
import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from 'pixi.js';
import gsap from 'gsap';
import type { GameApp } from '../render/app';
import { CARD_H, CardView } from '../render/cardView';
import { COLORS, FONT_BODY, FONT_NUM, FONT_TITLE, H, TEXT_RES, W } from '../render/theme';
import { HoloButton, burst, holoPanel, ring } from '../render/widgets';
import { Chip, Dialog, ScrollArea, Toaster, WorkbenchBackground, addTicker, label, wrapText } from '../render/uiKit';
import { sound } from '../audio/sound';
import { music } from '../audio/music';
import { getCardDef } from '../data/cards';
import { DRAWBACK_BY_ID } from '../data/inscription/modules';
import { computePower, fuseRecipes, removeDrawback, validateRecipe, type Recipe } from '../inscription/recipe';
import { recipeOf } from '../inscription/registry';
import { recordInCodex } from '../inscription/codex';
import { InscriptionScreen, type EditorOptions } from './inscriptionScreen';
import { CodexScreen } from './codexScreen';

/** 기본 비용 (유물로 깎일 수 있다: run/runState.workshopCosts) */
export const WORKSHOP_COSTS = { new: 1, modify: 2, unbind: 4, fuse: 3 } as const;

export type WorkshopCosts = { new: number; modify: number; unbind: number; fuse: number };

/** 각인소가 다루는 런 자원 (RunState 가 그대로 들어온다) */
export interface WorkshopRun {
  deck: string[];
  blanks: number;
  shards: number;
}

export interface WorkshopOptions {
  costs: WorkshopCosts;
  leaveLabel: string;
  /** 자원·덱이 바뀔 때마다 (자동 저장) */
  onChange: () => void;
  onLeave: () => void;
}

type Service = 'new' | 'modify' | 'unbind' | 'fuse';

interface ServiceInfo {
  id: Service;
  glyph: string;
  name: string;
  desc: string;
  cost: (c: WorkshopCosts) => string;
  color: number;
}

const SERVICES: ServiceInfo[] = [
  { id: 'new', glyph: '新', name: '새 각인', desc: '백지 카드에 모듈을 새겨 새로운 카드를 만들고 덱에 넣는다.', cost: (c) => `백지 카드 ${c.new}장`, color: COLORS.cyan },
  { id: 'modify', glyph: '改', name: '개조', desc: '덱의 각인 카드 한 장의 모듈을 바꿔 새긴다. 종류는 바꿀 수 없다.', cost: (c) => `각인 파편 ${c.modify}`, color: COLORS.gold },
  { id: 'unbind', glyph: '解', name: '대가 제거', desc: '각인 카드에 붙은 대가 하나를 떼어낸다. 예산은 그대로, 코스트는 다시 계산된다.', cost: (c) => `각인 파편 ${c.unbind}`, color: COLORS.red },
  { id: 'fuse', glyph: '融', name: '융합', desc: '각인 카드 두 장을 하나로. 첫 카드의 틀에 두 카드의 효과를 모은다.', cost: (c) => `각인 파편 ${c.fuse}`, color: COLORS.magenta },
];

const DECK_SCALE = 0.6;
const CELL_W = 172;
const CELL_H = 238;
const DECK_X = 70;
const DECK_Y = 660;
const DECK_W = 1500;
const DECK_H = 400;

export class WorkshopHub extends Container {
  private bg = new WorkbenchBackground(W / 2, H * 0.4, COLORS.gold);
  private main = new Container();
  private resText!: Text;
  private serviceViews = new Map<Service, { panel: Container; note: Text; draw: (hover: boolean) => void }>();
  private deckArea = new ScrollArea(DECK_W, DECK_H);
  private deckLabel!: Text;
  private prompt!: Text;
  private cancelPick!: Chip;
  private deckViews: { view: CardView; deckIndex: number }[] = [];
  private picking: { service: Service; first: number | null } | null = null;
  private fx = new Container();
  private toaster = new Toaster(70);
  private editor: InscriptionScreen | null = null;
  private codex: CodexScreen | null = null;
  private dialog: Dialog | null = null;
  private stopTick: () => void;
  private keyHandler: (e: KeyboardEvent) => void;

  constructor(
    private gameApp: GameApp,
    private run: WorkshopRun,
    private opts: WorkshopOptions,
  ) {
    super();
    music.play('workshop', 1.5);
    this.addChild(this.bg, this.main, this.fx, this.toaster);
    this.build();
    this.refresh();
    this.keyHandler = (e: KeyboardEvent) => {
      if (this.editor || this.codex || this.dialog) return;
      if (e.key === 'Escape' && this.picking) {
        e.preventDefault();
        this.endPick();
      }
    };
    window.addEventListener('keydown', this.keyHandler);
    this.stopTick = addTicker(gameApp.app, (dt) => {
      if (!this.editor && !this.codex) this.bg.tick(dt);
    });
    this.main.alpha = 0;
    gsap.to(this.main, { alpha: 1, duration: 0.5 });
  }

  private build(): void {
    const title = new Text({ text: '각인소', style: { fontFamily: FONT_TITLE, fontSize: 64, fill: COLORS.white, letterSpacing: 8, dropShadow: { color: COLORS.gold, blur: 22, distance: 0, alpha: 0.8 } }, resolution: TEXT_RES });
    title.position.set(70, 40);
    const sub = wrapText('탑의 층계참마다 숨어 있는 각인사의 작업실. 백지 카드와 각인 파편을 내면 카드를 새기거나 고쳐 준다.', 980, 19, COLORS.dim, 28);
    sub.position.set(74, 124);
    this.main.addChild(title, sub);
    // 보유 자원
    const rp = holoPanel(470, 110, COLORS.gold, 0.9);
    rp.position.set(W - 540, 40);
    this.resText = new Text({ text: '', style: { fontFamily: FONT_BODY, fontSize: 24, fontWeight: '900', fill: COLORS.white, lineHeight: 38 }, resolution: TEXT_RES });
    this.resText.position.set(W - 510, 56);
    this.main.addChild(rp, this.resText);
    // 서비스
    SERVICES.forEach((s, i) => this.buildService(s, 70 + i * 450, 200));
    // 덱 영역
    this.deckLabel = label('', 22, COLORS.gold, '900');
    this.deckLabel.position.set(DECK_X, DECK_Y - 46);
    this.prompt = label('', 22, COLORS.cyan, '900');
    this.prompt.position.set(DECK_X + 460, DECK_Y - 46);
    this.cancelPick = new Chip('고르기 취소', 140, 40, COLORS.magenta, () => this.endPick(), 16);
    this.cancelPick.position.set(DECK_X + DECK_W - 140, DECK_Y - 52);
    this.cancelPick.visible = false;
    this.deckArea.position.set(DECK_X, DECK_Y);
    this.main.addChild(this.deckLabel, this.prompt, this.cancelPick, this.deckArea);
    // 하단 버튼
    const codex = new HoloButton('각인 도감', 260, 68, COLORS.gold, () => this.openCodex(), 24);
    codex.position.set(W - 190, 820);
    const leave = new HoloButton(this.opts.leaveLabel, 300, 76, COLORS.cyan, () => this.leave(), 26);
    leave.position.set(W - 210, 960);
    this.main.addChild(codex, leave);
  }

  private buildService(s: ServiceInfo, x: number, y: number): void {
    const w = 420;
    const h = 330;
    const c = new Container();
    c.position.set(x, y);
    const g = new Graphics();
    const draw = (hover: boolean) => {
      g.clear();
      const enabled = this.serviceReason(s.id) === null;
      const col = enabled ? s.color : 0x3a4466;
      g.roundRect(0, 0, w, h, 14).fill({ color: hover && enabled ? 0x111a40 : 0x080d22, alpha: 0.94 });
      g.roundRect(0, 0, w, h, 14).stroke({ width: hover && enabled ? 3 : 1.8, color: col, alpha: enabled ? 0.95 : 0.6 });
      if (hover && enabled) g.roundRect(-5, -5, w + 10, h + 10, 18).stroke({ width: 10, color: col, alpha: 0.16 });
      g.circle(w / 2, 86, 54).fill({ color: 0x03050f }).stroke({ width: 2, color: col, alpha: 0.8 });
    };
    const glyph = new Text({ text: s.glyph, style: { fontFamily: FONT_TITLE, fontSize: 60, fill: s.color, dropShadow: { color: s.color, blur: 16, distance: 0, alpha: 0.9 } }, resolution: TEXT_RES });
    glyph.anchor.set(0.5);
    glyph.position.set(w / 2, 88);
    const name = new Text({ text: s.name, style: { fontFamily: FONT_TITLE, fontSize: 32, fill: COLORS.white }, resolution: TEXT_RES });
    name.anchor.set(0.5, 0);
    name.position.set(w / 2, 152);
    const desc = wrapText(s.desc, w - 50, 16, 0xb8c6ec, 23);
    desc.position.set(25, 200);
    const cost = new Text({ text: s.cost(this.opts.costs), style: { fontFamily: FONT_NUM, fontSize: 17, fontWeight: '900', fill: s.color }, resolution: TEXT_RES });
    cost.anchor.set(0.5, 0);
    cost.position.set(w / 2, 266);
    const note = label('', 14, COLORS.red, '700');
    note.anchor.set(0.5, 0);
    note.position.set(w / 2, 296);
    c.addChild(g, glyph, name, desc, cost, note);
    c.eventMode = 'static';
    c.cursor = 'pointer';
    c.hitArea = new Rectangle(0, 0, w, h);
    c.on('pointerover', () => {
      draw(true);
      sound.play('hover', { volume: 0.4 });
    });
    c.on('pointerout', () => draw(false));
    c.on('pointertap', (e: FederatedPointerEvent) => {
      if (e.button !== 0) return;
      this.useService(s.id);
    });
    draw(false);
    this.main.addChild(c);
    this.serviceViews.set(s.id, { panel: c, note, draw });
  }

  // ───────────────────────── 상태 ─────────────────────────

  private inscribedIndices(): number[] {
    return this.run.deck.map((id, i) => (id.startsWith('insc_') && recipeOf(id) ? i : -1)).filter((i) => i >= 0);
  }

  /** 서비스를 쓸 수 없는 이유 (쓸 수 있으면 null) */
  private serviceReason(s: Service): string | null {
    const r = this.run;
    const insc = this.inscribedIndices();
    switch (s) {
      case 'new':
        return r.blanks >= this.opts.costs.new ? null : '백지 카드가 없다';
      case 'modify':
        if (insc.length === 0) return '덱에 각인 카드가 없다';
        return r.shards >= this.opts.costs.modify ? null : '파편이 모자라다';
      case 'unbind':
        if (!insc.some((i) => (recipeOf(r.deck[i])?.drawbacks.length ?? 0) > 0)) return '대가가 붙은 각인 카드가 없다';
        return r.shards >= this.opts.costs.unbind ? null : '파편이 모자라다';
      case 'fuse':
        if (insc.length < 2) return '각인 카드가 2장 필요하다';
        return r.shards >= this.opts.costs.fuse ? null : '파편이 모자라다';
    }
  }

  private refresh(): void {
    // 각인·개조·융합·대가 제거 뒤에는 항상 여기를 지난다 → 자동 저장
    this.opts.onChange();
    this.resText.text = `백지 카드  ×${this.run.blanks}\n각인 파편  ×${this.run.shards}`;
    for (const s of SERVICES) {
      const v = this.serviceViews.get(s.id)!;
      v.note.text = this.serviceReason(s.id) ?? '';
      v.draw(false);
    }
    this.buildDeck();
  }

  private buildDeck(): void {
    const content = this.deckArea.content;
    content.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.deckViews = [];
    const idx = this.inscribedIndices();
    this.deckLabel.text = `덱의 각인 카드  ${idx.length}장  (덱 ${this.run.deck.length}장)`;
    const cols = Math.floor(DECK_W / CELL_W);
    idx.forEach((deckIndex, i) => {
      const def = getCardDef(this.run.deck[deckIndex]);
      const v = new CardView(-5000 - i, def);
      v.scale.set(DECK_SCALE);
      v.position.set((i % cols) * CELL_W + CELL_W / 2, Math.floor(i / cols) * CELL_H + (CARD_H * DECK_SCALE) / 2 + 8);
      v.eventMode = 'static';
      v.tiltEnabled = false;
      v.on('pointerover', () => {
        if (this.pickable(deckIndex)) gsap.to(v.scale, { x: DECK_SCALE * 1.08, y: DECK_SCALE * 1.08, duration: 0.12 });
      });
      v.on('pointerout', () => gsap.to(v.scale, { x: DECK_SCALE, y: DECK_SCALE, duration: 0.12 }));
      v.on('pointertap', (e: FederatedPointerEvent) => {
        if (e.button !== 0 || this.deckArea.dragged) return;
        this.onDeckCard(deckIndex);
      });
      content.addChild(v);
      this.deckViews.push({ view: v, deckIndex });
    });
    if (idx.length === 0) {
      const t = wrapText('아직 덱에 각인 카드가 없다. 백지 카드로 첫 각인을 해 보자.', DECK_W - 40, 20, COLORS.dim, 30);
      t.position.set(10, 20);
      content.addChild(t);
    }
    this.deckArea.setContentHeight(Math.ceil(idx.length / cols) * CELL_H + 10);
    this.updatePickHighlights();
  }

  private pickable(deckIndex: number): boolean {
    const p = this.picking;
    if (!p) return false;
    if (p.service === 'unbind') return (recipeOf(this.run.deck[deckIndex])?.drawbacks.length ?? 0) > 0;
    if (p.service === 'fuse') return p.first !== deckIndex;
    return true;
  }

  private updatePickHighlights(): void {
    const p = this.picking;
    for (const { view, deckIndex } of this.deckViews) {
      const can = this.pickable(deckIndex);
      view.setHighlight(p?.first === deckIndex ? 'selected' : p && can ? 'playable' : null);
      view.alpha = p && !can && p.first !== deckIndex ? 0.4 : 1;
      view.cursor = can ? 'pointer' : 'default';
    }
    this.cancelPick.visible = !!p;
    if (!p) this.prompt.text = '';
    else if (p.service === 'modify') this.prompt.text = '개조할 카드를 고른다';
    else if (p.service === 'unbind') this.prompt.text = '대가를 떼어낼 카드를 고른다';
    else this.prompt.text = p.first === null ? '융합의 바탕이 될 카드(틀)를 고른다' : '함께 녹여 넣을 두 번째 카드를 고른다';
  }

  private endPick(): void {
    this.picking = null;
    this.updatePickHighlights();
  }

  // ───────────────────────── 서비스 ─────────────────────────

  private useService(s: Service): void {
    if (this.editor || this.codex || this.dialog) return;
    const reason = this.serviceReason(s);
    if (reason) {
      sound.play('error');
      this.toaster.show(reason, 'warn');
      return;
    }
    sound.play('click');
    if (s === 'new') {
      this.openEditor({
        mode: 'new',
        title: '새 각인',
        subtitle: `백지 카드 ${this.opts.costs.new}장을 쓴다 · 보유 ${this.run.blanks}장`,
        confirmLabel: '각인하기',
        onDone: (r) => {
          this.run.blanks -= this.opts.costs.new;
          const e = recordInCodex(r, 'run');
          this.run.deck.push(e.id);
          this.closeEditor(`「${getCardDef(e.id).name}」을(를) 덱에 넣었다.`);
        },
        onCancel: () => this.closeEditor(),
      });
      return;
    }
    this.picking = { service: s, first: null };
    this.updatePickHighlights();
    this.deckArea.scrollTo(0);
  }

  private onDeckCard(deckIndex: number): void {
    const p = this.picking;
    if (!p || !this.pickable(deckIndex)) return;
    sound.play('cardPlace', { volume: 0.7 });
    const id = this.run.deck[deckIndex];
    const base = recipeOf(id);
    if (!base) return;
    if (p.service === 'modify') {
      this.endPick();
      this.openEditor({
        mode: 'modify',
        base,
        title: '개조',
        subtitle: `각인 파편 ${this.opts.costs.modify}를 쓴다 · 보유 ${this.run.shards}`,
        confirmLabel: '개조하기',
        onDone: (r) => {
          const e = recordInCodex(r, 'run');
          if (e.id === id) {
            this.closeEditor('달라진 것이 없어 파편을 쓰지 않았다.');
            return;
          }
          this.run.shards -= this.opts.costs.modify;
          this.run.deck[deckIndex] = e.id;
          this.closeEditor(`「${getCardDef(e.id).name}」(으)로 개조했다.`);
        },
        onCancel: () => this.closeEditor(),
      });
    } else if (p.service === 'unbind') {
      this.endPick();
      this.chooseDrawback(deckIndex, base);
    } else if (p.first === null) {
      p.first = deckIndex;
      this.updatePickHighlights();
    } else {
      const first = p.first;
      const a = recipeOf(this.run.deck[first]);
      this.endPick();
      if (!a) return;
      const fused = fuseRecipes(a, base);
      this.openEditor({
        mode: 'fusion',
        base: fused,
        title: '융합 각인',
        subtitle: `「${getCardDef(this.run.deck[first]).name}」 + 「${getCardDef(id).name}」 · 파편 ${this.opts.costs.fuse}`,
        confirmLabel: '융합하기',
        onDone: (r) => {
          this.run.shards -= this.opts.costs.fuse;
          const e = recordInCodex(r, 'fusion');
          // 큰 인덱스부터 지워야 나머지 인덱스가 밀리지 않는다
          for (const i of [first, deckIndex].sort((x, y) => y - x)) this.run.deck.splice(i, 1);
          this.run.deck.push(e.id);
          this.closeEditor(`두 카드가 「${getCardDef(e.id).name}」(으)로 융합되었다.`);
        },
        onCancel: () => this.closeEditor(),
      });
    }
  }

  private chooseDrawback(deckIndex: number, base: Recipe): void {
    const box = new Container();
    let y = 0;
    const before = computePower(base);
    base.drawbacks.forEach((d) => {
      const m = DRAWBACK_BY_ID.get(d);
      if (!m) return;
      const after = removeDrawback(base, d);
      const pa = computePower(after);
      const ok = validateRecipe(after).ok;
      const row = new Chip(`${m.glyph}  ${m.name}   ·   코스트 ${before.cost} → ${pa.cost}`, 680, 52, ok ? COLORS.red : 0x3a4466, () => {
        if (!ok) return;
        this.closeDialog();
        this.applyUnbind(deckIndex, after, m.name);
      }, 18);
      row.setEnabled(ok);
      row.position.set(0, y);
      const desc = label(m.desc, 14, COLORS.dim, '400');
      desc.position.set(8, y + 56);
      if (desc.width > 680) desc.scale.set(680 / desc.width);
      box.addChild(row, desc);
      y += 92;
    });
    this.dialog = new Dialog(
      '떼어낼 대가를 고른다',
      `「${getCardDef(this.run.deck[deckIndex]).name}」 · 각인 파편 ${this.opts.costs.unbind}를 쓴다. 떼어낸 대가는 다시 붙일 수 없다.`,
      [{ label: '그만두기', color: COLORS.magenta, onClick: () => this.closeDialog() }],
      box,
    );
    this.addChild(this.dialog);
  }

  private applyUnbind(deckIndex: number, after: Recipe, name: string): void {
    this.run.shards -= this.opts.costs.unbind;
    const e = recordInCodex(after, 'run');
    this.run.deck[deckIndex] = e.id;
    sound.play('forge', { volume: 0.8 });
    this.refresh();
    const v = this.deckViews.find((x) => x.deckIndex === deckIndex)?.view;
    if (v) {
      const p = this.toLocal(v.getGlobalPosition());
      ring(this.fx, p.x, p.y, COLORS.red, 30, 260, 0.6, 6);
      burst(this.fx, p.x, p.y, COLORS.red, 30, 300, 6);
    }
    this.toaster.show(`대가 「${name}」을(를) 떼어냈다.`, 'good');
  }

  private closeDialog(): void {
    this.dialog?.destroy();
    this.dialog = null;
  }

  private openEditor(o: EditorOptions): void {
    this.editor = new InscriptionScreen(this.gameApp, o);
    this.main.visible = false;
    this.addChild(this.editor);
    this.setChildIndex(this.toaster, this.children.length - 1);
  }

  private closeEditor(msg?: string): void {
    this.editor?.destroy();
    this.editor = null;
    this.main.visible = true;
    music.play('workshop', 1);
    this.refresh();
    if (msg) {
      this.toaster.show(msg, 'good', 2.6);
      sound.play('engrave', { volume: 0.6 });
    }
  }

  private openCodex(): void {
    if (this.codex || this.editor) return;
    this.endPick();
    this.codex = new CodexScreen(this.gameApp, { mode: 'browse', onClose: () => this.closeCodex() });
    this.main.visible = false;
    this.addChild(this.codex);
  }

  private closeCodex(): void {
    this.codex?.destroy();
    this.codex = null;
    this.main.visible = true;
  }

  private leave(): void {
    if (this.editor || this.codex || this.dialog) return;
    this.opts.onLeave();
  }

  override destroy(): void {
    this.stopTick();
    window.removeEventListener('keydown', this.keyHandler);
    this.editor?.destroy();
    this.codex?.destroy();
    this.dialog?.destroy();
    gsap.killTweensOf(this.main);
    super.destroy({ children: true });
  }
}
