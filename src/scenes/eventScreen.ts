/** 이벤트 화면: 왼쪽 문양 그림, 오른쪽 이야기와 선택지. 결과 뒤엔 카드 선택·보상·듀얼로 이어질 수 있다. */
import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from 'pixi.js';
import gsap from 'gsap';
import { music } from '../audio/music';
import { sound } from '../audio/sound';
import { getCardDef } from '../data/cards';
import { getEvent, type EventDef } from '../data/events';
import { choiceBlocked, chooseEvent, eventContinue, eventPick, eventPickStep, eventSkipPick } from '../run/runState';
import { COLORS, FONT_TITLE, H, TEXT_RES, W } from '../render/theme';
import { HoloButton, burst, holoPanel, ring } from '../render/widgets';
import { label, wrapText } from '../render/uiKit';
import { DeckOverlay, HUD_H } from '../render/runWidgets';
import { RunScreen, type RunCtl } from './runScreen';

const ART = { x: 80, y: HUD_H + 50, w: 640, h: 860 };
const TEXT_X = 800;
const TEXT_W = 1040;

export class EventScreen extends RunScreen {
  private def: EventDef;
  private art = new Container();
  private rings = new Graphics();
  private body = new Container();
  private t = 0;
  private typing: { text: Text; full: string; shown: number } | null = null;

  constructor(ctl: RunCtl) {
    super(ctl);
    music.play('title', 1.2);
    const p = this.run.pending;
    this.def = getEvent(p.k === 'event' ? p.id : 'vending');
    const bg = new Graphics().rect(0, 0, W, H).fill({ color: 0x03040b });
    for (let k = 0; k < 8; k++) bg.circle(ART.x + ART.w / 2, ART.y + ART.h * 0.42, 700 - k * 80).fill({ color: this.def.color, alpha: 0.012 });
    this.main.addChild(bg, this.art, this.body);
    this.buildArt();
    this.render(true);
  }

  private buildArt(): void {
    const d = this.def;
    const panel = holoPanel(ART.w, ART.h, d.color, 0.92);
    panel.position.set(ART.x, ART.y);
    this.rings.position.set(ART.x + ART.w / 2, ART.y + ART.h * 0.42);
    this.rings.blendMode = 'add';
    const glyph = new Text({ text: d.glyph, style: { fontFamily: FONT_TITLE, fontSize: 250, fill: d.color, dropShadow: { color: d.color, blur: 40, distance: 0, alpha: 0.9 } }, resolution: TEXT_RES });
    glyph.anchor.set(0.5);
    glyph.position.set(ART.x + ART.w / 2, ART.y + ART.h * 0.42);
    const cap = label('EVENT', 18, d.color, '900');
    cap.position.set(ART.x + 30, ART.y + 26);
    this.art.addChild(panel, this.rings, glyph, cap);
    gsap.fromTo(glyph, { alpha: 0 }, { alpha: 1, duration: 0.8 });
    gsap.fromTo(glyph.scale, { x: 1.2, y: 1.2 }, { x: 1, y: 1, duration: 1.2, ease: 'power3.out' });
  }

  private clearBody(): void {
    this.typing = null;
    this.body.removeChildren().forEach((c) => c.destroy({ children: true }));
  }

  /** 현재 상태(선택 전 / 결과)에 맞게 오른쪽을 다시 그린다 */
  private render(first = false): void {
    this.clearBody();
    const p = this.run.pending;
    if (p.k !== 'event') return;
    const title = label(this.def.title, 54, COLORS.white, '400', FONT_TITLE);
    title.position.set(TEXT_X, HUD_H + 50);
    this.body.addChild(title);
    if (!p.result) {
      const text = wrapText(first ? '' : this.def.text, TEXT_W, 23, 0xd6e0ff, 38);
      text.position.set(TEXT_X, HUD_H + 140);
      this.body.addChild(text);
      if (first) this.typing = { text, full: this.def.text, shown: 0 };
      this.def.choices.forEach((c, i) => {
        const blocked = choiceBlocked(this.run, c);
        this.choiceButton(c.label, c.hint, blocked, TEXT_X, 560 + i * 104, () => this.choose(i));
      });
      return;
    }
    // 결과
    const chosen = this.def.choices[p.result.choice];
    const picked = label(`▶ ${chosen?.label ?? ''}`, 22, this.def.color, '900');
    picked.position.set(TEXT_X, HUD_H + 140);
    const text = wrapText(p.result.text, TEXT_W, 23, 0xd6e0ff, 38);
    text.position.set(TEXT_X, HUD_H + 190);
    this.body.addChild(picked, text);
    let y = text.y + text.height + 30;
    let x = TEXT_X;
    for (const ch of p.result.changes) {
      const bad = /-|저주/.test(ch) && !/\+/.test(ch);
      const col = bad ? COLORS.red : ch.startsWith('유물') ? COLORS.gold : COLORS.green;
      const t = label(ch, 19, col, '900');
      const w = t.width + 30;
      if (x + w > TEXT_X + TEXT_W) {
        x = TEXT_X;
        y += 52;
      }
      const g = new Graphics().roundRect(0, 0, w, 40, 8).fill({ color: 0x080d22, alpha: 0.95 }).stroke({ width: 1.5, color: col, alpha: 0.8 });
      g.position.set(x, y);
      t.position.set(x + 15, y + 8);
      this.body.addChild(g, t);
      x += w + 12;
    }
    const step = eventPickStep(this.run);
    const next = p.queue[0];
    let btnLabel = '떠나기';
    if (step?.f === 'remove') btnLabel = `제거할 카드 고르기${step.n > 1 ? ` (${step.n}장 남음)` : ''}`;
    else if (step?.f === 'duplicate') btnLabel = '복제할 카드 고르기';
    else if (next?.f === 'cardReward') btnLabel = '카드 보상 받기';
    else if (next?.f === 'fight') btnLabel = '듀얼 시작';
    const btn = new HoloButton(btnLabel, 420, 76, next?.f === 'fight' ? COLORS.red : COLORS.cyan, () => this.proceed(), 26);
    btn.position.set(TEXT_X + 210, Math.max(y + 130, 760));
    this.body.addChild(btn);
  }

