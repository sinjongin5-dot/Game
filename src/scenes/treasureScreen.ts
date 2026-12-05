/** 보물 노드: 잠긴 상자를 열면 유물(과 약간의 골드)이 나온다 */
import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from 'pixi.js';
import gsap from 'gsap';
import { music } from '../audio/music';
import { sound } from '../audio/sound';
import { getRelic } from '../data/relics';
import { leaveNode, openTreasure } from '../run/runState';
import { COLORS, FONT_TITLE, H, TEXT_RES, W } from '../render/theme';
import { HoloButton, burst, floatText, ring } from '../render/widgets';
import { WorkbenchBackground, label, wrapText } from '../render/uiKit';
import { RelicIcon } from '../render/runWidgets';
import { slowMo } from '../render/fx/timeScale';
import { RunScreen, type RunCtl } from './runScreen';

const CX = W / 2;
const CY = 600;

export class TreasureScreen extends RunScreen {
  private bg = new WorkbenchBackground(CX, CY, COLORS.gold);
  private chest = new Container();
  private lid = new Graphics();
  private glow = new Graphics();
  private reveal = new Container();
  private leaveBtn: HoloButton;
  private hint: Text;
  private t = 0;
  private opening = false;

  constructor(ctl: RunCtl) {
    super(ctl);
    music.play('title', 1.2);
    this.main.addChild(this.bg);
    const title = new Text({ text: '보물', style: { fontFamily: FONT_TITLE, fontSize: 64, fill: COLORS.white, letterSpacing: 10, dropShadow: { color: COLORS.gold, blur: 22, distance: 0, alpha: 0.85 } }, resolution: TEXT_RES });
    title.anchor.set(0.5);
    title.position.set(W / 2, 170);
    this.hint = label('먼지 쌓인 금고가 놓여 있다. 각인 자물쇠가 희미하게 빛난다.', 21, COLORS.dim, '700');
    this.hint.anchor.set(0.5);
    this.hint.position.set(W / 2, 236);
    this.main.addChild(title, this.hint, this.glow, this.chest, this.reveal);
    this.glow.blendMode = 'add';
    this.buildChest();
    this.leaveBtn = new HoloButton('떠나기', 260, 72, COLORS.cyan, () => this.leave(), 26);
    this.leaveBtn.position.set(W - 180, H - 70);
    this.main.addChild(this.leaveBtn);
    const p = this.run.pending;
    if (p.k === 'treasure' && p.opened) this.showContents(false);
    else this.leaveBtn.setText('열지 않고 떠나기');
  }

  private buildChest(): void {
    const body = new Graphics();
    body.roundRect(-170, -40, 340, 170, 14).fill({ color: 0x1a1430 }).stroke({ width: 3, color: COLORS.gold });
    for (let k = 0; k < 3; k++) body.rect(-170, 0 + k * 40, 340, 3).fill({ color: COLORS.gold, alpha: 0.35 });
    body.circle(0, 30, 26).fill({ color: 0x050818 }).stroke({ width: 3, color: COLORS.cyan });
    const lock = new Text({ text: '鍵', style: { fontFamily: FONT_TITLE, fontSize: 28, fill: COLORS.cyan }, resolution: TEXT_RES });
    lock.anchor.set(0.5);
    lock.position.set(0, 30);
    this.lid.roundRect(-180, -110, 360, 80, 18).fill({ color: 0x241a40 }).stroke({ width: 3, color: COLORS.gold });
    this.lid.rect(-180, -60, 360, 3).fill({ color: COLORS.gold, alpha: 0.5 });
    this.lid.pivot.set(0, -40);
    this.lid.position.set(0, -40);
    this.chest.addChild(body, lock, this.lid);
    this.chest.position.set(CX, CY);
    const p = this.run.pending;
    if (p.k === 'treasure' && p.opened) {
      this.lid.rotation = -0.9;
      lock.visible = false;
      return;
    }
    this.chest.eventMode = 'static';
    this.chest.cursor = 'pointer';
    this.chest.hitArea = new Rectangle(-200, -140, 400, 290);
    this.chest.on('pointerover', () => gsap.to(this.chest.scale, { x: 1.05, y: 1.05, duration: 0.15 }));
    this.chest.on('pointerout', () => gsap.to(this.chest.scale, { x: 1, y: 1, duration: 0.15 }));
    this.chest.on('pointertap', (e: FederatedPointerEvent) => {
      if (e.button !== 0 || this.opening || this.modal) return;
      lock.visible = false;
      void this.open();
    });
  }

