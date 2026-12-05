/** 카드샵: 카드 6장(1장 특가) · 유물 · 백지 카드 · 카드 처분 서비스 */
import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from 'pixi.js';
import gsap from 'gsap';
import { music } from '../audio/music';
import { sound } from '../audio/sound';
import { getCardDef } from '../data/cards';
import { getRelic } from '../data/relics';
import { MIN_DECK, buyShopItem, canRemoveCard, leaveNode, removalPrice, shopRemoveCard, type ShopItem } from '../run/runState';
import { CARD_H, CardView } from '../render/cardView';
import { COLORS, FONT_NUM, FONT_TITLE, H, TEXT_RES, W } from '../render/theme';
import { HoloButton, burst, floatText, holoPanel } from '../render/widgets';
import { WorkbenchBackground, label, wrapText } from '../render/uiKit';
import { DeckOverlay, RelicIcon, flyCardToDeck } from '../render/runWidgets';
import { RunScreen, type RunCtl } from './runScreen';

const CARD_SCALE = 0.74;
const LINES = ['「어서 와. 오늘 들어온 물건 좀 볼래?」', '「각인사라고? 백지 카드라면 마침 한 장 있지.」', '「깎아 달라는 말만 빼고 다 들어 줄게.」'];

export class ShopScreen extends RunScreen {
  private bg = new WorkbenchBackground(W / 2, H * 0.4, COLORS.gold);
  private layer = new Container();
  private line: Text;

  constructor(ctl: RunCtl) {
    super(ctl);
    music.play('workshop', 1.2);
    this.main.addChild(this.bg, this.layer);
    const title = new Text({ text: '카드샵', style: { fontFamily: FONT_TITLE, fontSize: 60, fill: COLORS.white, letterSpacing: 8, dropShadow: { color: COLORS.gold, blur: 20, distance: 0, alpha: 0.8 } }, resolution: TEXT_RES });
    title.position.set(70, 110);
    this.line = label(LINES[(this.run.floor + this.run.act) % LINES.length], 20, COLORS.gold, '700');
    this.line.position.set(76, 186);
    const leave = new HoloButton('떠나기', 260, 72, COLORS.cyan, () => this.leave(), 26);
    leave.position.set(W - 180, H - 70);
    this.main.addChild(title, this.line, leave);
    this.build();
  }

  protected override tick(dt: number): void {
    this.bg.tick(dt);
  }

  private items(): ShopItem[] {
    const p = this.run.pending;
    return p.k === 'shop' ? p.items : [];
  }

  private build(): void {
    this.layer.removeChildren().forEach((c) => c.destroy({ children: true }));
    const items = this.items();
    const cards = items.map((it, i) => ({ it, i })).filter(({ it }) => it.kind === 'card');
    const gap = 268;
    cards.forEach(({ it, i }, k) => this.cardItem(it, i, W / 2 + (k - (cards.length - 1) / 2) * gap, 420));
    // 아래 줄: 유물 · 백지 · 처분
    const others = items.map((it, i) => ({ it, i })).filter(({ it }) => it.kind !== 'card');
    const slotW = 250;
    const total = others.length + 1;
    const x0 = W / 2 - ((total - 1) * (slotW + 24)) / 2;
    others.forEach(({ it, i }, k) => this.goodsItem(it, i, x0 + k * (slotW + 24), 800, slotW));
    this.removalItem(x0 + others.length * (slotW + 24), 800, slotW);
  }

  private priceTag(price: number, x: number, y: number, sold: boolean, sale = false): Container {
    const c = new Container();
    const can = this.run.gold >= price;
    const coin = new Graphics().circle(0, 0, 11).fill({ color: COLORS.gold }).circle(0, 0, 7).stroke({ width: 2, color: 0x9a6a10 });
    const t = label(sold ? 'SOLD' : String(price), 24, sold ? 0x5a6688 : can ? COLORS.gold : COLORS.red, '900', FONT_NUM);
    t.anchor.set(0, 0.5);
    if (!sold) {
      coin.position.set(-t.width / 2 - 8, 0);
      t.position.set(-t.width / 2 + 10, 0);
      c.addChild(coin);
    } else t.position.set(-t.width / 2, 0);
    c.addChild(t);
    if (sale && !sold) {
      const b = new Graphics().roundRect(-34, -48, 68, 26, 5).fill({ color: COLORS.magenta });
      const bt = label('특가', 15, COLORS.white, '900');
      bt.anchor.set(0.5);
      bt.position.set(0, -35);
      c.addChild(b, bt);
    }
    c.position.set(x, y);
    return c;
  }

