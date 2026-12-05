/**
 * 지도 화면: 막의 갈림길 지도. 아래(1층)에서 위(보스)로 오른다.
 * 갈 수 있는 노드는 맥동하고, 지나온 길은 시안 선으로 남는다. 휠/드래그로 스크롤.
 */
import { Container, FederatedPointerEvent, FillGradient, Graphics, Rectangle, Text } from 'pixi.js';
import gsap from 'gsap';
import { music } from '../audio/music';
import { sound } from '../audio/sound';
import { ACT_NAMES, BOSS_ROW, MAP_ROWS, NODE_INFO, type MapNode, type NodeType } from '../run/map';
import { actBoss, availableNodes, enterNode } from '../run/runState';
import { COLORS, FONT_BODY, FONT_TITLE, H, TEXT_RES, W } from '../render/theme';
import { holoPanel, ring, burst } from '../render/widgets';
import { ScrollArea, label, wrapText } from '../render/uiKit';
import { HUD_H } from '../render/runWidgets';
import { RunScreen, type RunCtl } from './runScreen';

const VIEW_W = 1440;
const VIEW_H = H - HUD_H;
const COL_GAP = 168;
const ROW_GAP = 128;
const X0 = 216;
const TOP_PAD = 250;
const CONTENT_H = TOP_PAD + (MAP_ROWS - 1) * ROW_GAP + 140;
const NODE_R = 32;
const BOSS_R = 70;

interface NodeView {
  node: MapNode;
  c: Container;
  halo: Graphics;
  x: number;
  y: number;
  state: 'visited' | 'current' | 'available' | 'reachable' | 'closed';
}

export class MapScreen extends RunScreen {
  private area = new ScrollArea(VIEW_W, VIEW_H);
  private edges = new Graphics();
  private flow = new Graphics();
  private nodeLayer = new Container();
  private views: NodeView[] = [];
  private tip = new Container();
  private t = 0;
  private locked = false;

  constructor(ctl: RunCtl) {
    super(ctl);
    music.play('title', 1.2);
    this.main.addChild(this.buildBackground());
    this.area.position.set(0, HUD_H);
    this.area.content.addChild(this.edges, this.flow, this.nodeLayer);
    this.main.addChild(this.area);
    this.buildNodes();
    this.drawEdges();
    this.buildSidePanel();
    this.tip.visible = false;
    this.tip.eventMode = 'none';
    this.main.addChild(this.tip);
    this.scrollToCurrent();
    if (!this.run.pos) this.actBanner();
  }

  // ───────────────────────── 배경 ─────────────────────────

  private buildBackground(): Container {
    const c = new Container();
    const g = new Graphics();
    g.rect(0, 0, W, H).fill(
      new FillGradient({
        type: 'linear',
        start: { x: 0, y: 0 },
        end: { x: 0, y: 1 },
        colorStops: [
          { offset: 0, color: 0x0d0618 },
          { offset: 0.45, color: 0x060a1c },
          { offset: 1, color: 0x02040b },
        ],
        textureSpace: 'local',
      }),
    );
    // 바닥 그리드 + 세로 탑 기둥
    for (let x = 0; x <= VIEW_W; x += 60) g.moveTo(x, HUD_H).lineTo(x, H);
    g.stroke({ width: 1, color: 0x14204a, alpha: 0.35 });
    for (let y = HUD_H; y <= H; y += 60) g.moveTo(0, y).lineTo(VIEW_W, y);
    g.stroke({ width: 1, color: 0x14204a, alpha: 0.25 });
    for (let k = 0; k < 3; k++) g.rect(VIEW_W / 2 - 90 + k * 60, HUD_H, 2, VIEW_H).fill({ color: COLORS.magenta, alpha: 0.05 });
    c.addChild(g);
    return c;
  }

  // ───────────────────────── 노드 ─────────────────────────

