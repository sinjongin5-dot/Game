/** 보상 화면: 전리품 목록. 골드·파편·백지·유물은 눌러서 받고, 카드는 N장 중 1장을 고른다. */
import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from 'pixi.js';
import gsap from 'gsap';
import { music } from '../audio/music';
import { sound } from '../audio/sound';
import { getCardDef } from '../data/cards';
import { getRelic } from '../data/relics';
import { finishReward, takeReward, type RewardItem } from '../run/runState';
import { COLORS, FONT_TITLE, H, TEXT_RES, W } from '../render/theme';
import { HoloButton, burst, floatText, ring } from '../render/widgets';
import { Dialog, WorkbenchBackground, label, wrapText } from '../render/uiKit';
import { CardChoiceOverlay, RelicIcon, flyCardToDeck } from '../render/runWidgets';
import { RunScreen, type RunCtl } from './runScreen';

const ROW_W = 720;
const ROW_H = 86;

export class RewardScreen extends RunScreen {
  private bg = new WorkbenchBackground(W / 2, H * 0.42, COLORS.gold);
  private rows = new Container();
  private revealed = new Set<number>();
  private cont!: HoloButton;

  constructor(ctl: RunCtl) {
    super(ctl);
    music.play('workshop', 1.2);
    this.main.addChild(this.bg);
    const p = this.run.pending;
    if (p.k !== 'reward') return;
    const title = new Text({ text: '전리품', style: { fontFamily: FONT_TITLE, fontSize: 72, fill: COLORS.white, letterSpacing: 10, dropShadow: { color: COLORS.gold, blur: 24, distance: 0, alpha: 0.85 } }, resolution: TEXT_RES });
    title.anchor.set(0.5);
    title.position.set(W / 2, 190);
    const sub = label(p.title, 22, COLORS.gold, '700');
    sub.anchor.set(0.5);
    sub.position.set(W / 2, 252);
    this.main.addChild(title, sub, this.rows);
    this.cont = new HoloButton('계속', 320, 76, COLORS.cyan, () => this.finish(), 28);
    this.cont.position.set(W / 2, H - 110);
    this.main.addChild(this.cont);
    this.buildRows();
    gsap.fromTo(title.scale, { x: 1.6, y: 1.6 }, { x: 1, y: 1, duration: 0.5, ease: 'power4.out' });
  }

  protected override tick(dt: number): void {
    this.bg.tick(dt);
  }

  private items(): RewardItem[] {
    const p = this.run.pending;
    return p.k === 'reward' ? p.items : [];
  }

  private buildRows(): void {
    this.rows.removeChildren().forEach((c) => c.destroy({ children: true }));
    const items = this.items();
    const x = (W - ROW_W) / 2;
    items.forEach((it, i) => {
      const row = this.makeRow(it, i);
      row.position.set(x, 310 + i * (ROW_H + 16));
      this.rows.addChild(row);
    });
    const left = items.filter((it) => !it.taken).length;
    this.cont.setText(left ? '계속 (남은 보상 포기)' : '계속');
  }

  private rowText(it: RewardItem): { text: string; sub: string; color: number } {
    switch (it.t) {
      case 'gold':
        return { text: `골드  ${it.n}`, sub: '카드샵에서 쓸 수 있다', color: COLORS.gold };
      case 'shards':
        return { text: `각인 파편  ×${it.n}`, sub: '각인소에서 카드를 고치는 재료', color: COLORS.cyan };
      case 'blanks':
        return { text: `백지 카드  ×${it.n}`, sub: '각인소에서 새 카드를 새길 수 있다', color: 0xe8f4ff };
      case 'cards':
        return { text: `카드 보상`, sub: `${it.ids.length}장 중 1장을 골라 덱에 넣는다`, color: COLORS.white };
      case 'relic': {
        const r = getRelic(it.id);
        return { text: `유물 「${r.name}」`, sub: r.desc, color: r.color };
      }
      case 'relicChoice':
        return { text: '보스 유물', sub: `${it.ids.length}개 중 하나를 고른다 — 강력하지만 대가가 따른다`, color: COLORS.magenta };
    }
  }

