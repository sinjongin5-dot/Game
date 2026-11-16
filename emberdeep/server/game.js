// 잿불 심연 — 서버 게임 로직
// 권한 분담:
//  · 서버: 월드 블록, 인벤토리, 체력/잔불, 적 AI, 데미지 수치, 사망/부활
//  · 클라이언트: 자기 캐릭터 이동, 스태미나, 공격/구르기 타이밍, 명중 판정(서버가 거리·중복 검증)
// 피격 판정을 "맞는 사람의 화면" 기준으로 하기 때문에 지연이 있어도 구르기 회피가 정직하게 느껴진다.
'use strict';
const crypto = require('crypto');
const AF = require('../shared/core.js');
require('../shared/content.js');
require('../shared/world.js');
require('../shared/physics.js');
const AI = require('./ai.js');

const T = AF.TILE, P = AF.P, B = AF.B;
const COLORS = ['#b8432f', '#3b74b8', '#3f9a54', '#8a4cb0', '#d0782a', '#2a9b8f', '#c2a83e', '#9a9aa8', '#d1508f', '#5aa0e0'];
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
const int = (v) => (typeof v === 'number' && isFinite(v) ? Math.floor(v) : null);

class Game {
  constructor(store, opts = {}) {
    this.store = store;
    this.pvp = !!opts.pvp;
    const wd = store.loadWorld(opts.seed);
    this.world = new AF.World(wd.seed);
    for (const [cx, list] of Object.entries(wd.diffs || {})) this.world.diffs.set(+cx, new Map(list));
    this.time = num(wd.time, 0.05);
    this.bossCooldown = num(wd.bossCooldown, 0);
    this.saved = store.loadPlayers();
    this.players = new Map();
    this.enemies = new Map();
    this.projs = new Map();
    this.nextId = 1;
    this.aidSeq = 1;
    this.now = 0;
    this.events = [];
    this.bossId = 0;
    this.timers = { spawn: 0, save: 0, gc: 0, despawn: 0 };
    const A = AF.ARENA;
    this.arenaPx = { x: A.x * T, y: A.y * T, w: A.w * T, h: A.h * T };
  }

  // ═════════════ 접속 ═════════════
  newPlayerData(name, token) {
    const inv = AF.newInv();
    inv[0] = { id: 'broken_sword', n: 1 };
    inv[1] = { id: 'torch', n: 6 };
    const sy = this.world.surfaceY(AF.SPAWN_X);
    return {
      name, token, inv, embers: 0, lv: { vig: 1, end: 1, str: 1 },
      maxFlasks: 3, flasks: 3, hp: 100, sel: 0, lost: null,
      spawn: { x: AF.SPAWN_X * T + 3, y: sy * T - P.h - 0.01 },
      color: COLORS[Object.keys(this.saved).length % COLORS.length],
    };
  }

