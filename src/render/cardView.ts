/**
 * 카드 하나의 화면 표현. 로직 상태는 갖지 않고, BattleView가 상태를 읽어 값을 밀어넣는다.
 * 모드: full(패/미리보기 — 전체 텍스트) / field(필드 — 일러스트 + 큰 ATK/DEF)
 */
import gsap from 'gsap';
import { Container, type DestroyOptions, FederatedPointerEvent, FillGradient, Graphics, Sprite, Text } from 'pixi.js';
import type { CardDef, StatusId } from '../engine/types';
import { ATTRIBUTES, TRIBES } from '../data/attributes';
import { STATUSES } from '../data/keywords';
import { describeCard, kindLabel } from '../engine/describe';
import { ART_H, ART_W, getCardArt, getCardBack } from './cardArt';
import { COLORS, FONT_BODY, FONT_NUM, FONT_TITLE, RARITY_COLORS, TEXT_RES } from './theme';
import { FoilFilter, foilModeForRarity } from './fx/filters';
import { fxTimeScale } from './fx/timeScale';

export const CARD_W = 240;
export const CARD_H = 336;

export type Highlight = 'playable' | 'target' | 'selected' | 'danger' | null;

export function frameColor(def: CardDef): number {
  if (def.kind === 'spell') return COLORS.spell;
  if (def.kind === 'trap') return COLORS.trap;
  return ATTRIBUTES[def.attribute ?? 'light'].color;
}

/** 레어도 테두리: 노멀 없음 / 레어 은박 / 슈퍼 무지개 / 울트라 금박 이중선 / 시크릿 프리즘 */
function drawRarityRim(g: Graphics, rarity: string, w: number, h: number): void {
  const x = -w / 2 - 3, y = -h / 2 - 3, rw = w + 6, rh = h + 6;
  if (rarity === 'rare') {
    g.roundRect(x, y, rw, rh, 16).stroke({ width: 3, color: 0xdfe8f5, alpha: 0.95 });
  } else if (rarity === 'super') {
    const grad = new FillGradient({
      type: 'linear', start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, textureSpace: 'local',
      colorStops: [
        { offset: 0, color: 0xff4fd8 }, { offset: 0.25, color: 0xffd84a }, { offset: 0.5, color: 0x5dffb0 },
        { offset: 0.75, color: 0x3cc8ff }, { offset: 1, color: 0xb070ff },
      ],
    });
    g.roundRect(x, y, rw, rh, 16).stroke({ width: 4, fill: grad });
  } else if (rarity === 'ultra') {
    g.roundRect(x - 2, y - 2, rw + 4, rh + 4, 18).stroke({ width: 3, color: 0xffcf5a });
    g.roundRect(x + 3, y + 3, rw - 6, rh - 6, 14).stroke({ width: 1.5, color: 0xfff1b8, alpha: 0.9 });
  } else if (rarity === 'secret') {
    const grad = new FillGradient({
      type: 'linear', start: { x: 0, y: 0 }, end: { x: 1, y: 0.4 }, textureSpace: 'local',
      colorStops: [
        { offset: 0, color: 0x3cf0ff }, { offset: 0.33, color: 0xff3cac }, { offset: 0.66, color: 0xffd84a }, { offset: 1, color: 0x3cf0ff },
      ],
    });
    g.roundRect(x - 2, y - 2, rw + 4, rh + 4, 18).stroke({ width: 5, fill: grad });
  }
}

function fitText(t: Text, maxH: number, minSize: number): void {
  let size = Number(t.style.fontSize);
  while (t.height > maxH && size > minSize) {
    size -= 0.5;
    t.style.fontSize = size;
    t.style.lineHeight = size * 1.28;
  }
}