  private makeRow(it: RewardItem, index: number): Container {
    const c = new Container();
    const info = this.rowText(it);
    const g = new Graphics();
    const draw = (hover: boolean) => {
      g.clear();
      g.roundRect(0, 0, ROW_W, ROW_H, 10).fill({ color: hover && !it.taken ? 0x13204a : 0x080d22, alpha: 0.94 });
      g.roundRect(0, 0, ROW_W, ROW_H, 10).stroke({ width: hover && !it.taken ? 2.5 : 1.5, color: it.taken ? 0x2a3460 : info.color, alpha: 0.85 });
    };
    draw(false);
    c.addChild(g);
    const icon = this.icon(it);
    icon.position.set(52, ROW_H / 2);
    c.addChild(icon);
    const t = label(info.text, 26, it.taken ? 0x5a6688 : info.color, '400', FONT_TITLE);
    t.position.set(104, 12);
    const s = wrapText(info.sub, ROW_W - 230, 15, it.taken ? 0x4a5678 : COLORS.dim, 20);
    s.position.set(106, 48);
    c.addChild(t, s);
    const right = label(it.taken ? '획득' : it.t === 'cards' || it.t === 'relicChoice' ? '고르기 ▶' : '받기', 18, it.taken ? 0x5a6688 : COLORS.cyan, '900');
    right.anchor.set(1, 0.5);
    right.position.set(ROW_W - 24, ROW_H / 2);
    c.addChild(right);
    if (it.taken) c.alpha = 0.6;
    c.eventMode = 'static';
    c.cursor = it.taken ? 'default' : 'pointer';
    c.hitArea = new Rectangle(0, 0, ROW_W, ROW_H);
    c.on('pointerover', () => {
      draw(true);
      if (!it.taken) sound.play('hover', { volume: 0.35 });
    });
    c.on('pointerout', () => draw(false));
    c.on('pointertap', (e: FederatedPointerEvent) => {
      if (e.button !== 0 || it.taken || this.modal) return;
      this.take(index, c);
    });
    return c;
  }

  private icon(it: RewardItem): Container {
    const c = new Container();
    const g = new Graphics();
    if (it.t === 'gold') g.circle(0, 0, 22).fill({ color: COLORS.gold }).circle(0, 0, 16).stroke({ width: 3, color: 0x9a6a10 });
    else if (it.t === 'shards') g.poly([0, -24, 16, 0, 0, 24, -16, 0]).fill({ color: COLORS.cyan, alpha: 0.85 }).stroke({ width: 2, color: 0xffffff, alpha: 0.7 });
    else if (it.t === 'blanks') g.roundRect(-17, -24, 34, 48, 4).fill({ color: 0xe8f4ff }).stroke({ width: 2, color: COLORS.cyan });
    else if (it.t === 'cards') {
      for (let k = -1; k <= 1; k++) {
        const card = new Graphics().roundRect(-14, -21, 28, 42, 4).fill({ color: 0x0f1838 }).stroke({ width: 2, color: COLORS.gold });
        card.rotation = k * 0.25;
        card.position.set(k * 9, 0);
        c.addChild(card);
      }
    } else if (it.t === 'relic') c.addChild(new RelicIcon(getRelic(it.id), 50));
    else if (it.t === 'relicChoice') {
      g.circle(0, 0, 25).fill({ color: 0x050818 }).stroke({ width: 2.5, color: COLORS.magenta });
      const q = label('王', 26, COLORS.magenta, '400', FONT_TITLE);
      q.anchor.set(0.5);
      c.addChild(g, q);
      return c;
    }
    c.addChildAt(g, 0);
    return c;
  }

  private take(index: number, row: Container): void {
    const it = this.items()[index];
    if (!it) return;
    if (it.t === 'cards') return this.openCards(index);
    if (it.t === 'relicChoice') return this.openRelicChoice(index);
    if (takeReward(this.run, index) !== 'ok') return;
    const cx = row.x + 52;
    const cy = row.y + ROW_H / 2;
    if (it.t === 'gold') {
      sound.play('coin');
      burst(this.fx, cx, cy, COLORS.gold, 22, 240, 5);
      void floatText(this.fx, cx + 60, cy - 10, `+${it.n} G`, COLORS.gold, 34, 50, 0.8);
    } else if (it.t === 'relic') {
      sound.play('relic');
      ring(this.fx, cx, cy, getRelic(it.id).color, 20, 140, 0.5, 6);
    } else {
      sound.play('engrave', { volume: 0.6 });
      burst(this.fx, cx, cy, it.t === 'shards' ? COLORS.cyan : 0xffffff, 18, 200, 5);
    }
    this.commit();
    if (it.t === 'relic') this.hud.flashRelic(it.id);
    this.buildRows();
  }

