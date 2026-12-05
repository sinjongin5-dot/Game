/**
 * 런 화면 공용 부품: 상단 HUD, 유물 아이콘·툴팁, 덱 열람/선택 오버레이, 카드 보상 공개 연출.
 */
import { Container, FederatedPointerEvent, FillGradient, Graphics, Rectangle, Text } from 'pixi.js';
import gsap from 'gsap';
import type { CardDef } from '../engine/types';
import { getCardDef } from '../data/cards';
import { getCharacter } from '../data/characters';
import { RELIC_RARITY_NAMES, getRelic, type RelicDef } from '../data/relics';
import { ACT_NAMES } from '../run/map';
import type { RunState } from '../run/runState';
import { sound } from '../audio/sound';
import { slowMo } from './fx/timeScale';
import { CARD_H, CARD_W, CardView } from './cardView';
import { COLORS, FONT_BODY, FONT_NUM, FONT_TITLE, H, RARITY_COLORS, TEXT_RES, W } from './theme';
import { HoloButton, burst, holoPanel, ring } from './widgets';
import { Chip, ScrollArea, label, wrapText } from './uiKit';

// ───────────────────────── 유물 아이콘 ─────────────────────────

export class RelicIcon extends Container {
  private halo = new Graphics();

  constructor(
    readonly def: RelicDef,
    readonly size = 44,
  ) {
    super();
    const r = size / 2;
    const g = new Graphics();
    g.circle(0, 0, r).fill({ color: 0x050818 });
    g.circle(0, 0, r).stroke({ width: 2, color: def.color, alpha: 0.95 });
    g.circle(0, 0, r - 5).stroke({ width: 1, color: def.color, alpha: 0.35 });
    if (def.rarity === 'boss') for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.moveTo(Math.cos(a) * (r + 2), Math.sin(a) * (r + 2)).lineTo(Math.cos(a) * (r + 6), Math.sin(a) * (r + 6));
    }
    g.stroke({ width: 2, color: def.color, alpha: 0.8 });
    const t = new Text({ text: def.glyph, style: { fontFamily: FONT_TITLE, fontSize: size * 0.52, fill: def.color, dropShadow: { color: def.color, blur: 8, distance: 0, alpha: 0.8 } }, resolution: TEXT_RES });
    t.anchor.set(0.5);
    this.halo.blendMode = 'add';
    this.addChild(this.halo, g, t);
    this.eventMode = 'static';
    this.cursor = 'help';
    this.hitArea = new Rectangle(-r - 4, -r - 4, size + 8, size + 8);
  }

  /** 발동 연출: 빛이 번지며 커졌다 돌아온다 */
  flash(): void {
    const h = this.halo;
    h.clear().circle(0, 0, this.size * 0.75).fill({ color: this.def.color, alpha: 0.6 });
    gsap.killTweensOf(h);
    gsap.fromTo(h, { alpha: 1 }, { alpha: 0, duration: 0.6 });
    gsap.killTweensOf(this.scale);
    gsap.fromTo(this.scale, { x: 1.45, y: 1.45 }, { x: 1, y: 1, duration: 0.45, ease: 'back.out(2)' });
  }
}

/** 유물 설명 툴팁 */
export class RelicTooltip extends Container {
  constructor() {
    super();
    this.visible = false;
    this.eventMode = 'none';
  }

  show(def: RelicDef, x: number, y: number, below = true): void {
    this.removeChildren().forEach((c) => c.destroy({ children: true }));
    const w = 380;
    const name = label(def.name, 24, def.color, '400', FONT_TITLE);
    const rar = label(`${RELIC_RARITY_NAMES[def.rarity]} 유물`, 14, COLORS.dim, '700');
    const desc = wrapText(def.desc, w - 36, 17, COLORS.white, 25);
    const fl = new Text({
      text: `“${def.flavor}”`,
      style: { fontFamily: FONT_BODY, fontSize: 14, fontStyle: 'italic', lineHeight: 20, fill: 0x8f9cc4, wordWrap: true, breakWords: true, wordWrapWidth: w - 36 },
      resolution: TEXT_RES,
    });
    name.position.set(18, 14);
    rar.position.set(18, 48);
    desc.position.set(18, 76);
    fl.position.set(18, desc.y + desc.height + 10);
    const h = fl.y + fl.height + 16;
    const bg = holoPanel(w, h, def.color, 0.97);
    this.addChild(bg, name, rar, desc, fl);
    const px = Math.max(10, Math.min(W - w - 10, x - w / 2));
    const py = below ? y : y - h;
    this.position.set(px, Math.max(10, Math.min(H - h - 10, py)));
    this.visible = true;
  }