  private posOf(n: MapNode): { x: number; y: number } {
    if (n.row === BOSS_ROW) return { x: X0 + 3 * COL_GAP, y: 120 };
    return { x: X0 + n.col * COL_GAP + n.jx * 46, y: TOP_PAD + (MAP_ROWS - 1 - n.row) * ROW_GAP + n.jy * 34 };
  }

  private buildNodes(): void {
    const run = this.run;
    const avail = new Set(availableNodes(run).map((n) => `${n.row}|${n.col}`));
    const visited = new Set(run.path.map((p) => `${p.row}|${p.col}`));
    const reach = this.reachable();
    for (const row of run.map.rows) {
      for (const n of row) {
        const key = `${n.row}|${n.col}`;
        const cur = run.pos && run.pos.row === n.row && run.pos.col === n.col;
        const state: NodeView['state'] = cur ? 'current' : visited.has(key) ? 'visited' : avail.has(key) ? 'available' : reach.has(key) ? 'reachable' : 'closed';
        this.views.push(this.makeNode(n, state));
      }
    }
  }

  /** 현재 위치에서 앞으로 갈 수 있는 모든 노드 */
  private reachable(): Set<string> {
    const run = this.run;
    const out = new Set<string>();
    let frontier: MapNode[] = run.pos ? availableNodes({ ...run, pending: { k: 'map' } }) : run.map.rows[0];
    while (frontier.length) {
      const next: MapNode[] = [];
      for (const n of frontier) {
        const k = `${n.row}|${n.col}`;
        if (out.has(k)) continue;
        out.add(k);
        if (n.row === MAP_ROWS - 1) next.push(...run.map.rows[BOSS_ROW]);
        else if (n.row < MAP_ROWS - 1) for (const c of n.next) {
          const m = run.map.rows[n.row + 1].find((x) => x.col === c);
          if (m) next.push(m);
        }
      }
      frontier = next;
    }
    return out;
  }

