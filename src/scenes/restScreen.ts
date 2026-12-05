/** 휴식처: 휴식(LP 회복) · 연마(각인 파편) · 정리(카드 제거) 중 하나 */
import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from 'pixi.js';
import { music } from '../audio/music';
import { sound } from '../audio/sound';
import { getCardDef } from '../data/cards';
import { relicMods } from '../data/relics';
import { MIN_DECK, REST_SHARDS, canRemoveCard, leaveNode, restAction, restHealAmount } from '../run/runState';
import { COLORS, FONT_TITLE, H, TEXT_RES, W } from '../render/theme';
import { HoloButton, burst, floatText, ring } from '../render/widgets';
import { label, wrapText } from '../render/uiKit';
import { DeckOverlay } from '../render/runWidgets';
import { RunScreen, type RunCtl } from './runScreen';

type Choice = 'heal' | 'shards' | 'remove';

interface Option {
  id: Choice;
  glyph: string;
  name: string;
  desc: string;
  color: number;
}

export class RestScreen extends RunScreen {
  private fire = new Graphics();
  private embers: { g: Graphics; vx: number; vy: number; life: number }[] = [];
  private t = 0;
  private panels = new Container();
  private leaveBtn: HoloButton;

  constructor(ctl: RunCtl) {
    super(ctl);
    music.play('title', 1.2);
    const bg = new Graphics().rect(0, 0, W, H).fill({ color: 0x04050c });
    for (let k = 0; k < 10; k++) bg.ellipse(W / 2, 760, 900 - k * 80, 240 - k * 20).fill({ color: 0x1a0f08, alpha: 0.12 });
    this.main.addChild(bg, this.fire);
    const title = new Text({ text: '휴식처', style: { fontFamily: FONT_TITLE, fontSize: 64, fill: COLORS.white, letterSpacing: 10, dropShadow: { color: 0xff9a3d, blur: 22, distance: 0, alpha: 0.85 } }, resolution: TEXT_RES });
    title.anchor.set(0.5);
    title.position.set(W / 2, 160);
    const sub = label('버려진 변전소 옥상. 네온 불빛 아래 잠시 숨을 고른다. 할 수 있는 일은 하나뿐이다.', 20, COLORS.dim, '700');
    sub.anchor.set(0.5);
    sub.position.set(W / 2, 226);
    this.main.addChild(title, sub, this.panels);
    this.leaveBtn = new HoloButton('떠나기', 260, 72, COLORS.cyan, () => this.leave(), 26);
    this.leaveBtn.position.set(W - 180, H - 70);
    this.main.addChild(this.leaveBtn);
    this.build();
  }

  private options(): Option[] {
    const heal = restHealAmount(this.run);
    const disabled = relicMods(this.run.relics).restHealDisabled;
    return [
      { id: 'heal', glyph: '憩', name: '휴식', desc: disabled ? '「과부하 심장」이 멈추지 않는다. 쉴 수 없다.' : `LP를 ${heal} 회복한다. (최대 LP의 ${Math.round((heal / this.run.maxLp) * 100)}%)`, color: COLORS.green },
      { id: 'shards', glyph: '磨', name: '연마', desc: `부서진 카드 조각을 다듬어 각인 파편 ${REST_SHARDS}개를 얻는다.`, color: COLORS.cyan },
      { id: 'remove', glyph: '捨', name: '정리', desc: '덱을 정리한다. 카드 1장을 골라 이번 런에서 없앤다.', color: COLORS.magenta },
    ];
  }

  private blocked(id: Choice): string | null {
    const p = this.run.pending;
    if (p.k !== 'rest' || p.done) return '이미 쉬었다';
    if (id === 'heal' && relicMods(this.run.relics).restHealDisabled) return '「과부하 심장」 때문에 쉴 수 없다';
    if (id === 'heal' && this.run.lp >= this.run.maxLp) return null;
    if (id === 'remove' && !canRemoveCard(this.run)) return `덱은 ${MIN_DECK}장보다 적어질 수 없다`;
    return null;
  }