  join(conn, m) {
    if (conn.player) return;
    const name = String(m.name || '').replace(/[\u0000-\u001f<>&"']/g, '').trim().slice(0, 12);
    if (!name) return conn.send({ t: 'err', m: '이름을 입력하세요.' });
    for (const p of this.players.values()) if (p.name === name) return conn.send({ t: 'err', m: '이미 접속 중인 이름입니다.' });
    let token = String(m.token || '').slice(0, 64);
    let d = this.saved[name];
    if (d && d.token && d.token !== token) return conn.send({ t: 'err', m: '다른 사람이 사용 중인 이름입니다. 다른 이름을 고르세요.' });
    if (!d) {
      if (!token) token = crypto.randomBytes(16).toString('hex');
      d = this.saved[name] = this.newPlayerData(name, token);
    }
    const id = this.nextId++;
    const stats = AF.playerStats(d.lv);
    if (!(d.hp > 0)) { d.hp = stats.maxHp; d.flasks = d.maxFlasks; }
    const pos = d.pos && d.hp > 0 ? d.pos : d.spawn;
    const p = {
      id, conn, name, d, x: pos.x, y: pos.y, vx: 0, vy: 0, f: 1, a: 'idle', at: 0, h: null,
      dead: false, deadT: 0, chunks: new Set(), hurtAids: [], hitKeys: new Map(), hitWin: 0, hitN: 0, dirty: true,
    };
    conn.player = p;
    this.players.set(id, p);
    conn.send({ t: 'welcome', id, token: d.token, seed: this.world.seed, time: this.time, pvp: this.pvp, x: p.x, y: p.y, color: d.color, arena: AF.ARENA });
    this.sendSelf(p);
    this.system(`${name} 님이 심연에 들어왔습니다.`);
    console.log(`[접속] ${name} (${conn.ip}) — 현재 ${this.players.size}명`);
  }

  leave(conn) {
    const p = conn.player;
    if (!p) return;
    p.d.pos = { x: p.x, y: p.y };
    this.players.delete(p.id);
    for (const e of this.enemies.values()) if (e.target === p) e.target = null;
    this.system(`${p.name} 님이 떠났습니다.`);
    console.log(`[퇴장] ${p.name} — 현재 ${this.players.size}명`);
  }

  // ═════════════ 메시지 ═════════════
  onMessage(conn, m) {
    if (!m || typeof m.t !== 'string') return;
    // 간단한 메시지 폭주 방지
    const now = Date.now();
    if (now - (conn.rateT || 0) > 1000) { conn.rateT = now; conn.rateN = 0; }
    if (++conn.rateN > 240) return;
    if (m.t === 'join') return this.join(conn, m);
    const p = conn.player;
    if (!p) return;
    const h = this['on_' + m.t];
    if (h) h.call(this, p, m);
  }

  on_st(p, m) {
    if (p.dead) return;
    const x = num(m.x, p.x), y = num(m.y, p.y);
    if (Math.abs(x - p.x) > 600 || Math.abs(y - p.y) > 600) return this.send(p, { t: 'pos', x: p.x, y: p.y });
    p.x = x; p.y = AF.clamp(y, -200, AF.WH * T);
    p.vx = num(m.vx); p.vy = num(m.vy);
    p.f = m.f < 0 ? -1 : 1;
    p.a = typeof m.a === 'string' ? m.a.slice(0, 8) : 'idle';
    p.at = num(m.at);
    const s = int(m.s);
    if (s !== null && s >= 0 && s < 9) p.d.sel = s;
    const it = p.d.inv[p.d.sel];
    p.h = it ? it.id : null;
  }

  on_chunks(p, m) {
    if (!Array.isArray(m.l)) return;
    for (const v of m.l.slice(0, 24)) {
      const cx = int(v);
      if (cx === null || Math.abs(cx) > 100000) continue;
      p.chunks.add(cx);
      this.send(p, { t: 'chunk', cx, d: this.world.diffList(cx) });
    }
  }

  on_hit(p, m) {
    if (p.dead) return;
    const e = this.enemies.get(m.e);
    if (!e || e.hp <= 0 || e.st === 'dormant') return;
    const kind = m.k === 'heavy' ? 'heavy' : 'light';
    const it = p.d.inv[p.d.sel];
    const w = AF.weaponOf(it && it.id);
    const ex = e.x + e.w / 2, ey = e.y + e.h / 2, px = p.x + P.w / 2, py = p.y + P.h / 2;
    if (Math.abs(px - ex) > w.reach * 1.2 + e.w / 2 + 80 || Math.abs(py - ey) > e.h / 2 + 80) return;
    const key = e.id + ':' + m.q;
    if (p.hitKeys.has(key)) return;
    p.hitKeys.set(key, this.now);
    if (this.now - p.hitWin > 1) { p.hitWin = this.now; p.hitN = 0; }
    if (++p.hitN > 14) return;

    const st = AF.playerStats(p.d.lv);
    let dmg = w[kind].dmg * st.dmgMul, crit = false;
    if (e.st === 'stun' && kind === 'light') { dmg *= w.crit; crit = true; }
    else if (e.st === 'windup') dmg *= 1.15;
    dmg = Math.round(dmg);
    e.hp -= dmg;
    e.dmgBy.add(p.id);
    e.poiseT = 0;
    if (!e.target) e.target = p;
    const dir = Math.sign(ex - px) || 1;
    if (crit) { e.st = 'stagger'; e.stT = 0; }
    else {
      e.poise -= w[kind].poise;
      if (e.poise <= 0) {
        e.poise = e.def.poise;
        if (!(e.def.boss && e.st === 'active')) { e.st = 'stagger'; e.stT = 0; }
        if (!e.def.boss) { e.vx = dir * 170; if (!e.fly) e.vy = -150; }
      }
    }
    this.event({ k: 'hit', x: ex, y: e.y + 6, n: dmg, c: crit ? 1 : 0, e: e.id });
    if (e.hp <= 0) this.killEnemy(e, p);
  }

  on_hitp(p, m) {
    if (!this.pvp || p.dead) return;
    const q = this.players.get(m.p);
    if (!q || q === p || q.dead || q.a === 'roll') return;
    if (Math.abs(q.x - p.x) > 120 || Math.abs(q.y - p.y) > 80) return;
    const key = 'p' + q.id + ':' + m.q;
    if (p.hitKeys.has(key)) return;
    p.hitKeys.set(key, this.now);
    const it = p.d.inv[p.d.sel];
    const w = AF.weaponOf(it && it.id);
    const kind = m.k === 'heavy' ? 'heavy' : 'light';
    const dmg = w[kind].dmg * AF.playerStats(p.d.lv).dmgMul * 0.6;
    this.send(q, { t: 'knock', dir: Math.sign(q.x - p.x) || 1 });
    this.damagePlayer(q, dmg, p);
  }

  on_hurt(p, m) {
    if (p.dead) return;
    if (m.pr != null) {
      const pr = this.projs.get(m.pr);
      if (!pr || Math.abs(pr.x - p.x) > 160 || Math.abs(pr.y - p.y) > 160) return;
      this.projs.delete(pr.id);
      return this.damagePlayer(p, pr.dmg);
    }
    const e = this.enemies.get(m.e);
    if (!e) return;
    const h = e.aidHist.find((a) => a.aid === m.d);
    if (!h || this.now - h.t > 1.6 || p.hurtAids.includes(m.d)) return;
    p.hurtAids.push(m.d);
    if (p.hurtAids.length > 24) p.hurtAids.shift();
    const atk = e.def.attacks[h.atk];
    if (!atk || !atk.dmg) return;
    if (Math.abs(e.x - p.x) > 260 || Math.abs(e.y - p.y) > 220) return;
    this.damagePlayer(p, atk.dmg * e.mul);
  }

  on_parry(p, m) {
    if (p.dead) return;
    const e = this.enemies.get(m.e);
    if (!e) return;
    const h = e.aidHist.find((a) => a.aid === m.d);
    if (!h || this.now - h.t > 1.6 || p.hurtAids.includes(m.d)) return;
    const atk = e.def.attacks[h.atk];
    if (!atk || atk.parry === false) return;
    p.hurtAids.push(m.d);
    if (Math.abs(e.x - p.x) > 200 || Math.abs(e.y - p.y) > 160) return;
    e.st = 'stun'; e.stT = 0; e.vx = 0;
    e.dmgBy.add(p.id);
    this.event({ k: 'parry', x: e.x + e.w / 2, y: e.y + e.h / 3, e: e.id });
  }

  on_heal(p) {
    if (p.dead || p.d.flasks <= 0) return;
    const st = AF.playerStats(p.d.lv);
    p.d.flasks--;
    p.d.hp = Math.min(st.maxHp, p.d.hp + Math.round(st.maxHp * st.heal));
    p.dirty = true;
    this.event({ k: 'heal', x: p.x + P.w / 2, y: p.y, id: p.id });
  }

  on_fall(p, m) {
    const v = num(m.v);
    if (p.dead || v < 820) return;
    this.damagePlayer(p, Math.min(500, (v - 820) * 0.28));
  }

  // 블록 도달 거리 검사
  reachOk(p, tx, ty) {
    const dx = tx * T + T / 2 - (p.x + P.w / 2), dy = ty * T + T / 2 - (p.y + P.h / 2);
    return Math.hypot(dx, dy) <= (P.reach + 1.5) * T;
  }

  on_mine(p, m) {
    const x = int(m.x), y = int(m.y);
    if (p.dead || x === null || y === null || y < 0 || y >= AF.WH) return;
    const b = this.world.block(x, y);
    if (!this.reachOk(p, x, y) || b.id === 0 || b.hardness < 0) return this.send(p, { t: 'tile', x, y, id: b.id });
    this.setTile(x, y, 0);
    const it = p.d.inv[p.d.sel];
    const item = it && AF.items[it.id];
    if (b.drop && AF.canHarvest(b, item) && Math.random() < b.dropChance) {
      AF.invAdd(p.d.inv, b.drop, 1);
      p.dirty = true;
    }
    // 받침이 사라진 횃불/사다리 등은 그대로 둔다 (2D 배경 고정으로 취급)
  }

  on_place(p, m) {
    const x = int(m.x), y = int(m.y), s = int(m.s);
    if (p.dead || x === null || y === null || s === null || s < 0 || s >= AF.INV || y < 0 || y >= AF.WH) return;
    const it = p.d.inv[s];
    const def = it && AF.items[it.id];
    const cur = this.world.get(x, y);
    const reject = () => this.send(p, { t: 'tile', x, y, id: cur });
    if (!def || !def.place || cur !== 0 || !this.reachOk(p, x, y)) return reject();
    const bid = B[def.place];
    const bd = AF.blocks[bid];
    // 이웃 블록이 있어야 설치 가능
    const W = this.world;
    if (!W.get(x - 1, y) && !W.get(x + 1, y) && !W.get(x, y - 1) && !W.get(x, y + 1)) return reject();
    if (bd.solid) {
      const box = { x: x * T, y: y * T, w: T, h: T };
      for (const q of this.players.values()) if (!q.dead && AF.overlap(box, { x: q.x, y: q.y, w: P.w, h: P.h })) return reject();
      for (const e of this.enemies.values()) if (AF.overlap(box, e)) return reject();
    }
    it.n--;
    if (it.n <= 0) p.d.inv[s] = null;
    p.dirty = true;
    this.setTile(x, y, bid);
  }

  on_use(p, m) {
    const s = int(m.s);
    if (p.dead || s === null || s < 0 || s >= AF.INV) return;
    const it = p.d.inv[s];
    const def = it && AF.items[it.id];
    if (!def || !def.use) return;
    if (def.use === 'maxFlask') {
      if (p.d.maxFlasks >= 10) return this.send(p, { t: 'toast', m: '잔불 병은 더 늘릴 수 없다.' });
      p.d.maxFlasks++; p.d.flasks++;
      this.send(p, { t: 'toast', m: `잔불 병이 ${p.d.maxFlasks}개가 되었다.` });
    }
    it.n--;
    if (it.n <= 0) p.d.inv[s] = null;
    p.dirty = true;
  }

  on_swap(p, m) {
    const a = int(m.a), b = int(m.b), inv = p.d.inv;
    if (a === null || b === null || a === b || a < 0 || b < 0 || a >= AF.INV || b >= AF.INV) return;
    const A = inv[a], Bi = inv[b];
    if (A && Bi && A.id === Bi.id && AF.items[A.id].stack > 1) {
      const k = Math.min(A.n, AF.items[A.id].stack - Bi.n);
      Bi.n += k; A.n -= k;
      if (A.n <= 0) inv[a] = null;
    } else { inv[a] = Bi; inv[b] = A; }
    p.dirty = true;
  }

  on_trash(p, m) {
    const s = int(m.s);
    if (s === null || s < 0 || s >= AF.INV) return;
    p.d.inv[s] = null;
    p.dirty = true;
  }

  on_craft(p, m) {
    const r = AF.recipes[int(m.r)];
    if (!r || p.dead) return;
    const tx = Math.floor((p.x + P.w / 2) / T), ty = Math.floor((p.y + P.h / 2) / T);
    if (r.at && !AF.nearStation(this.world, tx, ty, r.at, 4)) return this.send(p, { t: 'toast', m: `${AF.blocks[B[r.at]].label} 근처에서만 만들 수 있다.` });
    if (!AF.canCraft(p.d.inv, r)) return;
    const inv = p.d.inv.map((it) => (it ? { ...it } : null));
    for (const k in r.in) AF.invRemove(inv, k, r.in[k]);
    if (AF.invAdd(inv, r.out, r.n) > 0) return this.send(p, { t: 'toast', m: '인벤토리가 가득 찼다.' });
    p.d.inv = inv;
    p.dirty = true;
  }

  nearShrine(p) {
    const tx = Math.floor((p.x + P.w / 2) / T), ty = Math.floor((p.y + P.h / 2) / T);
    return AF.nearInteract(this.world, tx, ty, 'shrine', 3);
  }

  on_rest(p) {
    if (p.dead) return;
    const s = this.nearShrine(p);
    if (!s) return;
    const st = AF.playerStats(p.d.lv);
    p.d.spawn = { x: s.x * T + 3, y: (s.y + 1) * T - P.h - 0.01 };
    p.d.hp = st.maxHp;
    p.d.flasks = p.d.maxFlasks;
    p.dirty = true;
    this.send(p, { t: 'rested' });
  }

  on_lvl(p, m) {
    if (p.dead || !this.nearShrine(p) || !['vig', 'end', 'str'].includes(m.s)) return;
    const level = AF.levelOf(p.d.lv), cost = AF.levelCost(level);
    if (p.d.embers < cost || p.d.lv[m.s] >= 60) return;
    const before = AF.playerStats(p.d.lv).maxHp;
    p.d.embers -= cost;
    p.d.lv[m.s]++;
    p.d.hp += AF.playerStats(p.d.lv).maxHp - before;
    p.dirty = true;
  }

  on_chat(p, m) {
    const msg = String(m.m || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 140);
    if (!msg) return;
    this.broadcast({ t: 'chat', n: p.name, c: p.d.color, m: msg });
    console.log(`[채팅] ${p.name}: ${msg}`);
  }

  // ═════════════ 도우미 ═════════════
  send(p, msg) { p.conn.send(msg); }
  broadcast(msg) { const s = JSON.stringify(msg); for (const p of this.players.values()) p.conn.sendRaw(s); }
  system(m) { this.broadcast({ t: 'chat', sys: 1, m }); }
  event(ev) { this.events.push(ev); }
  alivePlayers() { return [...this.players.values()].filter((p) => !p.dead); }
  inArena(x, y) { const a = this.arenaPx; return x >= a.x && x < a.x + a.w && y >= a.y && y < a.y + a.h; }

  setTile(x, y, id) {
    this.world.set(x, y, id);
    const cx = Math.floor(x / AF.CW);
    const s = JSON.stringify({ t: 'tile', x, y, id });
    for (const p of this.players.values()) if (p.chunks.has(cx)) p.conn.sendRaw(s);
  }

  sendSelf(p) {
    const d = p.d, st = AF.playerStats(d.lv);
    this.send(p, {
      t: 'self', hp: Math.max(0, Math.ceil(d.hp)), mhp: st.maxHp, fl: d.flasks, mfl: d.maxFlasks,
      em: d.embers, lv: d.lv, inv: d.inv, lost: d.lost, sp: d.spawn, dead: p.dead,
    });
    p.dirty = false;
  }

  damagePlayer(p, dmg) {
    if (p.dead) return;
    dmg = Math.max(1, Math.round(dmg));
    p.d.hp -= dmg;
    p.dirty = true;
    this.event({ k: 'phit', x: p.x + P.w / 2, y: p.y + 4, n: dmg, id: p.id });
    if (p.d.hp <= 0) this.killPlayer(p);
  }

  killPlayer(p) {
    p.dead = true;
    p.deadT = 0;
    p.d.hp = 0;
    p.d.lost = p.d.embers > 0 ? { x: p.x + P.w / 2, y: p.y + P.h - 6, n: p.d.embers } : null;
    p.d.embers = 0;
    p.dirty = true;
    this.event({ k: 'pdeath', x: p.x + P.w / 2, y: p.y + P.h / 2, id: p.id });
    this.send(p, { t: 'died' });
    for (const e of this.enemies.values()) if (e.target === p) e.target = null;
  }

  respawn(p) {
    const st = AF.playerStats(p.d.lv);
    p.dead = false;
    p.d.hp = st.maxHp;
    p.d.flasks = p.d.maxFlasks;
    p.x = p.d.spawn.x; p.y = p.d.spawn.y; p.vx = p.vy = 0;
    p.dirty = true;
    this.send(p, { t: 'respawn', x: p.x, y: p.y });
  }

  // ═════════════ 적 ═════════════
  spawnEnemy(type, x, y) {
    const def = AF.enemies[type];
    const depth = Math.max(0, y / T - 62);
    const mul = def.boss ? 1 : 1 + Math.min(1, depth / 95) * 0.9;
    const e = {
      id: this.nextId++, type, def, x, y, w: def.w, h: def.h, vx: 0, vy: 0, f: Math.random() < 0.5 ? -1 : 1, onGround: false,
      hp: Math.round(def.hp * mul), maxHp: Math.round(def.hp * mul), mul,
      st: def.boss ? 'dormant' : 'idle', stT: 0, atk: 0, aid: 0, cd: 1, poise: def.poise, poiseT: 0,
      target: null, dmgBy: new Set(), phase: 1, speedMul: 1, spd: 1, fly: def.ai === 'flyer', aidHist: [],
      wT: 0, wDir: 0, home: { x, y },
    };
    this.enemies.set(e.id, e);
    return e;
  }

  newAid(e) {
    e.aid = this.aidSeq++;
    e.aidHist.push({ aid: e.aid, atk: e.atk, t: this.now });
    if (e.aidHist.length > 4) e.aidHist.shift();
  }

  findTarget(e, filter) {
    const range = e.def.sight * T;
    const ex = e.x + e.w / 2, ey = e.y + e.h / 2;
    const cur = e.target;
    if (cur && !cur.dead && this.players.has(cur.id) && (!filter || filter(cur)) &&
        Math.abs(cur.x - ex) < range * 1.6 && Math.abs(cur.y - ey) < range) return cur;
    let best = null, bd = Infinity;
    for (const p of this.players.values()) {
      if (p.dead || (filter && !filter(p))) continue;
      const dx = Math.abs(p.x + P.w / 2 - ex), dy = Math.abs(p.y + P.h / 2 - ey);
      if (dx > range || dy > range * 0.6) continue;
      const d = dx + dy * 1.5;
      if (d < bd && (filter || AF.lineClear(this.world, ex, e.y + 6, p.x + P.w / 2, p.y + 6))) { bd = d; best = p; }
    }
    return best;
  }

  spawnProj(e, pd, t) {
    const sx = e.x + e.w / 2 + e.f * 6, sy = e.y + 10;
    const tx = t.x + P.w / 2, ty = t.y + P.h / 2;
    const dx = tx - sx, dy = ty - sy;
    const tt = Math.max(0.15, Math.abs(dx) / pd.speed);
    const pr = {
      id: this.nextId++, k: pd.type, x: sx - 5, y: sy - 2, w: 10, h: 4,
      vx: dx / tt, vy: (dy - 0.5 * pd.g * tt * tt) / tt, g: pd.g, dmg: pd.dmg * e.mul, life: 3,
    };
    this.projs.set(pr.id, pr);
  }

  spawnWaves(e) {
    for (const dir of [-1, 1]) {
      const pr = {
        id: this.nextId++, k: 'wave', x: e.x + e.w / 2 + dir * 20 - 7, y: e.y + e.h - 22, w: 14, h: 22,
        vx: dir * 270, vy: 0, g: 0, dmg: 26 * e.mul, life: 1.5, ground: true,
      };
      this.projs.set(pr.id, pr);
    }
    this.event({ k: 'quake', x: e.x + e.w / 2, y: e.y + e.h });
  }

  killEnemy(e, killer) {
    this.enemies.delete(e.id);
    this.event({ k: 'kill', x: e.x + e.w / 2, y: e.y + e.h / 2, type: e.type });
    const amount = Math.round(e.def.embers * e.mul);
    const parts = [...e.dmgBy].map((id) => this.players.get(id)).filter(Boolean);
    for (const p of parts) {
      p.d.embers += amount;
      p.dirty = true;
      this.send(p, { t: 'gain', em: amount });
    }
    for (const dr of e.def.drops || []) {
      const who = dr.all ? parts : killer ? [killer] : [];
      for (const p of who) {
        if (Math.random() >= dr.chance) continue;
        AF.invAdd(p.d.inv, dr.item, dr.n || 1);
        p.dirty = true;
        this.send(p, { t: 'gain', it: dr.item, n: dr.n || 1 });
      }
    }
    if (e.def.boss) {
      this.bossId = 0;
      this.bossCooldown = AF.BOSS_RESPAWN;
      this.event({ k: 'bossdead', g: 1 });
      this.system(`${e.def.label}이(가) 쓰러졌다! (${parts.map((p) => p.name).join(', ')})`);
    }
  }

  awakenBoss(e) {
    const n = this.alivePlayers().filter((p) => this.inArena(p.x + P.w / 2, p.y + P.h / 2)).length;
    e.maxHp = e.hp = Math.round(e.def.hp * (1 + 0.6 * Math.max(0, n - 1)));
    e.st = 'roar'; e.stT = 0; e.phase = 1; e.speedMul = 1; e.spd = 1;
    e.dmgBy.clear();
    this.event({ k: 'bossawake', x: e.x + e.w / 2, y: e.y, g: 1 });
  }

  resetBoss(e) {
    e.st = 'dormant'; e.stT = 0; e.hp = e.maxHp; e.phase = 1; e.speedMul = 1; e.spd = 1;
    e.x = e.home.x; e.y = e.home.y; e.vx = e.vy = 0; e.target = null; e.dmgBy.clear();
  }

  lightNear(tx, ty, r) {
    for (let y = ty - r; y <= ty + r; y++) for (let x = tx - r; x <= tx + r; x++) if (AF.blocks[this.world.get(x, y)].light >= 6) return true;
    return false;
  }

  spawnEnemies() {
    const night = AF.isNight(this.time);
    const alive = this.alivePlayers();
    if (this.enemies.size > 30 + alive.length * 10) return;
    const A = AF.ARENA;
    for (const p of alive) {
      const ptx = Math.floor(p.x / T), pty = Math.floor(p.y / T);
      let near = 0;
      for (const e of this.enemies.values()) if (Math.abs(e.x - p.x) < 45 * T && Math.abs(e.y - p.y) < 30 * T) near++;
      if (near >= 7 || Math.random() < 0.45) continue;
      for (let tries = 0; tries < 8; tries++) {
        const tx = ptx + (Math.random() < 0.5 ? -1 : 1) * (16 + Math.floor(Math.random() * 22));
        const ty0 = pty - 14 + Math.floor(Math.random() * 28);
        let spot = null;
        for (let ty = ty0; ty < ty0 + 14 && ty < AF.WH - 2; ty++) {
          if (ty > 1 && !this.world.isSolid(tx, ty) && !this.world.isSolid(tx, ty - 1) && this.world.isSolid(tx, ty + 1)) { spot = ty; break; }
        }
        if (spot === null) continue;
        if (tx >= A.x - 12 && tx < A.x + A.w + 3 && spot >= A.y - 3 && spot < A.y + A.h + 3) continue;
        const depth = spot - this.world.surfaceY(tx);
        if (depth < 5 && !night) continue;
        if (this.lightNear(tx, spot, 7)) continue;
        if (alive.some((q) => Math.abs(q.x / T - tx) < 14 && Math.abs(q.y / T - spot) < 10)) continue;
        const opts = AF.spawnTable.filter((s) => depth >= s.minDepth && depth <= s.maxDepth && (!s.night || night));
        if (!opts.length) continue;
        let r = Math.random() * opts.reduce((a, s) => a + s.weight, 0), pick = opts[0];
        for (const s of opts) { r -= s.weight; if (r <= 0) { pick = s; break; } }
        const def = AF.enemies[pick.type];
        let sy = spot;
        if (pick.air) { if (this.world.isSolid(tx, spot - 2) || this.world.isSolid(tx, spot - 3)) continue; sy = spot - 2; }
        this.spawnEnemy(pick.type, tx * T + (T - def.w) / 2, (sy + 1) * T - def.h - 0.01);
        break;
      }
    }
  }

  manageBoss() {
    if (this.bossId && this.enemies.has(this.bossId)) return;
    this.bossId = 0;
    if (this.bossCooldown > 0) return;
    const A = AF.ARENA;
    const near = this.alivePlayers().some((p) => Math.abs(p.x / T - (A.x + A.w / 2)) < 90 && Math.abs(p.y / T - A.y) < 60);
    if (!near) return;
    const def = AF.enemies[AF.BOSS];
    const e = this.spawnEnemy(AF.BOSS, (A.x + A.w * 0.7) * T, (A.y + A.h) * T - def.h - 0.01);
    e.f = -1;
    this.bossId = e.id;
  }

  // ═════════════ 틱 ═════════════
  tick(dt) {
    this.now += dt;
    this.time = (this.time + dt / AF.DAY_LEN) % 1;
    if (this.bossCooldown > 0) this.bossCooldown -= dt;

    for (const p of this.players.values()) {
      if (p.dead) { p.deadT += dt; if (p.deadT >= 4) this.respawn(p); continue; }
      const L = p.d.lost;
      if (L && Math.abs(p.x + P.w / 2 - L.x) < 20 && Math.abs(p.y + P.h - 6 - L.y) < 26) {
        p.d.embers += L.n;
        this.send(p, { t: 'gain', em: L.n, lost: 1 });
        p.d.lost = null;
        p.dirty = true;
      }
    }

    for (const e of this.enemies.values()) {
      e.stT += dt; e.cd -= dt; e.poiseT += dt;
      if (e.poiseT > 3) e.poise = e.def.poise;
      AI[e.def.ai](e, this, dt);
      if (!e.fly) e.vy = Math.min(e.vy + P.gravity * dt, P.maxFall);
      AF.moveBody(this.world, e, dt, !e.fly);
      if (e.y > AF.WH * T) this.enemies.delete(e.id);
    }

    for (const pr of this.projs.values()) {
      pr.life -= dt;
      pr.vy += pr.g * dt;
      pr.x += pr.vx * dt; pr.y += pr.vy * dt;
      const cx = Math.floor((pr.x + pr.w / 2) / T), cy = Math.floor((pr.y + pr.h / 2) / T);
      let dead = pr.life <= 0 || this.world.isSolid(cx, cy);
      if (pr.ground && !dead) {
        const fx = Math.floor((pr.x + (pr.vx > 0 ? pr.w : 0)) / T), by = Math.floor((pr.y + pr.h + 4) / T);
        if (!this.world.isSolid(fx, by)) dead = true;
      }
      if (dead) this.projs.delete(pr.id);
    }

    const tm = this.timers;
    if ((tm.spawn += dt) >= 1) { tm.spawn = 0; this.spawnEnemies(); this.manageBoss(); }
    if ((tm.despawn += dt) >= 2) { tm.despawn = 0; this.despawn(); }
    if ((tm.gc += dt) >= 20) { tm.gc = 0; this.gcChunks(); }
    if ((tm.save += dt) >= 30) { tm.save = 0; this.save(); }

    this.sendSnapshots();
  }

  despawn() {
    const alive = this.alivePlayers();
    for (const e of this.enemies.values()) {
      if (e.def.boss) continue;
      const near = alive.some((p) => Math.abs(p.x - e.x) < 75 * T && Math.abs(p.y - e.y) < 50 * T);
      if (!near) this.enemies.delete(e.id);
    }
    for (const p of this.players.values()) {
      const pc = Math.floor(p.x / T / AF.CW);
      for (const cx of p.chunks) if (Math.abs(cx - pc) > 9) p.chunks.delete(cx);
      for (const [k, t] of p.hitKeys) if (this.now - t > 3) p.hitKeys.delete(k);
    }
  }

  gcChunks() {
    const keep = new Set();
    for (const p of this.players.values()) { const c = Math.floor(p.x / T / AF.CW); for (let i = -10; i <= 10; i++) keep.add(c + i); }
    for (const e of this.enemies.values()) { const c = Math.floor(e.x / T / AF.CW); for (let i = -1; i <= 1; i++) keep.add(c + i); }
    for (const cx of this.world.chunks.keys()) if (!keep.has(cx)) this.world.chunks.delete(cx);
  }

  sendSnapshots() {
    const VX = AF.VIEW_X * T, VY = AF.VIEW_Y * T;
    const pl = [...this.players.values()].map((p) => ({
      i: p.id, n: p.name, x: Math.round(p.x), y: Math.round(p.y), f: p.f, a: p.dead ? 'dead' : p.a, at: Math.round(p.at * 1000),
      h: p.h, hp: Math.max(0, Math.ceil(p.d.hp)), mh: AF.playerStats(p.d.lv).maxHp, c: p.d.color, _x: p.x, _y: p.y,
    }));
    const en = [...this.enemies.values()].map((e) => ({
      i: e.id, k: e.type, x: Math.round(e.x), y: Math.round(e.y), f: e.f, s: e.st, a: e.atk, t: Math.round(e.stT * 1000),
      d: e.aid, hp: Math.max(0, Math.ceil(e.hp)), mh: e.maxHp, ph: e.phase, m: e.speedMul, _x: e.x, _y: e.y,
    }));
    const pr = [...this.projs.values()].map((q) => ({ i: q.id, k: q.k, x: Math.round(q.x), y: Math.round(q.y), vx: Math.round(q.vx), vy: Math.round(q.vy), w: q.w, h: q.h }));
    const near = (o, p) => Math.abs((o._x !== undefined ? o._x : o.x) - p.x) < VX && Math.abs((o._y !== undefined ? o._y : o.y) - p.y) < VY;
    const strip = (o) => { const r = { ...o }; delete r._x; delete r._y; return r; };
    const plS = pl.map(strip), enS = en.map(strip);
    const tm = Math.round(this.time * 10000) / 10000;
    for (const p of this.players.values()) {
      if (p.dirty) this.sendSelf(p);
      const msg = {
        t: 's', tm,
        p: plS.filter((o, i) => o.i !== p.id && near(pl[i], p)),
        e: enS.filter((o, i) => near(en[i], p)),
        pr: pr.filter((o) => near(o, p)),
      };
      const ev = this.events.filter((v) => v.g || near(v, p));
      if (ev.length) msg.ev = ev;
      p.conn.send(msg);
    }
    this.events.length = 0;
  }

  save() {
    for (const p of this.players.values()) p.d.pos = { x: p.x, y: p.y };
    const diffs = {};
    for (const [cx, m] of this.world.diffs) if (m.size) diffs[cx] = [...m.entries()];
    this.store.saveWorld({ seed: this.world.seed, time: this.time, bossCooldown: Math.max(0, this.bossCooldown), diffs });
    this.store.savePlayers(this.saved);
  }
}

module.exports = { Game };