  private cardItem(it: ShopItem, index: number, x: number, y: number): void {
    const def = getCardDef(it.id);
    const v = new CardView(800_000 + index, def);
    v.scale.set(CARD_SCALE);
    v.position.set(x, y);
    v.tiltEnabled = !it.sold;
    if (it.sold) v.alpha = 0.18;
    v.eventMode = 'static';
    v.cursor = it.sold ? 'default' : 'pointer';
    v.on('pointerover', () => {
      if (it.sold) return;
      v.hovered = true;
      gsap.to(v.scale, { x: CARD_SCALE * 1.1, y: CARD_SCALE * 1.1, duration: 0.15 });
      sound.play('hover', { volume: 0.4 });
    });
    v.on('pointerout', () => {
      v.hovered = false;
      v.setTiltTarget(0, 0);
      gsap.to(v.scale, { x: CARD_SCALE, y: CARD_SCALE, duration: 0.15 });
    });
    v.on('pointertap', (e: FederatedPointerEvent) => {
      if (e.button !== 0 || it.sold || this.modal) return;
      const err = buyShopItem(this.run, index);
      if (err) return this.refuse(err);
      sound.play('coin');
      this.commit();
      void flyCardToDeck(this.fx, def, { x: v.x, y: v.y, scale: v.scale.x }, this.hud.deckButtonPos);
      void floatText(this.fx, x, y - 160, `-${it.price} G`, COLORS.gold, 30, 40, 0.8);
      this.build();
    });
    this.layer.addChild(v);
    this.layer.addChild(this.priceTag(it.price, x, y + (CARD_H * CARD_SCALE) / 2 + 30, it.sold, it.sale));
  }

  private goodsItem(it: ShopItem, index: number, x: number, y: number, w: number): void {
    const c = new Container();
    c.position.set(x, y);
    const relic = it.kind === 'relic' ? getRelic(it.id) : null;
    const color = relic ? relic.color : 0xe8f4ff;
    const g = new Graphics();
    const draw = (hover: boolean) => {
      g.clear();
      g.roundRect(-w / 2, -110, w, 220, 12).fill({ color: hover && !it.sold ? 0x131a3e : 0x080d22, alpha: 0.94 });
      g.roundRect(-w / 2, -110, w, 220, 12).stroke({ width: hover && !it.sold ? 2.5 : 1.5, color: it.sold ? 0x2a3460 : color, alpha: 0.85 });
    };
    draw(false);
    c.addChild(g);
    if (relic) {
      const ic = new RelicIcon(relic, 70);
      ic.eventMode = 'none';
      ic.position.set(0, -50);
      c.addChild(ic);
    } else {
      const card = new Graphics().roundRect(-26, -36, 52, 72, 6).fill({ color: 0xe8f4ff }).stroke({ width: 2.5, color: COLORS.cyan });
      card.position.set(0, -50);
      c.addChild(card);
    }
    const nm = label(relic ? relic.name : '백지 카드', 20, it.sold ? 0x5a6688 : color, '400', FONT_TITLE);
    nm.anchor.set(0.5, 0);
    nm.position.set(0, 0);
    const sub = label(relic ? '유물' : '각인 재료', 14, COLORS.dim, '700');
    sub.anchor.set(0.5, 0);
    sub.position.set(0, 30);
    c.addChild(nm, sub, this.priceTag(it.price, 0, 78, it.sold));
    if (it.sold) c.alpha = 0.45;
    c.eventMode = 'static';
    c.cursor = it.sold ? 'default' : 'pointer';
    c.hitArea = new Rectangle(-w / 2, -110, w, 220);
    c.on('pointerover', () => {
      draw(true);
      if (relic) this.hud.tooltip.show(relic, x, y - 120, false);
      else this.showSimpleTip('아무 능력도 새겨지지 않은 카드. 각인소에서 모듈을 새겨 나만의 카드로 만든다.', x, y - 120);
    });
    c.on('pointerout', () => {
      draw(false);
      this.hud.tooltip.hide();
      this.hideSimpleTip();
    });
    c.on('pointertap', (e: FederatedPointerEvent) => {
      if (e.button !== 0 || it.sold || this.modal) return;
      const err = buyShopItem(this.run, index);
      if (err) return this.refuse(err);
      sound.play(relic ? 'relic' : 'coin');
      burst(this.fx, x, y - 50, color, 24, 240, 5);
      void floatText(this.fx, x, y - 140, `-${it.price} G`, COLORS.gold, 30, 40, 0.8);
      this.hud.tooltip.hide();
      this.hideSimpleTip();
      this.commit();
      if (relic) this.hud.flashRelic(relic.id);
      this.build();
    });
    this.layer.addChild(c);
  }