  /** 여러 유물을 한 번에: 이름 + 효과 목록 (HUD 의 「+N」 용) */
  showList(defs: readonly RelicDef[], x: number, y: number): void {
    this.removeChildren().forEach((c) => c.destroy({ children: true }));
    const w = 420;
    const parts: Container[] = [];
    let cy = 14;
    for (const def of defs) {
      const name = label(`${def.glyph}  ${def.name}`, 18, def.color, '900');
      name.position.set(18, cy);
      const desc = wrapText(def.desc, w - 36, 15, COLORS.white, 21);
      desc.position.set(18, cy + 26);
      parts.push(name, desc);
      cy = desc.y + desc.height + 12;
    }
    const h = cy + 4;
    this.addChild(holoPanel(w, h, COLORS.cyan, 0.97), ...parts);
    const px = Math.max(10, Math.min(W - w - 10, x - w / 2));
    this.position.set(px, Math.max(10, Math.min(H - h - 10, y)));
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }
}

// ───────────────────────── 상단 HUD ─────────────────────────

export const HUD_H = 84;

export interface HudActions {
  openDeck(): void;
  quit(): void;
}

export class RunHud extends Container {
  private placeText: Text;
  private lpText: Text;
  private lpBar = new Graphics();
  private goldText: Text;
  private blankText: Text;
  private shardText: Text;
  private relicRow = new Container();
  private deckChip: Chip;
  readonly tooltip = new RelicTooltip();
  private shownLp = -1;
  private relicIcons: RelicIcon[] = [];