export class CardView extends Container {
  readonly cardUid: number;
  def: CardDef;
  readonly body = new Container();
  private front = new Container();
  private full = new Container();
  private fieldFace = new Container();
  private back: Sprite;
  private highlightG = new Graphics();
  private statText!: Text;
  private fieldAtk!: Text;
  private fieldDef!: Text;
  private statusRow = new Container();
  private costText!: Text;
  private _faceUp = true;
  private _mode: 'full' | 'field' = 'full';
  private _highlight: Highlight = null;
  private pulse = 0;
  /** 레이아웃 목표 (트윈 중복 방지용) */
  target = { x: 0, y: 0, scale: 1, rotation: 0, z: 0 };
  hovered = false;
  dragging = false;
  defensePosition = false;
  /** 포일 셰이더 (노멀 레어도는 없음) */
  private foil: FoilFilter | null = null;
  private foilTime = Math.random() * 10;
  private tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  /** 호버 시 3D 틸트 허용 여부 (패/미리보기) */
  tiltEnabled = true;

  constructor(uid: number, def: CardDef) {
    super();
    this.cardUid = uid;
    this.def = def;
    this.addChild(this.body);
    this.body.addChild(this.highlightG);
    this.body.addChild(this.front);
    this.front.addChild(this.full);
    this.front.addChild(this.fieldFace);
    this.back = new Sprite(getCardBack());
    this.back.anchor.set(0.5);
    this.back.width = CARD_W;
    this.back.height = CARD_H;
    this.body.addChild(this.back);
    this.back.visible = false;
    this.buildFull();
    this.buildField();
    this.fieldFace.visible = false;
    this.body.addChild(this.statusRow);
    // 더미 카드(uid < 0: 더미 더미, 연출용)는 포일 생략
    const fm = foilModeForRarity(def.rarity);
    if (fm && uid >= 0) {
      this.foil = new FoilFilter(fm);
      this.foil.strength = 0.3;
      this.front.filters = [this.foil.filter];
    }
    this.on('pointermove', (e: FederatedPointerEvent) => this.onTiltMove(e));
    this.on('pointerout', () => this.setTiltTarget(0, 0));
  }

  /** 파괴 시 이 카드를 대상으로 하는 트윈을 모두 정리 (파괴된 객체에 트윈이 걸리지 않도록) */
  override destroy(options?: DestroyOptions): void {
    if (this.destroyed) return;
    gsap.killTweensOf(this);
    gsap.killTweensOf(this.scale);
    gsap.killTweensOf(this.body);
    gsap.killTweensOf(this.body.scale);
    super.destroy(options);
  }

  private onTiltMove(e: FederatedPointerEvent): void {
    if (!this.tiltEnabled || this.dragging || this._mode !== 'full' || !this._faceUp) return;
    const p = this.toLocal(e.global);
    const nx = Math.max(-1, Math.min(1, p.x / (CARD_W / 2)));
    const ny = Math.max(-1, Math.min(1, p.y / (CARD_H / 2)));
    this.setTiltTarget(nx, ny);
  }

  /** -1..1: 포인터가 카드의 어느 쪽에 있는가 (가까운 쪽이 들려 보이도록) */
  setTiltTarget(nx: number, ny: number): void {
    this.tilt.tx = nx;
    this.tilt.ty = ny;
  }

  // ───────────────────────── 구성 ─────────────────────────