  private makeNode(n: MapNode, state: NodeView['state']): NodeView {
    const info = NODE_INFO[n.type];
    const { x, y } = this.posOf(n);
    const boss = n.type === 'boss';
    const r = boss ? BOSS_R : NODE_R;
    const c = new Container();
    c.position.set(x, y);
    const halo = new Graphics();
    halo.blendMode = 'add';
    const g = new Graphics();
    const col = info.color;
    const dim = state === 'closed' || state === 'visited';
    g.circle(0, 0, r).fill({ color: state === 'visited' ? 0x0d1834 : 0x060a1c, alpha: 0.96 });
    g.circle(0, 0, r).stroke({ width: state === 'available' ? 3 : 2, color: state === 'visited' ? 0x4a5a88 : col, alpha: dim ? 0.55 : 1 });
    if (boss) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        g.moveTo(Math.cos(a) * (r + 6), Math.sin(a) * (r + 6)).lineTo(Math.cos(a) * (r + 18), Math.sin(a) * (r + 18));
      }
      g.stroke({ width: 3, color: col, alpha: 0.8 });
      g.circle(0, 0, r - 10).stroke({ width: 1, color: col, alpha: 0.5 });
    }
    const glyph = new Text({
      text: info.glyph,
      style: { fontFamily: FONT_TITLE, fontSize: boss ? 66 : 30, fill: state === 'visited' ? 0x6a7aa8 : col, dropShadow: dim ? undefined : { color: col, blur: 10, distance: 0, alpha: 0.8 } },
      resolution: TEXT_RES,
    });
    glyph.anchor.set(0.5);
    c.addChild(halo, g, glyph);
    if (state === 'visited') {
      const check = new Graphics().moveTo(-12, 0).lineTo(-3, 10).lineTo(14, -10).stroke({ width: 4, color: COLORS.cyan, alpha: 0.9 });
      check.position.set(r * 0.55, r * 0.55);
      c.addChild(check);
    }
    if (state === 'current') {
      const cur = new Graphics().circle(0, 0, r + 9).stroke({ width: 3, color: 0xffffff, alpha: 0.9 });
      c.addChild(cur);
    }
    c.alpha = state === 'closed' ? 0.32 : state === 'reachable' ? 0.72 : 1;
    c.eventMode = 'static';
    c.cursor = state === 'available' ? 'pointer' : 'default';
    c.hitArea = new Rectangle(-r - 10, -r - 10, (r + 10) * 2, (r + 10) * 2);
    const v: NodeView = { node: n, c, halo, x, y, state };
    c.on('pointerover', () => {
      this.showTip(v);
      if (state === 'available') {
        sound.play('hover', { volume: 0.4 });
        gsap.to(c.scale, { x: 1.18, y: 1.18, duration: 0.15 });
      }
    });
    c.on('pointerout', () => {
      this.tip.visible = false;
      gsap.to(c.scale, { x: 1, y: 1, duration: 0.15 });
    });
    c.on('pointertap', (e: FederatedPointerEvent) => {
      if (e.button !== 0 || this.area.dragged || this.modal) return;
      if (state === 'available') this.choose(v);
      else if (state !== 'current' && state !== 'visited') sound.play('error', { volume: 0.5 });
    });
    this.nodeLayer.addChild(c);
    return v;
  }

  private drawEdges(): void {
    const g = this.edges;
    g.clear();
    const run = this.run;
    const pathSet = new Set<string>();
    for (let i = 1; i < run.path.length; i++) pathSet.add(`${run.path[i - 1].row}|${run.path[i - 1].col}>${run.path[i].row}|${run.path[i].col}`);
    const view = (row: number, col: number) => this.views.find((v) => v.node.row === row && v.node.col === col);
    for (const v of this.views) {
      const n = v.node;
      const targets = n.row === MAP_ROWS - 1 ? this.run.map.rows[BOSS_ROW].map((b) => ({ row: BOSS_ROW, col: b.col })) : n.row < MAP_ROWS - 1 ? n.next.map((c) => ({ row: n.row + 1, col: c })) : [];
      for (const t of targets) {
        const tv = view(t.row, t.col);
        if (!tv) continue;
        const walked = pathSet.has(`${n.row}|${n.col}>${t.row}|${t.col}`);
        const live = v.state === 'current' && tv.state === 'available';
        const open = (v.state === 'available' || v.state === 'reachable' || v.state === 'current') && (tv.state === 'reachable' || tv.state === 'available');
        const color = walked ? COLORS.cyan : live ? COLORS.gold : open ? 0x6a7ab8 : 0x2a3460;
        const alpha = walked ? 0.95 : live ? 0.85 : open ? 0.55 : 0.25;
        const width = walked ? 4 : live ? 3 : 2;
        this.dashed(g, v.x, v.y, tv.x, tv.y, v.node.type === 'boss' ? BOSS_R : NODE_R, tv.node.type === 'boss' ? BOSS_R : NODE_R, walked);
        g.stroke({ width, color, alpha });
      }
    }
  }

  private dashed(g: Graphics, x1: number, y1: number, x2: number, y2: number, r1: number, r2: number, solid: boolean): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    const sx = x1 + ux * (r1 + 6);
    const sy = y1 + uy * (r1 + 6);
    const ex = x2 - ux * (r2 + 6);
    const ey = y2 - uy * (r2 + 6);
    if (solid) {
      g.moveTo(sx, sy).lineTo(ex, ey);
      return;
    }
    const total = Math.hypot(ex - sx, ey - sy);
    for (let d = 0; d < total; d += 16) {
      const e = Math.min(total, d + 9);
      g.moveTo(sx + ux * d, sy + uy * d).lineTo(sx + ux * e, sy + uy * e);
    }
  }

  // ───────────────────────── 툴팁 · 패널 ─────────────────────────

  private showTip(v: NodeView): void {
    const info = NODE_INFO[v.node.type];
    this.tip.removeChildren().forEach((c) => c.destroy({ children: true }));
    const w = 360;
    const name = label(info.name, 24, info.color, '400', FONT_TITLE);
    let body = info.desc;
    if (v.node.type === 'boss') {
      const b = actBoss(this.run);
      body = `${b.name} — ${b.title}\n${info.desc}`;
    }
    const floor = v.node.row === BOSS_ROW ? '최상층' : `${v.node.row + 1}층`;
    const sub = label(floor + (v.state === 'available' ? '  ·  클릭해서 이동' : v.state === 'closed' ? '  ·  갈 수 없는 길' : ''), 14, COLORS.dim, '700');
    const desc = wrapText(body, w - 32, 16, COLORS.white, 23);
    name.position.set(16, 12);
    sub.position.set(16, 46);
    desc.position.set(16, 72);
    const h = desc.y + desc.height + 16;
    this.tip.addChild(holoPanel(w, h, info.color, 0.97), name, sub, desc);
    const gx = this.area.x + v.x;
    const gy = this.area.y + v.y + this.area.content.y;
    const left = gx + 50 + w > VIEW_W ? gx - 50 - w : gx + 50;
    this.tip.position.set(left, Math.max(HUD_H + 10, Math.min(H - h - 10, gy - h / 2)));
    this.tip.visible = true;
  }

  private buildSidePanel(): void {
    const x = VIEW_W + 24;
    const w = W - x - 24;
    const p = holoPanel(w, VIEW_H - 40, COLORS.panelEdge, 0.9);
    p.position.set(x, HUD_H + 20);
    this.main.addChild(p);
    const run = this.run;
    const act = label(`제${run.act}막`, 22, COLORS.gold, '900', FONT_BODY);
    act.position.set(x + 28, HUD_H + 44);
    const name = label(ACT_NAMES[run.act] ?? '', 46, COLORS.white, '400', FONT_TITLE);
    name.position.set(x + 26, HUD_H + 74);
    const boss = actBoss(run);
    const bossL = label('이 구역의 주인', 15, COLORS.dim, '700');
    bossL.position.set(x + 28, HUD_H + 150);
    const bossN = label(boss.name, 26, NODE_INFO.boss.color, '400', FONT_TITLE);
    bossN.position.set(x + 28, HUD_H + 172);
    const bossT = wrapText(boss.title, w - 56, 15, COLORS.dim, 21);
    bossT.position.set(x + 28, HUD_H + 208);
    this.main.addChild(act, name, bossL, bossN, bossT);
    // 범례
    const legendY = HUD_H + 270;
    const lt = label('범례', 18, COLORS.cyan, '900');
    lt.position.set(x + 28, legendY);
    this.main.addChild(lt);
    const types: NodeType[] = ['battle', 'elite', 'rival', 'event', 'shop', 'rest', 'workshop', 'treasure'];
    types.forEach((t, i) => {
      const info = NODE_INFO[t];
      const yy = legendY + 44 + i * 50;
      const g = new Graphics().circle(0, 0, 19).fill({ color: 0x060a1c }).stroke({ width: 2, color: info.color });
      g.position.set(x + 50, yy + 12);
      const gl = new Text({ text: info.glyph, style: { fontFamily: FONT_TITLE, fontSize: 19, fill: info.color }, resolution: TEXT_RES });
      gl.anchor.set(0.5);
      gl.position.set(x + 50, yy + 12);
      const nm = label(info.name, 19, COLORS.white, '700');
      nm.position.set(x + 84, yy);
      this.main.addChild(g, gl, nm);
    });
    // 진행 정보
    const s = run.stats;
    const info = wrapText(
      `지나온 노드  ${run.floor}\n승리한 듀얼  ${s.battles}  (엘리트 ${s.elites} · 라이벌 ${s.rivals})\n유물  ${run.relics.length}개`,
      w - 56,
      16,
      COLORS.dim,
      26,
    );
    info.position.set(x + 28, H - 150);
    this.main.addChild(info);
    const hint = label(availableNodes(run).length ? '빛나는 노드를 눌러 나아간다' : '', 16, COLORS.gold, '700');
    hint.position.set(x + 28, H - 64);
    this.main.addChild(hint);
  }

  private scrollToCurrent(): void {
    const targets = this.views.filter((v) => v.state === 'available' || v.state === 'current');
    if (!targets.length) return;
    const y = Math.max(...targets.map((v) => v.y));
    this.area.setContentHeight(CONTENT_H, false);
    this.area.scrollTo(y - VIEW_H * 0.62);
  }

  private actBanner(): void {
    const c = new Container();
    c.eventMode = 'none';
    const band = new Graphics().rect(0, -90, VIEW_W, 180).fill({ color: 0x01020a, alpha: 0.82 });
    band.rect(0, -90, VIEW_W, 2).fill({ color: COLORS.gold, alpha: 0.6 }).rect(0, 88, VIEW_W, 2).fill({ color: COLORS.gold, alpha: 0.6 });
    const a = label(`제${this.run.act}막`, 30, COLORS.gold, '900', FONT_BODY);
    a.anchor.set(0.5);
    a.position.set(VIEW_W / 2, -40);
    const n = new Text({ text: ACT_NAMES[this.run.act] ?? '', style: { fontFamily: FONT_TITLE, fontSize: 78, fill: COLORS.white, letterSpacing: 10, dropShadow: { color: COLORS.cyan, blur: 24, distance: 0, alpha: 0.9 } }, resolution: TEXT_RES });
    n.anchor.set(0.5);
    n.position.set(VIEW_W / 2, 26);
    c.addChild(band, a, n);
    c.position.set(0, H / 2);
    this.fx.addChild(c);
    gsap.fromTo(c, { alpha: 0 }, { alpha: 1, duration: 0.6 });
    gsap.fromTo(n, { x: VIEW_W / 2 - 60 }, { x: VIEW_W / 2, duration: 2.6, ease: 'power1.out' });
    gsap.to(c, { alpha: 0, duration: 0.8, delay: 2.2, onComplete: () => c.destroy({ children: true }) });
  }

  // ───────────────────────── 이동 ─────────────────────────

  private choose(v: NodeView): void {
    if (this.locked) return;
    this.locked = true;
    this.tip.visible = false;
    sound.play('click');
    const gx = this.area.x + v.x;
    const gy = this.area.y + v.y + this.area.content.y;
    ring(this.fx, gx, gy, NODE_INFO[v.node.type].color, 20, 120, 0.4, 5);
    burst(this.fx, gx, gy, NODE_INFO[v.node.type].color, 18, 200, 5);
    gsap.to(v.c.scale, { x: 1.35, y: 1.35, duration: 0.25, yoyo: true, repeat: 1 });
    gsap.delayedCall(0.45, () => {
      if (this.destroyed) return;
      if (!enterNode(this.run, v.node.row, v.node.col)) {
        this.locked = false;
        return;
      }
      this.ctl.commit();
      this.ctl.advance();
    });
  }

  protected override tick(dt: number): void {
    this.t += dt / 60;
    const pulse = 0.5 + Math.sin(this.t * 4) * 0.5;
    for (const v of this.views) {
      if (v.state !== 'available' && v.state !== 'current') continue;
      const col = NODE_INFO[v.node.type].color;
      const r = (v.node.type === 'boss' ? BOSS_R : NODE_R) + 8 + pulse * 8;
      v.halo.clear().circle(0, 0, r).fill({ color: v.state === 'current' ? 0xffffff : col, alpha: v.state === 'current' ? 0.06 : 0.12 + pulse * 0.12 });
    }
    // 지금 위치 → 갈 수 있는 노드로 흐르는 빛
    const g = this.flow;
    g.clear();
    const cur = this.views.find((v) => v.state === 'current');
    const from = cur ? [cur] : [];
    for (const a of from) {
      for (const b of this.views.filter((v) => v.state === 'available')) {
        const p = (this.t * 0.8) % 1;
        const x = a.x + (b.x - a.x) * p;
        const y = a.y + (b.y - a.y) * p;
        g.circle(x, y, 4).fill({ color: COLORS.gold, alpha: 0.9 * (1 - Math.abs(p - 0.5) * 1.6) });
      }
    }
  }
}