  private openCards(index: number): void {
    const it = this.items()[index];
    if (!it || it.t !== 'cards') return;
    const first = !this.revealed.has(index);
    this.revealed.add(index);
    const ov = new CardChoiceOverlay(
      it.ids.map(getCardDef),
      first,
      (id, view) => {
        if (takeReward(this.run, index, id) !== 'ok') return;
        this.commit();
        const to = this.hud.deckButtonPos;
        void flyCardToDeck(this.fx, getCardDef(id), { x: view.x, y: view.y, scale: view.scale.x }, to).then(() => {
          if (!this.destroyed) this.hud.refresh();
        });
        view.visible = false;
        this.closeModal();
        this.buildRows();
      },
      () => this.closeModal(),
    );
    this.openModal(ov);
  }

  private openRelicChoice(index: number): void {
    const it = this.items()[index];
    if (!it || it.t !== 'relicChoice') return;
    const c = new Container();
    const dim = new Graphics().rect(0, 0, W, H).fill({ color: 0x01020a, alpha: 0.88 });
    dim.eventMode = 'static';
    c.addChild(dim);
    const t = label('보스 유물 — 하나를 고른다', 40, COLORS.magenta, '400', FONT_TITLE);
    t.anchor.set(0.5);
    t.position.set(W / 2, 200);
    c.addChild(t);
    const pw = 440;
    it.ids.forEach((id, k) => {
      const r = getRelic(id);
      const x = W / 2 + (k - (it.ids.length - 1) / 2) * (pw + 40) - pw / 2;
      const card = new Container();
      card.position.set(x, 300);
      const g = new Graphics();
      const draw = (hover: boolean) => {
        g.clear();
        g.roundRect(0, 0, pw, 480, 14).fill({ color: hover ? 0x14183a : 0x080b1e, alpha: 0.97 });
        g.roundRect(0, 0, pw, 480, 14).stroke({ width: hover ? 3 : 1.8, color: r.color, alpha: 0.9 });
      };
      draw(false);
      const ic = new RelicIcon(r, 110);
      ic.eventMode = 'none';
      ic.position.set(pw / 2, 110);
      const nm = label(r.name, 32, r.color, '400', FONT_TITLE);
      nm.anchor.set(0.5, 0);
      nm.position.set(pw / 2, 196);
      const ds = wrapText(r.desc, pw - 60, 19, COLORS.white, 28);
      ds.position.set(30, 256);
      const fl = wrapText(`“${r.flavor}”`, pw - 60, 15, 0x8f9cc4, 21);
      fl.position.set(30, 400);
      card.addChild(g, ic, nm, ds, fl);
      card.eventMode = 'static';
      card.cursor = 'pointer';
      card.hitArea = new Rectangle(0, 0, pw, 480);
      card.on('pointerover', () => {
        draw(true);
        sound.play('hover', { volume: 0.4 });
      });
      card.on('pointerout', () => draw(false));
      card.on('pointertap', (e: FederatedPointerEvent) => {
        if (e.button !== 0) return;
        if (takeReward(this.run, index, id) !== 'ok') return;
        sound.play('relic');
        ring(this.fx, x + pw / 2, 410, r.color, 30, 260, 0.6, 8);
        this.commit();
        this.hud.flashRelic(id);
        this.closeModal();
        this.buildRows();
      });
      c.addChild(card);
    });
    const back = new HoloButton('돌아가기', 280, 70, COLORS.cyan, () => this.closeModal(), 24);
    back.position.set(W / 2, 900);
    c.addChild(back);
    this.openModal(c);
  }

  private finish(): void {
    if (this.modal) return;
    const left = this.items().filter((it) => !it.taken && it.t !== 'cards');
    const go = () => {
      finishReward(this.run);
      this.ctl.commit();
      this.ctl.advance();
    };
    if (!left.length) return go();
    this.openModal(
      new Dialog('남은 보상', `받지 않은 보상이 ${left.length}개 있다. 이대로 떠나면 사라진다.`, [
        { label: '버리고 떠나기', color: COLORS.magenta, onClick: go },
        { label: '돌아가기', onClick: () => this.closeModal() },
      ]),
    );
  }
}