  private removalItem(x: number, y: number, w: number): void {
    const p = this.run.pending;
    if (p.k !== 'shop') return;
    const used = p.removalUsed;
    const price = removalPrice(this.run);
    const c = new Container();
    c.position.set(x, y);
    const g = new Graphics();
    const draw = (hover: boolean) => {
      g.clear();
      g.roundRect(-w / 2, -110, w, 220, 12).fill({ color: hover && !used ? 0x2a0d1e : 0x150812, alpha: 0.94 });
      g.roundRect(-w / 2, -110, w, 220, 12).stroke({ width: hover && !used ? 2.5 : 1.5, color: used ? 0x3a2440 : COLORS.red, alpha: 0.85 });
    };
    draw(false);
    const gl = label('燒', 54, used ? 0x5a4060 : COLORS.red, '400', FONT_TITLE);
    gl.anchor.set(0.5);
    gl.position.set(0, -50);
    const nm = label('카드 처분', 20, used ? 0x5a6688 : COLORS.red, '400', FONT_TITLE);
    nm.anchor.set(0.5, 0);
    const sub = label(used ? '이번 방문에서는 끝' : '덱에서 카드 1장 제거', 14, COLORS.dim, '700');
    sub.anchor.set(0.5, 0);
    sub.position.set(0, 30);
    c.addChild(g, gl, nm, sub, this.priceTag(price, 0, 78, used));
    if (used) c.alpha = 0.5;
    c.eventMode = 'static';
    c.cursor = used ? 'default' : 'pointer';
    c.hitArea = new Rectangle(-w / 2, -110, w, 220);
    c.on('pointerover', () => draw(true));
    c.on('pointerout', () => draw(false));
    c.on('pointertap', (e: FederatedPointerEvent) => {
      if (e.button !== 0 || used || this.modal) return;
      if (!canRemoveCard(this.run)) return this.refuse(`덱은 ${MIN_DECK}장보다 적어질 수 없다`);
      if (this.run.gold < price) return this.refuse('골드가 모자라다');
      this.openModal(
        new DeckOverlay(this.run.deck, {
          title: '처분할 카드를 고른다',
          subtitle: `${price} 골드 · 처분한 카드는 이번 런에서 사라진다`,
          pickable: () => true,
          cancelLabel: '그만두기',
          onPick: (i) => {
            const name = getCardDef(this.run.deck[i]).name;
            const err = shopRemoveCard(this.run, i);
            this.closeModal();
            if (err) return this.refuse(err);
            sound.play('destroy');
            burst(this.fx, x, y - 50, COLORS.red, 30, 260, 6);
            this.toaster.show(`「${name}」를 처분했다`, 'good');
            this.commit();
            this.build();
          },
          onClose: () => this.closeModal(),
        }),
      );
    });
    this.layer.addChild(c);
  }

  private tipBox: Container | null = null;

  private showSimpleTip(text: string, x: number, y: number): void {
    this.hideSimpleTip();
    const c = new Container();
    const t = wrapText(text, 320, 16, COLORS.white, 23);
    t.position.set(16, 14);
    const h = t.height + 28;
    c.addChild(holoPanel(352, h, COLORS.cyan, 0.97), t);
    c.position.set(Math.min(W - 362, Math.max(10, x - 176)), y - h);
    c.eventMode = 'none';
    this.overlay.addChild(c);
    this.tipBox = c;
  }

  private hideSimpleTip(): void {
    this.tipBox?.destroy({ children: true });
    this.tipBox = null;
  }

  private refuse(msg: string): void {
    sound.play('error');
    this.toaster.show(msg, 'warn');
    this.line.text = msg === '골드가 모자라다' ? '「돈이 모자라면 구경만 하라고.」' : this.line.text;
  }

  private leave(): void {
    if (this.modal) return;
    leaveNode(this.run);
    this.ctl.commit();
    this.ctl.advance();
  }
}