  constructor(private run: RunState, actions: HudActions) {
    super();
    const bg = new Graphics();
    bg.rect(0, 0, W, HUD_H).fill(
      new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, colorStops: [{ offset: 0, color: 0x070b1e }, { offset: 1, color: 0x03050e }], textureSpace: 'local' }),
    );
    bg.rect(0, HUD_H - 2, W, 2).fill({ color: COLORS.cyan, alpha: 0.35 });
    bg.eventMode = 'static';
    this.addChild(bg);
    const ch = getCharacter(run.characterId);
    const name = label(ch.name, 30, COLORS.white, '400', FONT_TITLE);
    name.position.set(30, 10);
    this.placeText = label('', 15, COLORS.dim, '700');
    this.placeText.position.set(32, 52);
    this.addChild(name, this.placeText);
    // LP
    const lpL = label('LP', 16, COLORS.green, '900', FONT_NUM);
    lpL.position.set(270, 14);
    this.lpText = label('', 20, COLORS.white, '900', FONT_NUM);
    this.lpText.position.set(310, 10);
    this.lpBar.position.set(270, 46);
    this.addChild(lpL, this.lpText, this.lpBar);
    // 골드 · 백지 · 파편
    const coin = new Graphics().circle(0, 0, 13).fill({ color: COLORS.gold }).circle(0, 0, 9).stroke({ width: 2, color: 0x9a6a10 });
    coin.position.set(600, 42);
    this.goldText = label('', 24, COLORS.gold, '900', FONT_NUM);
    this.goldText.position.set(622, 27);
    const blank = new Graphics().roundRect(-10, -14, 20, 28, 3).fill({ color: 0xe8f4ff }).stroke({ width: 2, color: COLORS.cyan });
    blank.position.set(752, 42);
    this.blankText = label('', 22, COLORS.white, '900', FONT_NUM);
    this.blankText.position.set(772, 28);
    const shard = new Graphics().poly([0, -15, 10, 0, 0, 15, -10, 0]).fill({ color: COLORS.cyan, alpha: 0.85 }).stroke({ width: 1.5, color: 0xffffff, alpha: 0.7 });
    shard.position.set(862, 42);
    this.shardText = label('', 22, COLORS.cyan, '900', FONT_NUM);
    this.shardText.position.set(882, 28);
    const tips: [Container, string][] = [
      [coin, '골드 — 카드샵에서 쓴다'],
      [blank, '백지 카드 — 각인소에서 새 카드를 새긴다'],
      [shard, '각인 파편 — 각인 카드를 고치는 데 쓴다'],
    ];
    this.addChild(coin, this.goldText, blank, this.blankText, shard, this.shardText);
    for (const [g, tip] of tips) this.hint(g, tip);
    // 유물
    this.relicRow.position.set(990, HUD_H / 2);
    this.addChild(this.relicRow);
    // 오른쪽: 덱 · 시드 · 메뉴
    this.deckChip = new Chip('', 140, 46, COLORS.cyan, () => actions.openDeck(), 18);
    this.deckChip.position.set(W - 520, 19);
    const seed = label(`SEED ${run.seed}`, 14, COLORS.dim, '700', FONT_NUM);
    seed.anchor.set(1, 0.5);
    seed.position.set(W - 186, HUD_H / 2);
    const menu = new Chip('저장 후 나가기', 150, 46, COLORS.magenta, () => actions.quit(), 16);
    menu.position.set(W - 170, 19);
    this.addChild(this.deckChip, seed, menu);
    this.refresh();
  }

  private simpleTip: Container | null = null;

  private hint(target: Container, text: string): void {
    target.eventMode = 'static';
    target.cursor = 'help';
    target.on('pointerover', () => {
      this.simpleTip?.destroy({ children: true });
      const t = label(text, 16, COLORS.white, '700');
      const c = new Container();
      const bg = new Graphics().roundRect(0, 0, t.width + 24, 36, 6).fill({ color: 0x050816, alpha: 0.96 }).stroke({ width: 1.5, color: COLORS.cyan, alpha: 0.7 });
      t.position.set(12, 8);
      c.addChild(bg, t);
      c.position.set(Math.min(W - t.width - 40, target.x - 20), HUD_H + 6);
      c.eventMode = 'none';
      this.addChild(c);
      this.simpleTip = c;
    });
    target.on('pointerout', () => {
      this.simpleTip?.destroy({ children: true });
      this.simpleTip = null;
    });
  }

  refresh(): void {
    const r = this.run;
    const node = r.pos ? `${r.pos.row + 1 > 15 ? '보스' : `${r.pos.row + 1}층`}` : '출발';
    this.placeText.text = `${r.act}막 ${ACT_NAMES[r.act] ?? ''} · ${node}`;
    this.lpText.text = `${r.lp} / ${r.maxLp}`;
    this.drawLp(r.lp, r.maxLp);
    this.goldText.text = String(r.gold);
    this.blankText.text = `×${r.blanks}`;
    this.shardText.text = `×${r.shards}`;
    this.deckChip.setText(`덱 ${r.deck.length}장`);
    // 유물 줄: 바뀐 경우에만 다시 만든다
    if (this.relicIcons.length !== r.relics.length || this.relicIcons.some((ic, i) => ic.def.id !== r.relics[i])) {
      this.relicRow.removeChildren().forEach((c) => c.destroy({ children: true }));
      this.relicIcons = [];
      // 덱 칩(W-520) 앞에서 끊는다
      const max = 7;
      r.relics.slice(0, max).forEach((id, i) => {
        const ic = new RelicIcon(getRelic(id), 40);
        ic.position.set(i * 48, 0);
        ic.on('pointerover', () => this.tooltip.show(ic.def, this.relicRow.x + ic.x, HUD_H + 6));
        ic.on('pointerout', () => this.tooltip.hide());
        this.relicRow.addChild(ic);
        this.relicIcons.push(ic);
      });
      if (r.relics.length > max) {
        const more = label(`+${r.relics.length - max}`, 18, COLORS.dim, '900', FONT_NUM);
        more.anchor.set(0, 0.5);
        more.position.set(max * 48 - 10, 0);
        more.eventMode = 'static';
        more.cursor = 'help';
        const rest = r.relics.slice(max).map(getRelic);
        more.on('pointerover', () => this.tooltip.showList(rest, this.relicRow.x + more.x + 20, HUD_H + 6));
        more.on('pointerout', () => this.tooltip.hide());
        this.relicRow.addChild(more);
      }
    }
  }

  /** 새로 얻은 유물 강조 */
  flashRelic(id: string): void {
    this.relicIcons.find((ic) => ic.def.id === id)?.flash();
  }

  relicPos(id: string): { x: number; y: number } | null {
    const ic = this.relicIcons.find((x) => x.def.id === id);
    return ic ? { x: this.relicRow.x + ic.x, y: this.relicRow.y } : null;
  }

  get deckButtonPos(): { x: number; y: number } {
    return { x: this.deckChip.x + 70, y: this.deckChip.y + 23 };
  }

  private drawLp(lp: number, max: number): void {
    const g = this.lpBar;
    const w = 280;
    const ratio = Math.max(0, Math.min(1, lp / Math.max(1, max)));
    const col = ratio > 0.5 ? COLORS.green : ratio > 0.25 ? COLORS.gold : COLORS.red;
    g.clear();
    g.roundRect(0, 0, w, 14, 7).fill({ color: 0x0a1028 }).stroke({ width: 1.5, color: 0x2a3a78 });
    if (ratio > 0) g.roundRect(2, 2, (w - 4) * ratio, 10, 5).fill({ color: col });
    if (this.shownLp >= 0 && lp < this.shownLp) gsap.fromTo(g, { alpha: 0.4 }, { alpha: 1, duration: 0.4 });
    this.shownLp = lp;
  }
}

