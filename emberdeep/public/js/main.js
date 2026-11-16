// 잿불 심연 — 클라이언트 메인 (상태, 스냅샷 보간, 게임 루프)
'use strict';
const G = {
  joined: false, id: 0, name: '', color: '#b8432f', world: null, pvp: false, time: 0.1, dead: false, hitstop: 0,
  self: { hp: 100, mhp: 100, fl: 3, mfl: 3, em: 0, lv: { vig: 1, end: 1, str: 1 }, inv: [], lost: null, sp: null, dead: false },
  ready: new Set(), requested: new Set(), hitT: new Map(), explored: new Map(),
  ents: { p: new Map(), e: new Map(), pr: new Map() },
  playerList: [], enemyList: [], projList: [],
};

const Main = (() => {
  const INTERP = 110; // ms 만큼 과거를 그려 끊김 없이 보간
  let last = performance.now(), chunkT = 0;

  function start(name, token) {
    G.name = name;
    Net.connect(name, token);
  }

  // ── 서버 메시지 ──
  Net.on('err', (m) => { if (!G.joined) UI.loginError(m.m); else UI.toast(m.m); });
  Net.on('welcome', (m) => {
    G.id = m.id; G.pvp = m.pvp; G.time = m.time; G.color = m.color;
    localStorage.setItem('ed_token_' + G.name, m.token);
    const w = (G.world = new AF.World(m.seed));
    w.trackDiffs = false;
    // 아직 서버 변경분을 받지 못한 청크는 단단한 벽으로 취급 (뚫고 지나가지 않게)
    w.isSolid = (x, y) => (G.ready.has(Math.floor(x / AF.CW)) ? AF.blocks[w.get(x, y)].solid : true);
    Local.init(m.x, m.y);
    R.snapCamera();
    G.joined = true;
    UI.joined();
    requestChunks();
  });
  Net.on('chunk', (m) => {
    if (!G.world) return;
    G.world.chunks.delete(m.cx);
    G.world.applyDiffs(m.cx, m.d);
    G.ready.add(m.cx);
  });
  Net.on('tile', (m) => { if (G.world) G.world.set(m.x, m.y, m.id); });
  Net.on('self', (m) => {
    const prevHp = G.self.hp;
    // 인벤토리 변화 → 획득 알림
    if (G.self.inv && G.self.inv.length) {
      const cnt = (inv) => { const o = {}; for (const it of inv) if (it) o[it.id] = (o[it.id] || 0) + it.n; return o; };
      const a = cnt(G.self.inv), b = cnt(m.inv);
      for (const id in b) if (b[id] > (a[id] || 0)) HUD.addFeed(id, b[id] - (a[id] || 0));
    }
    G.self = m;
    G.dead = m.dead;
    if (m.hp > prevHp + 1 && !m.dead) R.text(Local.cx(), Local.b.y - 4, '+' + (m.hp - prevHp), '#ffcf8a');
    UI.refresh();
  });
  Net.on('s', onSnapshot);
  Net.on('died', () => { G.dead = true; Local.anim = 'dead'; UI.closeAll(); UI.banner('잿불이 꺼졌다', 'death', true); });
  Net.on('respawn', (m) => {
    G.dead = false;
    Object.assign(Local.b, { x: m.x, y: m.y, vx: 0, vy: 0 });
    Local.anim = 'idle'; Local.sta = Local.maxSta(); Local.inv = 1;
    R.snapCamera();
    UI.clearBanner();
    UI.fade();
    requestChunks();
  });
  Net.on('rested', () => { Local.sta = Local.maxSta(); UI.banner('잔불이 다시 타오른다', 'rest'); R.embersBurst(Local.cx(), Local.b.y + 10, 30, false); });
  Net.on('gain', (m) => {
    if (m.em) {
      HUD.gainEmbers();
      HUD.addFeed(null, 0, `잔불  +${m.em.toLocaleString()}`);
      if (m.lost) UI.toast('잃어버린 잔불을 되찾았다');
      R.embersBurst(Local.cx(), Local.b.y - 20, Math.min(36, 8 + m.em / 25), true);
    }
  });
  Net.on('chat', (m) => UI.chat(m));
  Net.on('toast', (m) => UI.toast(m.m));
  Net.on('knock', (m) => { if (!Local.iframes()) Local.getHit(m.dir, false); });
  Net.on('pos', (m) => { Object.assign(Local.b, { x: m.x, y: m.y, vx: 0, vy: 0 }); R.snapCamera(); requestChunks(); });

  function onSnapshot(m) {
    const now = performance.now();
    G.time = m.tm;
    const seen = { p: m.p, e: m.e, pr: m.pr };
    for (const kind of ['p', 'e', 'pr']) {
      const map = G.ents[kind];
      for (const d of seen[kind]) {
        let ent = map.get(d.i);
        if (!ent) map.set(d.i, (ent = { buf: [] }));
        ent.buf.push({ t: now, d });
        ent.seen = now;
        if (ent.buf.length > 30) ent.buf.shift();
      }
      for (const [id, ent] of map) if (now - ent.seen > 400) map.delete(id);
    }
    if (m.ev) for (const ev of m.ev) R.event(ev);
  }

  // 보간된 렌더링용 목록 생성
  function interpolate() {
    const rt = performance.now() - INTERP;
    const build = (map, out, extra) => {
      out.length = 0;
      for (const ent of map.values()) {
        const buf = ent.buf;
        let i = buf.length - 1;
        while (i > 0 && buf[i].t > rt) i--;
        const a = buf[i], b = buf[i + 1];
        if (i > 0) buf.splice(0, i - 1 > 0 ? i - 1 : 0);
        const d = a.d;
        let rx = d.x, ry = d.y;
        if (b && b.t > a.t) {
          const k = AF.clamp((rt - a.t) / (b.t - a.t), 0, 1);
          rx = AF.lerp(d.x, b.d.x, k); ry = AF.lerp(d.y, b.d.y, k);
        } else if (extra && d.vx !== undefined) {
          const dt = Math.min(0.2, (rt - a.t) / 1000);
          rx = d.x + d.vx * dt; ry = d.y + d.vy * dt;
        }
        const o = Object.assign({}, d, { rx, ry });
        if (d.at !== undefined) o.tt = d.at / 1000 + Math.max(0, rt - a.t) / 1000;
        if (d.t !== undefined && typeof d.t === 'number') o.tt = d.t / 1000 + Math.max(0, rt - a.t) / 1000;
        if (b) o.vx = (b.d.x - d.x) / Math.max(0.001, (b.t - a.t) / 1000);
        out.push(o);
      }
    };
    build(G.ents.p, G.playerList, false);
    build(G.ents.e, G.enemyList, false);
    build(G.ents.pr, G.projList, true);
    G.projList = G.projList.filter((p) => !Local.hurtProj.has(p.i));
  }

  function requestChunks() {
    if (!Local.b) return;
    const pc = Math.floor(Local.b.x / AF.TILE / AF.CW);
    const want = [];
    for (let cx = pc - 3; cx <= pc + 3; cx++) if (!G.requested.has(cx)) { G.requested.add(cx); want.push(cx); }
    if (want.length) Net.send({ t: 'chunks', l: want });
    for (const cx of [...G.requested]) {
      if (Math.abs(cx - pc) > 7) { G.requested.delete(cx); G.ready.delete(cx); G.world.chunks.delete(cx); }
    }
  }

  function loop(t) {
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    if (G.joined) {
      G.time += dt / AF.DAY_LEN;
      interpolate();
      if (G.hitstop > 0) G.hitstop -= dt;
      else Local.update(dt);
      if ((chunkT -= dt) <= 0) { chunkT = 0.4; requestChunks(); }
      R.draw(dt);
    }
    if (!(G.joined && G.hitstop > 0)) Input.endFrame(); // 히트스톱 중 입력은 버리지 않고 다음 프레임으로
    requestAnimationFrame(loop);
  }

  function boot() {
    TX.build();
    R.init(document.getElementById('game'));
    Input.init(document.getElementById('game'));
    UI.init();
    requestAnimationFrame(loop);
  }

  return { start, boot };
})();

window.addEventListener('load', Main.boot);