  private buildFull(): void {
    const def = this.def;
    const fc = frameColor(def);
    const w = CARD_W, h = CARD_H;
    const g = new Graphics();
    const bg = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: 0x121a36 },
        { offset: 1, color: 0x070a16 },
      ],
      textureSpace: 'local',
    });
    g.roundRect(-w / 2, -h / 2, w, h, 14).fill(bg);
    g.roundRect(-w / 2, -h / 2, w, h, 14).stroke({ width: 3, color: fc, alpha: 0.95 });
    g.roundRect(-w / 2 + 6, -h / 2 + 6, w - 12, h - 12, 10).stroke({ width: 1, color: fc, alpha: 0.35 });
    drawRarityRim(g, def.rarity, w, h);
    // 이름 띠
    g.roundRect(-w / 2 + 10, -h / 2 + 10, w - 20, 34, 6).fill({ color: fc, alpha: 0.16 }).stroke({ width: 1, color: fc, alpha: 0.6 });
    // 일러스트 창 테두리
    g.rect(-ART_W / 2 - 2, -h / 2 + 50, ART_W + 4, ART_H + 4).fill({ color: 0x000000 }).stroke({ width: 1.5, color: fc, alpha: 0.8 });
    // 텍스트 박스
    g.roundRect(-w / 2 + 12, -h / 2 + 226, w - 24, 84, 5).fill({ color: 0x02040c, alpha: 0.75 }).stroke({ width: 1, color: fc, alpha: 0.35 });
    this.full.addChild(g);

    const art = new Sprite(getCardArt(def));
    art.width = ART_W;
    art.height = ART_H;
    art.position.set(-ART_W / 2, -h / 2 + 52);
    this.full.addChild(art);

    // 코스트 보석
    const gem = new Graphics();
    gem.circle(-w / 2 + 18, -h / 2 + 18, 17).fill({ color: 0x041018 }).stroke({ width: 2.5, color: COLORS.cyan });
    gem.circle(-w / 2 + 18, -h / 2 + 18, 21).stroke({ width: 1, color: COLORS.cyan, alpha: 0.4 });
    this.full.addChild(gem);
    this.costText = new Text({ text: String(def.cost), style: { fontFamily: FONT_NUM, fontSize: 20, fontWeight: '900', fill: COLORS.cyan }, resolution: TEXT_RES });
    this.costText.anchor.set(0.5);
    this.costText.position.set(-w / 2 + 18, -h / 2 + 18);
    this.full.addChild(this.costText);

    const name = new Text({ text: def.name, style: { fontFamily: FONT_BODY, fontSize: 17, fontWeight: '900', fill: COLORS.white }, resolution: TEXT_RES });
    name.anchor.set(0, 0.5);
    name.position.set(-w / 2 + 42, -h / 2 + 27);
    const maxNameW = w - 60;
    if (name.width > maxNameW) name.scale.x = maxNameW / name.width;
    this.full.addChild(name);

    // 레벨 별 / 종류 라벨
    if (def.kind === 'monster') {
      const lv = def.level ?? 1;
      const stars = new Graphics();
      const starR = 5.5;
      for (let i = 0; i < lv; i++) {
        const x = w / 2 - 18 - i * 13;
        const y = -h / 2 + 50 + ART_H + 14;
        const pts: number[] = [];
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2 - Math.PI / 2;
          const r = k % 2 === 0 ? starR : starR * 0.45;
          pts.push(x + Math.cos(a) * r, y + Math.sin(a) * r);
        }
        stars.poly(pts).fill({ color: COLORS.gold }).stroke({ width: 0.8, color: 0x7a4b00 });
      }
      this.full.addChild(stars);
    }
    const typeStr =
      def.kind === 'monster'
        ? `${ATTRIBUTES[def.attribute ?? 'light'].name} / ${TRIBES[def.tribe ?? 'warrior'].name}`
        : kindLabel(def);
    const typeText = new Text({ text: `[${typeStr}]`, style: { fontFamily: FONT_BODY, fontSize: 12, fontWeight: '700', fill: fc }, resolution: TEXT_RES });
    typeText.position.set(-w / 2 + 14, -h / 2 + 50 + ART_H + 6);
    this.full.addChild(typeText);

    const lines = describeCard(def);
    const bodyStr = lines.length ? lines.join('\n') : def.flavor ? '' : '';
    const textW = w - 36;
    const body = new Text({
      text: bodyStr || (def.flavor ? `“${def.flavor}”` : ''),
      style: {
        fontFamily: FONT_BODY,
        fontSize: 12.5,
        lineHeight: 16,
        fontWeight: bodyStr ? '500' : '400',
        fontStyle: bodyStr ? 'normal' : 'italic',
        fill: bodyStr ? 0xdfe8ff : 0x9aa7cc,
        wordWrap: true,
        breakWords: true,
        wordWrapWidth: textW,
      },
      resolution: TEXT_RES,
    });
    body.position.set(-w / 2 + 18, -h / 2 + 231);
    fitText(body, def.kind === 'monster' ? 52 : 74, 9.5);
    this.full.addChild(body);

    if (bodyStr && def.flavor && body.height < (def.kind === 'monster' ? 36 : 56)) {
      const fl = new Text({
        text: def.flavor,
        style: { fontFamily: FONT_BODY, fontSize: 10, lineHeight: 13, fontStyle: 'italic', fill: 0x8792b8, wordWrap: true, breakWords: true, wordWrapWidth: textW },
        resolution: TEXT_RES,
      });
      fl.position.set(-w / 2 + 18, body.y + body.height + 3);
      if (fl.y + fl.height < -h / 2 + 226 + (def.kind === 'monster' ? 62 : 82)) this.full.addChild(fl);
      else fl.destroy();
    }

    // 하단: ATK/DEF 또는 레어도
    if (def.kind === 'monster') {
      const sep = new Graphics();
      sep.rect(-w / 2 + 16, h / 2 - 34, w - 32, 1).fill({ color: fc, alpha: 0.5 });
      this.full.addChild(sep);
      this.statText = new Text({ text: '', style: { fontFamily: FONT_NUM, fontSize: 15, fontWeight: '700', fill: COLORS.white }, resolution: TEXT_RES });
      this.statText.anchor.set(1, 0.5);
      this.statText.position.set(w / 2 - 16, h / 2 - 19);
      this.full.addChild(this.statText);
      this.setFullStats(def.atk ?? 0, def.def ?? 0, def.atk ?? 0, def.def ?? 0);
    }
    const rg = new Graphics();
    const rc = RARITY_COLORS[def.rarity];
    rg.poly([-w / 2 + 22, h / 2 - 26, -w / 2 + 29, h / 2 - 19, -w / 2 + 22, h / 2 - 12, -w / 2 + 15, h / 2 - 19]).fill({ color: rc }).stroke({ width: 1, color: 0xffffff, alpha: 0.6 });
    this.full.addChild(rg);
  }

  private buildField(): void {
    const def = this.def;
    const fc = frameColor(def);
    const w = CARD_W, h = CARD_H;
    const g = new Graphics();
    g.roundRect(-w / 2, -h / 2, w, h, 14).fill({ color: 0x060914 });
    const art = new Sprite(getCardArt(def));
    // 커버 맞춤: 세로를 채우고 가로는 가운데 기준으로 잘라낸다 (왜곡 없음)
    art.height = h - 16;
    art.width = art.height * (ART_W / ART_H);
    art.position.set(-art.width / 2, -h / 2 + 8);
    const mask = new Graphics().roundRect(-w / 2 + 8, -h / 2 + 8, w - 16, h - 16, 10).fill(0xffffff);
    art.mask = mask;
    this.fieldFace.addChild(g, art, mask);
    const frame = new Graphics();
    frame.roundRect(-w / 2, -h / 2, w, h, 14).stroke({ width: 5, color: fc });
    frame.roundRect(-w / 2 + 8, -h / 2 + 8, w - 16, h - 16, 10).stroke({ width: 1.5, color: fc, alpha: 0.5 });
    drawRarityRim(frame, def.rarity, w, h);
    // 이름 띠
    frame.roundRect(-w / 2 + 8, -h / 2 + 8, w - 16, 40, 10).fill({ color: 0x000000, alpha: 0.65 });
    this.fieldFace.addChild(frame);
    const name = new Text({ text: def.name, style: { fontFamily: FONT_BODY, fontSize: 24, fontWeight: '900', fill: COLORS.white }, resolution: TEXT_RES });
    name.anchor.set(0.5);
    name.position.set(0, -h / 2 + 28);
    if (name.width > w - 30) name.scale.x = (w - 30) / name.width;
    this.fieldFace.addChild(name);
    if (def.kind === 'monster') {
      const band = new Graphics();
      band.roundRect(-w / 2 + 8, h / 2 - 82, w - 16, 74, 10).fill({ color: 0x000000, alpha: 0.78 });
      band.rect(-w / 2 + 8, h / 2 - 82, w - 16, 2).fill({ color: fc });
      this.fieldFace.addChild(band);
      this.fieldAtk = new Text({ text: '', style: { fontFamily: FONT_NUM, fontSize: 38, fontWeight: '900', fill: COLORS.white }, resolution: TEXT_RES });
      this.fieldAtk.anchor.set(0.5);
      this.fieldAtk.position.set(-w / 4 + 4, h / 2 - 40);
      this.fieldDef = new Text({ text: '', style: { fontFamily: FONT_NUM, fontSize: 38, fontWeight: '900', fill: COLORS.white }, resolution: TEXT_RES });
      this.fieldDef.anchor.set(0.5);
      this.fieldDef.position.set(w / 4 - 4, h / 2 - 40);
      const la = new Text({ text: 'ATK', style: { fontFamily: FONT_NUM, fontSize: 14, fontWeight: '700', fill: 0xff9a7a }, resolution: TEXT_RES });
      la.anchor.set(0.5);
      la.position.set(-w / 4 + 4, h / 2 - 70);
      const ld = new Text({ text: 'DEF', style: { fontFamily: FONT_NUM, fontSize: 14, fontWeight: '700', fill: 0x8ac8ff }, resolution: TEXT_RES });
      ld.anchor.set(0.5);
      ld.position.set(w / 4 - 4, h / 2 - 70);
      this.fieldFace.addChild(la, ld, this.fieldAtk, this.fieldDef);
      // 레벨
      const lv = new Text({ text: `Lv${def.level ?? 1}`, style: { fontFamily: FONT_NUM, fontSize: 18, fontWeight: '900', fill: COLORS.gold, stroke: { color: 0x000000, width: 4 } }, resolution: TEXT_RES });
      lv.anchor.set(1, 0);
      lv.position.set(w / 2 - 14, -h / 2 + 52);
      this.fieldFace.addChild(lv);
      this.setFieldStats(def.atk ?? 0, def.def ?? 0, def.atk ?? 0, def.def ?? 0);
    } else {
      const label = new Text({ text: kindLabel(def), style: { fontFamily: FONT_TITLE, fontSize: 30, fill: fc, stroke: { color: 0x000000, width: 5 } }, resolution: TEXT_RES });
      label.anchor.set(0.5);
      label.position.set(0, h / 2 - 40);
      this.fieldFace.addChild(label);
    }
  }

  // ───────────────────────── 상태 반영 ─────────────────────────

  private statColor(v: number, base: number): number {
    if (v > base) return COLORS.green;
    if (v < base) return COLORS.red;
    return COLORS.white;
  }

  private setFullStats(atk: number, def: number, baseAtk: number, baseDef: number): void {
    if (!this.statText) return;
    this.statText.text = `ATK ${atk}  /  DEF ${def}`;
    this.statText.style.fill = atk !== baseAtk || def !== baseDef ? (atk + def >= baseAtk + baseDef ? COLORS.green : COLORS.red) : COLORS.white;
  }

  private setFieldStats(atk: number, def: number, baseAtk: number, baseDef: number): void {
    if (!this.fieldAtk) return;
    this.fieldAtk.text = String(atk);
    this.fieldDef.text = String(def);
    this.fieldAtk.style.fill = this.statColor(atk, baseAtk);
    this.fieldDef.style.fill = this.statColor(def, baseDef);
    for (const t of [this.fieldAtk, this.fieldDef]) {
      t.scale.set(1);
      if (t.width > 96) t.scale.set(96 / t.width);
    }
  }

  setStats(atk: number, def: number): void {
    const baseAtk = this.def.atk ?? 0;
    const baseDef = this.def.def ?? 0;
    this.setFullStats(atk, def, baseAtk, baseDef);
    this.setFieldStats(atk, def, baseAtk, baseDef);
  }

  setCostDisplay(cost: number, affordable: boolean): void {
    this.costText.text = String(cost);
    this.costText.style.fill = affordable ? COLORS.cyan : COLORS.red;
  }

  setStatuses(statuses: Partial<Record<StatusId, number>>, stealth: boolean): void {
    this.statusRow.removeChildren().forEach((c) => c.destroy());
    const entries = Object.entries(statuses).filter(([, v]) => (v ?? 0) > 0) as [StatusId, number][];
    const colors: Record<StatusId, number> = { seal: 0xb388ff, vulnerable: 0xff6b6b, weak: 0xffb86b, stealth: 0x7fd4ff };
    entries.forEach(([id, v], i) => {
      const c = new Container();
      const g = new Graphics();
      g.roundRect(0, 0, 92, 34, 8).fill({ color: 0x000000, alpha: 0.85 }).stroke({ width: 2, color: colors[id] });
      const t = new Text({ text: `${STATUSES[id].name} ${v}`, style: { fontFamily: FONT_BODY, fontSize: 19, fontWeight: '900', fill: colors[id] }, resolution: TEXT_RES });
      t.anchor.set(0.5);
      t.position.set(46, 17);
      c.addChild(g, t);
      c.position.set(-CARD_W / 2 + 6 + i * 98, -CARD_H / 2 - 40);
      this.statusRow.addChild(c);
    });
    this.front.alpha = stealth ? 0.55 : 1;
  }

  get faceUp(): boolean {
    return this._faceUp;
  }

  setFaceUp(up: boolean): void {
    this._faceUp = up;
    this.front.visible = up;
    this.back.visible = !up;
  }

  get mode(): 'full' | 'field' {
    return this._mode;
  }

  setMode(mode: 'full' | 'field'): void {
    this._mode = mode;
    this.full.visible = mode === 'full';
    this.fieldFace.visible = mode === 'field';
    this.statusRow.visible = mode === 'field';
  }

  setHighlight(h: Highlight): void {
    if (h === this._highlight) return;
    this._highlight = h;
    this.drawHighlight();
  }

  get highlight(): Highlight {
    return this._highlight;
  }

  private drawHighlight(): void {
    const g = this.highlightG;
    g.clear();
    const h = this._highlight;
    if (!h) return;
    const color = h === 'playable' ? COLORS.cyan : h === 'target' ? COLORS.magenta : h === 'selected' ? COLORS.gold : COLORS.red;
    const a = 0.55 + Math.sin(this.pulse) * 0.25;
    for (let i = 0; i < 4; i++) {
      const pad = 4 + i * 5;
      g.roundRect(-CARD_W / 2 - pad, -CARD_H / 2 - pad, CARD_W + pad * 2, CARD_H + pad * 2, 16 + pad).stroke({ width: 4, color, alpha: a * (1 - i * 0.24) });
    }
  }

  /** 매 프레임 호출 (하이라이트 맥동) */
  tick(dt: number): void {
    if (this._highlight) {
      this.pulse += dt * 0.08;
      this.drawHighlight();
    }
    // 3D 틸트: 목표값으로 부드럽게 수렴
    const tl = this.tilt;
    if (this.dragging || !this.tiltEnabled) {
      tl.tx = 0;
      tl.ty = 0;
    }
    const k = Math.min(1, 0.22 * dt);
    tl.x += (tl.tx - tl.x) * k;
    tl.y += (tl.ty - tl.y) * k;
    if (Math.abs(tl.x) > 0.002 || Math.abs(tl.y) > 0.002 || this.body.skew.x !== 0 || this.body.skew.y !== 0) {
      if (Math.abs(tl.x) < 0.002 && Math.abs(tl.y) < 0.002) {
        tl.x = tl.y = 0;
      }
      // 좌우 회전: 세로 기울임 + 가로 축소 / 상하 회전: 가로 기울임 + 세로 축소
      this.body.skew.set(-tl.y * 0.05, tl.x * 0.07);
      this.body.scale.set(1 - Math.abs(tl.x) * 0.05, 1 - Math.abs(tl.y) * 0.035);
    }
    if (this.foil) {
      this.foilTime += (dt / 60) * fxTimeScale();
      this.foil.time = this.foilTime;
      const hovering = Math.abs(tl.tx) + Math.abs(tl.ty) > 0.001;
      if (hovering) this.foil.setLight(tl.x, tl.y);
      else this.foil.setLight(Math.sin(this.foilTime * 0.5) * 0.6, Math.cos(this.foilTime * 0.37) * 0.35);
      const target = hovering || this.hovered ? 0.95 : this._mode === 'field' ? 0.4 : 0.32;
      this.foilStrength += (target - this.foilStrength) * k;
      this.foil.strength = this.foilStrength;
    }
  }
  private foilStrength = 0.3;
}