// ───────────────────────── 덱 열람 / 카드 선택 ─────────────────────────

export interface DeckOverlayOptions {
  title: string;
  subtitle?: string;
  /** 선택 모드: 고를 수 있는 카드 (없으면 열람 모드) */
  pickable?: (deckIndex: number) => boolean;
  onPick?: (deckIndex: number) => void;
  /** 닫기/취소 버튼 문구 */
  cancelLabel?: string;
  onClose: () => void;
}

const DECK_COLS = 7;
const DECK_SCALE = 0.7;

export class DeckOverlay extends Container {
  private area = new ScrollArea(W - 160, H - 270);
  private keyHandler: (e: KeyboardEvent) => void;
  private closed = false;

  constructor(deck: readonly string[], private opts: DeckOverlayOptions) {
    super();
    const dim = new Graphics().rect(0, 0, W, H).fill({ color: 0x01020a, alpha: 0.9 });
    dim.eventMode = 'static';
    this.addChild(dim);
    const t = label(opts.title, 46, opts.onPick ? COLORS.gold : COLORS.cyan, '400', FONT_TITLE);
    t.anchor.set(0.5, 0);
    t.position.set(W / 2, 40);
    const st = label(opts.subtitle ?? `${deck.length}장 · 휠 또는 끌어서 스크롤 · ESC로 닫기`, 19, COLORS.dim, '700');
    st.anchor.set(0.5, 0);
    st.position.set(W / 2, 104);
    this.addChild(t, st);
    this.area.position.set(80, 160);
    this.addChild(this.area);
    const cw = CARD_W * DECK_SCALE + 26;
    const chh = CARD_H * DECK_SCALE + 26;
    const x0 = (this.area.w - DECK_COLS * cw) / 2 + cw / 2;
    // 같은 카드끼리 모아 보여 준다 (원래 덱 순서는 유지: 색인으로 고른다)
    const order = deck.map((id, i) => ({ id, i, def: getCardDef(id) })).sort((a, b) => a.def.kind.localeCompare(b.def.kind) || a.def.cost - b.def.cost || a.def.name.localeCompare(b.def.name) || a.i - b.i);
    order.forEach(({ def, i: deckIndex }, k) => {
      const v = new CardView(-7000 - k, def);
      v.scale.set(DECK_SCALE);
      v.tiltEnabled = false;
      v.position.set(x0 + (k % DECK_COLS) * cw, Math.floor(k / DECK_COLS) * chh + chh / 2 + 6);
      const can = opts.pickable ? opts.pickable(deckIndex) : false;
      if (opts.pickable && !can) v.alpha = 0.35;
      v.eventMode = 'static';
      v.cursor = can ? 'pointer' : 'default';
      v.on('pointerover', () => {
        gsap.to(v.scale, { x: DECK_SCALE * 1.08, y: DECK_SCALE * 1.08, duration: 0.12 });
        if (can) v.setHighlight('playable');
      });
      v.on('pointerout', () => {
        gsap.to(v.scale, { x: DECK_SCALE, y: DECK_SCALE, duration: 0.12 });
        v.setHighlight(null);
      });
      v.on('pointertap', (e: FederatedPointerEvent) => {
        if (e.button !== 0 || this.area.dragged || !can || this.closed) return;
        sound.play('cardPlace');
        this.closed = true;
        opts.onPick?.(deckIndex);
      });
      this.area.content.addChild(v);
    });
    this.area.setContentHeight(Math.ceil(deck.length / DECK_COLS) * chh + 20, false);
    const close = new HoloButton(opts.cancelLabel ?? '닫기', 280, 68, opts.onPick ? COLORS.magenta : COLORS.cyan, () => this.close(), 24);
    close.position.set(W / 2, H - 52);
    this.addChild(close);
    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    };
    window.addEventListener('keydown', this.keyHandler, true);
    this.alpha = 0;
    gsap.to(this, { alpha: 1, duration: 0.18 });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.opts.onClose();
  }

  override destroy(): void {
    window.removeEventListener('keydown', this.keyHandler, true);
    gsap.killTweensOf(this);
    super.destroy({ children: true });
  }
}