  private choiceButton(text: string, hint: string, blocked: string | null, x: number, y: number, onClick: () => void): void {
    const c = new Container();
    c.position.set(x, y);
    const w = TEXT_W;
    const h = 88;
    const g = new Graphics();
    const col = blocked ? 0x3a4466 : this.def.color;
    const draw = (hover: boolean) => {
      g.clear();
      g.roundRect(0, 0, w, h, 10).fill({ color: hover && !blocked ? 0x121c44 : 0x080d22, alpha: 0.95 });
      g.roundRect(0, 0, w, h, 10).stroke({ width: hover && !blocked ? 2.5 : 1.5, color: col, alpha: 0.9 });
      g.rect(0, 12, 5, h - 24).fill({ color: col, alpha: 0.9 });
    };
    draw(false);
    const t = label(text, 25, blocked ? 0x5a6688 : COLORS.white, '900');
    t.position.set(28, 12);
    const hi = label(blocked ? `${hint}   — ${blocked}` : hint, 17, blocked ? COLORS.red : COLORS.gold, '700');
    hi.position.set(30, 52);
    c.addChild(g, t, hi);
    c.eventMode = 'static';
    c.cursor = blocked ? 'default' : 'pointer';
    c.hitArea = new Rectangle(0, 0, w, h);
    c.on('pointerover', () => {
      draw(true);
      if (!blocked) sound.play('hover', { volume: 0.4 });
    });
    c.on('pointerout', () => draw(false));
    c.on('pointertap', (e: FederatedPointerEvent) => {
      if (e.button !== 0 || this.modal) return;
      if (blocked) {
        sound.play('error');
        this.toaster.show(blocked, 'warn');
        return;
      }
      if (this.typing) this.finishTyping();
      onClick();
    });
    this.body.addChild(c);
    gsap.fromTo(c, { alpha: 0, x: x + 30 }, { alpha: 1, x, duration: 0.35, delay: 0.2 + (y - 560) / 900 });
  }

  private choose(i: number): void {
    const err = chooseEvent(this.run, i);
    if (err) {
      sound.play('error');
      this.toaster.show(err, 'warn');
      return;
    }
    const p = this.run.pending;
    const changes = p.k === 'event' ? p.result?.changes ?? [] : [];
    sound.play(changes.some((c) => c.startsWith('유물')) ? 'relic' : changes.some((c) => c.startsWith('LP -')) ? 'hit' : 'engrave', { volume: 0.7 });
    const cx = ART.x + ART.w / 2;
    const cy = ART.y + ART.h * 0.42;
    ring(this.fx, cx, cy, this.def.color, 40, 360, 0.7, 8);
    burst(this.fx, cx, cy, this.def.color, 30, 300, 6);
    this.commit();
    this.render();
  }

  private proceed(): void {
    if (this.modal) return;
    const step = eventPickStep(this.run);
    if (step) {
      this.openModal(
        new DeckOverlay(this.run.deck, {
          title: step.f === 'remove' ? '제거할 카드를 고른다' : '복제할 카드를 고른다',
          subtitle: step.f === 'remove' ? '고른 카드는 이번 런에서 사라진다' : '고른 카드와 똑같은 카드 1장이 덱에 추가된다',
          pickable: () => true,
          cancelLabel: '건너뛰기',
          onPick: (i) => {
            const name = getCardDef(this.run.deck[i]).name;
            const err = eventPick(this.run, i);
            this.closeModal();
            if (err) {
              sound.play('error');
              this.toaster.show(err, 'warn');
              return;
            }
            sound.play(step.f === 'remove' ? 'destroy' : 'engrave');
            this.toaster.show(step.f === 'remove' ? `「${name}」 제거` : `「${name}」 복제`, 'good');
            this.commit();
            this.render();
          },
          onClose: () => {
            eventSkipPick(this.run);
            this.closeModal();
            this.commit();
            this.render();
          },
        }),
      );
      return;
    }
    eventContinue(this.run);
    this.ctl.commit();
    this.ctl.advance();
  }

  private finishTyping(): void {
    if (!this.typing) return;
    this.typing.text.text = this.typing.full;
    this.typing = null;
  }

  protected override tick(dt: number): void {
    this.t += dt / 60;
    const g = this.rings;
    g.clear();
    for (let k = 0; k < 3; k++) {
      const r = 170 + k * 60 + Math.sin(this.t * 1.5 + k) * 6;
      g.circle(0, 0, r).stroke({ width: 1.5, color: this.def.color, alpha: 0.18 - k * 0.04 });
      const n = 12 + k * 6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + this.t * (k % 2 ? -0.2 : 0.15);
        g.moveTo(Math.cos(a) * r, Math.sin(a) * r).lineTo(Math.cos(a) * (r + 10), Math.sin(a) * (r + 10));
      }
      g.stroke({ width: 2, color: this.def.color, alpha: 0.22 - k * 0.05 });
    }
    // 이야기 타자 효과
    const ty = this.typing;
    if (ty) {
      ty.shown += dt * 1.6;
      const n = Math.min(ty.full.length, Math.floor(ty.shown));
      ty.text.text = ty.full.slice(0, n);
      if (n >= ty.full.length) this.typing = null;
    }
  }
}