  private build(): void {
    this.panels.removeChildren().forEach((c) => c.destroy({ children: true }));
    const p = this.run.pending;
    const done = p.k === 'rest' && p.done;
    const chosen = p.k === 'rest' ? p.choice : undefined;
    const w = 400;
    const h = 380;
    this.options().forEach((o, i) => {
      const x = W / 2 + (i - 1) * (w + 50) - w / 2;
      const y = 330;
      const c = new Container();
      c.position.set(x, y);
      const reason = this.blocked(o.id);
      const enabled = !reason;
      const picked = chosen === o.id;
      const g = new Graphics();
      const draw = (hover: boolean) => {
        g.clear();
        const col = enabled || picked ? o.color : 0x3a4466;
        g.roundRect(0, 0, w, h, 16).fill({ color: hover && enabled ? 0x111a40 : 0x080d22, alpha: 0.95 });
        g.roundRect(0, 0, w, h, 16).stroke({ width: picked ? 4 : hover && enabled ? 3 : 1.8, color: col, alpha: enabled || picked ? 0.95 : 0.5 });
        if ((hover && enabled) || picked) g.roundRect(-6, -6, w + 12, h + 12, 20).stroke({ width: 10, color: col, alpha: 0.15 });
        g.circle(w / 2, 100, 62).fill({ color: 0x03050f }).stroke({ width: 2, color: col, alpha: 0.8 });
      };
      draw(false);
      const gl = new Text({ text: o.glyph, style: { fontFamily: FONT_TITLE, fontSize: 66, fill: enabled || picked ? o.color : 0x4a5678, dropShadow: { color: o.color, blur: 16, distance: 0, alpha: enabled ? 0.9 : 0 } }, resolution: TEXT_RES });
      gl.anchor.set(0.5);
      gl.position.set(w / 2, 102);
      const nm = label(o.name, 36, COLORS.white, '400', FONT_TITLE);
      nm.anchor.set(0.5, 0);
      nm.position.set(w / 2, 182);
      const ds = wrapText(o.desc, w - 60, 18, 0xb8c6ec, 27);
      ds.position.set(30, 240);
      c.addChild(g, gl, nm, ds);
      if (reason && !done) {
        const r = label(reason, 15, COLORS.red, '700');
        r.anchor.set(0.5, 0);
        r.position.set(w / 2, h - 40);
        c.addChild(r);
      }
      if (picked) {
        const ok = label('선택함', 18, o.color, '900');
        ok.anchor.set(0.5, 0);
        ok.position.set(w / 2, h - 40);
        c.addChild(ok);
      }
      if (done && !picked) c.alpha = 0.4;
      c.eventMode = 'static';
      c.cursor = enabled ? 'pointer' : 'default';
      c.hitArea = new Rectangle(0, 0, w, h);
      c.on('pointerover', () => {
        draw(true);
        if (enabled) sound.play('hover', { volume: 0.4 });
      });
      c.on('pointerout', () => draw(false));
      c.on('pointertap', (e: FederatedPointerEvent) => {
        if (e.button !== 0 || this.modal) return;
        if (!enabled) {
          sound.play('error');
          if (reason && !done) this.toaster.show(reason, 'warn');
          return;
        }
        this.act(o, x + w / 2, y + 100);
      });
      this.panels.addChild(c);
    });
    this.leaveBtn.setText(done ? '떠나기' : '쉬지 않고 떠나기');
  }

  private act(o: Option, cx: number, cy: number): void {
    if (o.id === 'remove') {
      this.openModal(
        new DeckOverlay(this.run.deck, {
          title: '정리할 카드를 고른다',
          subtitle: '고른 카드는 이번 런에서 사라진다',
          pickable: () => true,
          cancelLabel: '그만두기',
          onPick: (i) => {
            const name = getCardDef(this.run.deck[i]).name;
            const err = restAction(this.run, 'remove', i);
            this.closeModal();
            if (err) {
              sound.play('error');
              this.toaster.show(err, 'warn');
              return;
            }
            sound.play('destroy');
            burst(this.fx, cx, cy, COLORS.magenta, 30, 260, 6);
            this.toaster.show(`「${name}」를 덱에서 뺐다`, 'good');
            this.commit();
            this.build();
          },
          onClose: () => this.closeModal(),
        }),
      );
      return;
    }
    const before = this.run.lp;
    const err = restAction(this.run, o.id);
    if (err) {
      sound.play('error');
      this.toaster.show(err, 'warn');
      return;
    }
    if (o.id === 'heal') {
      sound.play('heal');
      void floatText(this.fx, cx, cy - 40, `LP +${this.run.lp - before}`, COLORS.green, 44, 70, 1);
    } else {
      sound.play('engrave');
      void floatText(this.fx, cx, cy - 40, `각인 파편 +${REST_SHARDS}`, COLORS.cyan, 38, 70, 1);
    }
    ring(this.fx, cx, cy, o.color, 30, 220, 0.6, 7);
    burst(this.fx, cx, cy, o.color, 30, 260, 6);
    this.commit();
    this.build();
  }

  protected override tick(dt: number): void {
    this.t += dt / 60;
    // 네온 모닥불: 겹친 불꽃 타원 + 떠오르는 불씨
    const g = this.fire;
    g.clear();
    const cx = W / 2;
    const cy = 900;
    for (let k = 0; k < 6; k++) {
      const s = 1 - k * 0.14;
      const wob = Math.sin(this.t * 7 + k) * 6;
      g.ellipse(cx + wob, cy - 50 * s, 90 * s, 120 * s).fill({ color: k < 2 ? 0xff5a1a : k < 4 ? 0xff9a3d : 0xffe08a, alpha: 0.1 + k * 0.03 });
    }
    g.rect(cx - 120, cy + 40, 240, 12).fill({ color: 0x2a1a10 });
    if (Math.random() < 0.3 * dt) {
      const e = new Graphics().circle(0, 0, 2 + Math.random() * 2).fill({ color: Math.random() < 0.5 ? 0xffb05a : COLORS.cyan });
      e.position.set(cx + (Math.random() - 0.5) * 120, cy - 40);
      e.blendMode = 'add';
      this.main.addChild(e);
      this.embers.push({ g: e, vx: (Math.random() - 0.5) * 0.6, vy: -1 - Math.random() * 1.5, life: 1 });
    }
    for (const e of this.embers) {
      e.g.x += e.vx * dt;
      e.g.y += e.vy * dt;
      e.life -= 0.006 * dt;
      e.g.alpha = Math.max(0, e.life);
    }
    for (const e of this.embers.filter((x) => x.life <= 0)) e.g.destroy();
    this.embers = this.embers.filter((x) => x.life > 0);
  }

  private leave(): void {
    if (this.modal) return;
    leaveNode(this.run);
    this.ctl.commit();
    this.ctl.advance();
  }
}