// ───────────────────────── 카드 보상 공개 ─────────────────────────

/**
 * 카드 N장 중 1장 고르기. 처음 열 때는 한 장씩 뒤집히고 레어 이상은 빛이 터진다.
 * 카드를 누르면 바로 덱에 들어간다. 돌아가기를 누르면 보상은 남겨 둔다.
 */
export class CardChoiceOverlay extends Container {
  private cards: CardView[] = [];
  private fx = new Container();
  private busy = true;
  private back: HoloButton;
  private keyHandler: (e: KeyboardEvent) => void;

  constructor(
    defs: CardDef[],
    reveal: boolean,
    private onPick: (id: string, view: CardView) => void,
    private onBack: () => void,
    title = '카드 1장을 골라 덱에 추가한다',
  ) {
    super();
    const dim = new Graphics().rect(0, 0, W, H).fill({ color: 0x01020a, alpha: 0.86 });
    dim.eventMode = 'static';
    this.addChild(dim);
    const t = label(title, 36, COLORS.gold, '400', FONT_TITLE);
    t.anchor.set(0.5);
    t.position.set(W / 2, 200);
    this.addChild(t);
    const gap = defs.length > 3 ? 290 : 320;
    defs.forEach((def, i) => {
      const v = new CardView(900_000 + i, def);
      v.setMode('full');
      const x = W / 2 + (i - (defs.length - 1) / 2) * gap;
      v.eventMode = 'static';
      v.cursor = 'pointer';
      v.on('pointerover', () => {
        if (!v.faceUp || this.busy) return;
        v.hovered = true;
        gsap.to(v.scale, { x: 1.08, y: 1.08, duration: 0.15 });
        sound.play('hover', { volume: 0.4 });
      });
      v.on('pointerout', () => {
        v.hovered = false;
        v.setTiltTarget(0, 0);
        gsap.to(v.scale, { x: 1, y: 1, duration: 0.15 });
      });
      v.on('pointertap', (e: FederatedPointerEvent) => {
        if (e.button !== 0 || !v.faceUp || this.busy) return;
        this.busy = true;
        sound.play('cardPlace');
        for (const o of this.cards) if (o !== v) gsap.to(o, { alpha: 0, duration: 0.2 });
        this.onPick(def.id, v);
      });
      if (reveal) {
        v.setFaceUp(false);
        v.position.set(W / 2, 600);
        v.scale.set(0.4);
        v.alpha = 0;
      } else {
        v.position.set(x, 560);
      }
      this.cards.push(v);
      this.addChild(v);
    });
    this.addChild(this.fx);
    this.back = new HoloButton('돌아가기', 280, 70, COLORS.cyan, () => {
      if (!this.busy) this.onBack();
    }, 24);
    this.back.position.set(W / 2, 940);
    this.addChild(this.back);
    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !this.busy) {
        e.preventDefault();
        e.stopPropagation();
        this.onBack();
      }
    };
    window.addEventListener('keydown', this.keyHandler, true);
    if (reveal) {
      this.back.setEnabled(false);
      void this.revealCards(gap);
    } else this.busy = false;
  }

  private async revealCards(gap: number): Promise<void> {
    const wait = (s: number) => new Promise<void>((r) => gsap.delayedCall(s, r));
    this.cards.forEach((v, i) => {
      const x = W / 2 + (i - (this.cards.length - 1) / 2) * gap;
      gsap.to(v, { alpha: 1, x, y: 560, duration: 0.4, delay: i * 0.1, ease: 'power3.out' });
      gsap.to(v.scale, { x: 1, y: 1, duration: 0.4, delay: i * 0.1, ease: 'back.out(1.4)' });
    });
    sound.play('draw');
    await wait(0.6);
    for (const v of this.cards) {
      if (this.destroyed || v.destroyed) return;
      const r = v.def.rarity;
      await new Promise<void>((res) => {
        gsap
          .timeline({ onComplete: res })
          .to(v.scale, { x: 0, duration: 0.12, ease: 'power2.in' })
          .add(() => v.setFaceUp(true))
          .to(v.scale, { x: 1, duration: 0.16, ease: 'back.out(2)' });
      });
      if (this.destroyed) return;
      if (r !== 'common') {
        const rc = RARITY_COLORS[r] ?? COLORS.gold;
        const big = r === 'ultra' || r === 'secret';
        ring(this.fx, v.x, v.y, rc, 40, big ? 420 : 300, 0.6, big ? 10 : 7);
        burst(this.fx, v.x, v.y, rc, big ? 60 : 34, big ? 520 : 360, big ? 9 : 7);
        burst(this.fx, v.x, v.y, 0xffffff, 16, 260, 4);
        const glow = new Graphics().roundRect(-CARD_W / 2 - 16, -CARD_H / 2 - 16, CARD_W + 32, CARD_H + 32, 24).fill({ color: rc });
        glow.position.set(v.x, v.y);
        glow.blendMode = 'add';
        this.fx.addChildAt(glow, 0);
        gsap.fromTo(glow, { alpha: 0.9 }, { alpha: 0, duration: 0.7, onComplete: () => glow.destroy() });
        sound.play(r === 'rare' ? 'spell' : 'bigSummon', { volume: 0.8 });
        if (big) await slowMo(0.35, 250, 250);
        await wait(r === 'rare' ? 0.25 : 0.45);
      } else {
        sound.play('cardPlace', { volume: 0.6 });
        await wait(0.22);
      }
    }
    if (this.destroyed) return;
    this.busy = false;
    this.back.setEnabled(true);
  }

  override destroy(): void {
    window.removeEventListener('keydown', this.keyHandler, true);
    for (const v of this.cards) gsap.killTweensOf([v, v.scale]);
    super.destroy({ children: true });
  }
}

/** 카드가 덱 버튼으로 날아가는 연출 (보상·구매 공용). 원본 뷰는 건드리지 않고 복제본을 날린다 */
export function flyCardToDeck(layer: Container, def: CardDef, from: { x: number; y: number; scale: number }, to: { x: number; y: number }): Promise<void> {
  const v = new CardView(-9500, def);
  v.tiltEnabled = false;
  v.position.set(from.x, from.y);
  v.scale.set(from.scale);
  layer.addChild(v);
  return new Promise((res) => {
    gsap
      .timeline({
        onComplete: () => {
          burst(layer, to.x, to.y, COLORS.cyan, 16, 160, 4);
          v.destroy({ children: true });
          res();
        },
      })
      .to(v, { y: from.y - 40, duration: 0.18, ease: 'power2.out' })
      .to(v, { x: to.x, y: to.y, rotation: 0.4, duration: 0.45, ease: 'power2.in' }, '>')
      .to(v.scale, { x: 0.08, y: 0.08, duration: 0.45, ease: 'power2.in' }, '<');
  });
}