  private async open(): Promise<void> {
    this.opening = true;
    this.chest.eventMode = 'none';
    sound.play('chest');
    await new Promise<void>((r) => gsap.timeline({ onComplete: r }).to(this.chest, { x: CX - 8, duration: 0.05, repeat: 5, yoyo: true }).to(this.chest, { x: CX, duration: 0.05 }));
    if (this.destroyed) return;
    gsap.to(this.lid, { rotation: -0.9, duration: 0.4, ease: 'back.out(2)' });
    ring(this.fx, CX, CY - 40, COLORS.gold, 30, 420, 0.7, 10);
    burst(this.fx, CX, CY - 40, COLORS.gold, 60, 520, 8);
    burst(this.fx, CX, CY - 40, 0xffffff, 20, 300, 4);
    await slowMo(0.4, 200, 200);
    if (this.destroyed) return;
    const p = this.run.pending;
    const relicId = p.k === 'treasure' ? p.relicId : null;
    openTreasure(this.run);
    this.commit();
    if (relicId) this.hud.flashRelic(relicId);
    this.showContents(true);
  }

  private showContents(animate: boolean): void {
    const p = this.run.pending;
    if (p.k !== 'treasure') return;
    this.reveal.removeChildren().forEach((c) => c.destroy({ children: true }));
    const gold = p.gold;
    if (p.relicId) {
      const r = getRelic(p.relicId);
      const ic = new RelicIcon(r, 120);
      ic.eventMode = 'none';
      ic.position.set(CX, CY - 250);
      const nm = label(r.name, 40, r.color, '400', FONT_TITLE);
      nm.anchor.set(0.5);
      nm.position.set(CX, CY + 200);
      const ds = wrapText(r.desc, 700, 20, COLORS.white, 30);
      ds.style.align = 'center';
      ds.anchor.set(0.5, 0);
      ds.position.set(CX, CY + 236);
      this.reveal.addChild(ic, nm, ds);
      if (animate) {
        sound.play('relic');
        gsap.fromTo(ic, { y: CY - 40, alpha: 0 }, { y: CY - 250, alpha: 1, duration: 0.8, ease: 'power3.out' });
        gsap.fromTo(ic.scale, { x: 0.3, y: 0.3 }, { x: 1, y: 1, duration: 0.8, ease: 'back.out(1.6)' });
        gsap.fromTo([nm, ds], { alpha: 0 }, { alpha: 1, duration: 0.5, delay: 0.5 });
      }
    }
    const gt = label(`골드 +${gold}`, 26, COLORS.gold, '900');
    gt.anchor.set(0.5);
    gt.position.set(CX, p.relicId ? CY + 330 : CY + 200);
    this.reveal.addChild(gt);
    if (animate) {
      sound.play('coin');
      void floatText(this.fx, CX + 200, CY - 60, `+${gold} G`, COLORS.gold, 34, 60, 0.9);
    }
    this.hint.text = p.relicId ? '금고 안에서 유물이 빛나고 있었다.' : '유물은 없었지만, 골드가 가득 들어 있었다.';
    this.leaveBtn.setText('떠나기');
  }

  protected override tick(dt: number): void {
    this.bg.tick(dt);
    this.t += dt / 60;
    const p = this.run.pending;
    const opened = p.k === 'treasure' && p.opened;
    const pulse = 0.5 + Math.sin(this.t * 3) * 0.5;
    this.glow.clear();
    this.glow.ellipse(CX, CY + 20, 260 + pulse * 20, 120 + pulse * 10).fill({ color: COLORS.gold, alpha: opened ? 0.05 : 0.05 + pulse * 0.06 });
  }

  private leave(): void {
    if (this.modal || (this.opening && !(this.run.pending.k === 'treasure' && this.run.pending.opened))) return;
    leaveNode(this.run);
    this.ctl.commit();
    this.ctl.advance();
  }
}
