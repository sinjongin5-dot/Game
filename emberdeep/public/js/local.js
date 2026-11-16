// 잿불 심연 — 내 캐릭터 조작 (이동, 스태미나, 공격, 구르기, 패리, 회복, 채굴, 설치)
'use strict';
const Local = (() => {
  const P = AF.P, T = AF.TILE;
  const BUSY = new Set(['roll', 'light', 'heavy', 'parry', 'heal', 'hurt']);
  const approach = (v, to, d) => (v < to ? Math.min(v + d, to) : Math.max(v - d, to));

  const L = {
    b: null, f: 1, anim: 'idle', at: 0, sta: 100, staT: 0, seq: 0, combo: 0,
    hitSet: new Set(), hurtAids: new Set(), hurtProj: new Set(), buffer: null, inv: 0,
    rollDir: 1, climb: false, sendT: 0, sel: 0, sprinting: false, healSent: false,
    mine: { x: 0, y: 0, t: 0, on: false }, hover: null, placeT: 0, flash: 0,

    init(x, y) {
      this.b = { x, y, w: P.w, h: P.h, vx: 0, vy: 0, onGround: false };
      this.anim = 'idle'; this.at = 0; this.sta = this.maxSta();
    },
    maxSta() { return AF.playerStats(G.self.lv).maxSta; },
    held() { const it = G.self.inv[this.sel]; return it ? AF.items[it.id] : null; },
    weapon() { const h = this.held(); return h && h.weapon ? h.weapon : AF.FIST; },
    busy() { return BUSY.has(this.anim); },
    iframes() { return (this.anim === 'roll' && this.at >= P.iStart && this.at <= P.iEnd) || this.inv > 0; },
    parrying() { return this.anim === 'parry' && this.at >= P.parryStart && this.at <= P.parryEnd; },
    cx() { return this.b.x + P.w / 2; },
    cy() { return this.b.y + P.h / 2; },

    animTotal() {
      const w = this.weapon();
      switch (this.anim) {
        case 'roll': return P.rollTime;
        case 'light': case 'heavy': { const k = w[this.anim]; return k.windup + k.active + k.recovery; }
        case 'parry': return P.parryTime;
        case 'heal': return P.healTime;
        case 'hurt': return P.hurtTime;
        default: return Infinity;
      }
    },

    canAct() {
      if (!this.busy()) return true;
      if (this.anim === 'light' || this.anim === 'heavy') {
        const k = this.weapon()[this.anim];
        return this.at >= k.windup + k.active + k.recovery * 0.55;
      }
      if (this.anim === 'roll') return this.at >= P.rollTime * 0.85;
      return false;
    },

    start(a) {
      const dir = (Input.down('KeyD', 'ArrowRight') ? 1 : 0) - (Input.down('KeyA', 'ArrowLeft') ? 1 : 0);
      if (a === 'roll') {
        if (this.sta <= 0) return;
        this.sta -= P.rollCost;
        this.rollDir = dir || this.f;
        this.f = this.rollDir;
        this.climb = false;
        R.dust(this.cx(), this.b.y + P.h, 5);
      } else if (a === 'light' || a === 'heavy') {
        const k = this.weapon()[a];
        if (this.sta <= 0) return;
        this.sta -= k.sta;
        this.f = R.mouseWorld().x >= this.cx() ? 1 : -1;
        this.seq++;
        this.hitSet.clear();
        if (a === 'light') this.combo = this.anim === 'light' ? 1 - this.combo : 0;
      } else if (a === 'parry') {
        if (this.sta <= 0) return;
        this.sta -= P.parryCost;
        this.f = R.mouseWorld().x >= this.cx() ? 1 : -1;
      } else if (a === 'heal') {
        if (G.self.fl <= 0) { UI.toast('잔불 병이 비었다'); return; }
        this.healSent = false;
      }
      this.anim = a;
      this.at = 0;
      this.staT = P.staDelay;
    },

    getHit(dir, heavy) {
      this.anim = 'hurt'; this.at = 0;
      this.b.vx = dir * (heavy ? 230 : 150);
      this.b.vy = heavy ? -240 : -160;
      this.inv = P.hurtInvuln;
      this.climb = false;
      this.flash = 0.35;
      R.shake(heavy ? 7 : 4);
    },

    update(dt) {
      const b = this.b, world = G.world;
      if (!b) return;
      if (G.dead) {
        this.anim = 'dead';
        b.vx *= 0.9;
        b.vy = Math.min(b.vy + P.gravity * dt, P.maxFall);
        AF.moveBody(world, b, dt, false);
        return;
      }
      const block = UI.blocking();
      const I = Input;
      this.at += dt;
      if (this.inv > 0) this.inv -= dt;
      if (this.flash > 0) this.flash -= dt;
      const maxSta = this.maxSta();
      const held = this.held();
      const weaponMode = !!(held && held.weapon);
      const w = this.weapon();

      // 핫바
      if (!block) {
        for (let i = 0; i < 9; i++) if (I.pressed('Digit' + (i + 1))) this.sel = i;
        if (I.wheel) this.sel = (this.sel + I.wheel + 9) % 9;
      }

      const dir = block ? 0 : (I.down('KeyD', 'ArrowRight') ? 1 : 0) - (I.down('KeyA', 'ArrowLeft') ? 1 : 0);
      const up = !block && I.down('KeyW', 'ArrowUp');
      const down = !block && I.down('KeyS', 'ArrowDown');
      const jumpP = !block && I.pressed('Space');
      const jumpH = !block && I.down('Space');

      // 입력 버퍼 (소울라이크 특유의 선입력)
      if (!block) {
        if (I.pressed('ShiftLeft', 'ShiftRight')) this.buffer = { a: 'roll', t: 0.3 };
        if (weaponMode && I.mousePressed(0)) this.buffer = { a: 'light', t: 0.3 };
        if (weaponMode && I.mousePressed(2)) this.buffer = { a: 'heavy', t: 0.3 };
        if (I.pressed('KeyQ')) this.buffer = { a: 'parry', t: 0.2 };
        if (I.pressed('KeyR')) this.buffer = { a: 'heal', t: 0.3 };
        if (I.pressed('KeyF')) this.interact();
      }
      if (this.buffer && (this.buffer.t -= dt) <= 0) this.buffer = null;

      if (this.busy() && this.at >= this.animTotal()) this.anim = 'idle';
      if (this.buffer && this.canAct()) { const a = this.buffer.a; this.buffer = null; this.start(a); }

      // 회복은 동작 중간에 적용
      if (this.anim === 'heal' && !this.healSent && this.at >= 0.45) {
        this.healSent = true;
        Net.send({ t: 'heal' });
      }

      // 이동
      const a = this.anim;
      this.sprinting = false;
      if (a === 'roll') {
        b.vx = this.rollDir * P.rollSpeed * (this.at < P.rollTime * 0.75 ? 1 : 0.45);
      } else if (a === 'light' || a === 'heavy') {
        const k = w[a];
        if (this.at < k.windup) b.vx = approach(b.vx, 0, 1400 * dt);
        else if (this.at < k.windup + k.active) b.vx = this.f * k.lunge * (1 - (this.at - k.windup) / k.active);
        else b.vx = approach(b.vx, 0, 1400 * dt);
      } else if (a === 'hurt' || a === 'parry') {
        b.vx = approach(b.vx, 0, (b.onGround ? 900 : 300) * dt);
      } else {
        let speed = P.walk;
        if (I.down('ShiftLeft', 'ShiftRight') && dir && this.sta > 0 && a !== 'heal' && !block) {
          this.sprinting = true;
          speed = P.sprint;
          this.sta -= P.sprintCost * dt;
          this.staT = P.staDelay;
        }
        if (a === 'heal') speed *= 0.35;
        b.vx = approach(b.vx, dir * speed, (b.onGround ? 1800 : 1000) * dt);
        if (dir && a !== 'heal') this.f = dir;
        if (jumpP && (b.onGround || this.climb) && a !== 'heal') { b.vy = -P.jump; this.climb = false; }
        if (!jumpH && b.vy < -220) b.vy = -220;
        if (a !== 'heal') this.anim = this.climb ? 'climb' : !b.onGround ? (b.vy < 0 ? 'jump' : 'fall') : dir ? (this.sprinting ? 'run' : 'walk') : 'idle';
      }

      // 사다리
      const onLadder = AF.boxTouches(world, b.x, b.y, b.w, b.h, 'climb');
      if (onLadder && (up || down) && !this.busy()) this.climb = true;
      if (!onLadder) this.climb = false;
      if (this.climb && !this.busy()) b.vy = ((down ? 1 : 0) - (up ? 1 : 0)) * P.climb;
      else b.vy = Math.min(b.vy + P.gravity * dt, P.maxFall);

      // 블록에 끼었으면 위로 밀어낸다 (누군가 블록을 설치했거나 순간이동 직후)
      if (AF.boxHitsSolid(world, b.x, b.y, b.w, b.h)) {
        for (let k = 1; k <= 4; k++) if (!AF.boxHitsSolid(world, b.x, b.y - k * T, b.w, b.h)) { b.y -= k * T; break; }
      }
      AF.moveBody(world, b, dt, true);
      if (b.landV > 820) Net.send({ t: 'fall', v: b.landV });
      if (b.landV > 400) R.dust(this.cx(), b.y + P.h, 4);

      // 스태미나 회복
      if (this.busy() && this.anim !== 'heal') this.staT = Math.max(this.staT, P.staDelay * 0.6);
      if (!this.sprinting) {
        if (this.staT > 0) this.staT -= dt;
        else this.sta = Math.min(maxSta, this.sta + P.staRegen * dt);
      }
      this.sta = Math.max(-20, this.sta);

      // 내 공격 판정
      if (this.anim === 'light' || this.anim === 'heavy') {
        const k = w[this.anim];
        if (this.at >= k.windup && this.at <= k.windup + k.active) this.doHits(w, this.anim);
      }
      this.checkIncoming();
      this.handleBlocks(dt, block, weaponMode, held);

      // 상태 전송 (20Hz)
      this.sendT -= dt;
      if (this.sendT <= 0) {
        this.sendT = 0.05;
        Net.send({ t: 'st', x: +b.x.toFixed(1), y: +b.y.toFixed(1), vx: Math.round(b.vx), vy: Math.round(b.vy), f: this.f, a: this.mine.on ? 'mine' : this.anim, at: +this.at.toFixed(3), s: this.sel });
      }
    },

    doHits(w, kind) {
      const box = AF.playerAttackBox(this.b.x, this.b.y, this.f, w, kind);
      for (const e of G.enemyList) {
        if (this.hitSet.has('e' + e.i) || e.s === 'dormant') continue;
        const def = AF.enemies[e.k];
        if (!AF.overlap(box, { x: e.rx, y: e.ry, w: def.w, h: def.h })) continue;
        this.hitSet.add('e' + e.i);
        Net.send({ t: 'hit', e: e.i, k: kind, q: this.seq });
        G.hitstop = kind === 'heavy' ? 0.09 : 0.05;
        R.sparks(e.rx + def.w / 2, e.ry + def.h / 2, e.s === 'stun' ? '#ff4040' : '#ffd38a', kind === 'heavy' ? 14 : 8);
        R.shake(kind === 'heavy' ? 4 : 2);
      }
      if (!G.pvp) return;
      for (const p of G.playerList) {
        if (this.hitSet.has('p' + p.i) || p.a === 'dead') continue;
        if (!AF.overlap(box, { x: p.rx, y: p.ry, w: P.w, h: P.h })) continue;
        this.hitSet.add('p' + p.i);
        Net.send({ t: 'hitp', p: p.i, k: kind, q: this.seq });
        R.sparks(p.rx + P.w / 2, p.ry + P.h / 2, '#ffd38a', 8);
      }
    },

    // 적의 공격이 내 화면에서 나에게 닿았는지 (맞는 쪽 판정)
    checkIncoming() {
      const me = { x: this.b.x, y: this.b.y, w: P.w, h: P.h };
      for (const e of G.enemyList) {
        if (e.s !== 'active' || this.hurtAids.has(e.d)) continue;
        const def = AF.enemies[e.k], atk = def.attacks[e.a];
        if (!atk || !atk.box) continue;
        const hb = AF.attackBox(e.rx + def.w / 2, e.ry, e.f, atk.box);
        if (!AF.overlap(hb, me)) continue;
        if (this.parrying() && atk.parry !== false) {
          this.hurtAids.add(e.d);
          Net.send({ t: 'parry', e: e.i, d: e.d });
          R.parryFlash(this.cx() + this.f * 8, this.b.y + 10);
          G.hitstop = 0.12;
          continue;
        }
        if (this.iframes()) continue;
        this.hurtAids.add(e.d);
        Net.send({ t: 'hurt', e: e.i, d: e.d });
        this.getHit(Math.sign(this.cx() - (e.rx + def.w / 2)) || 1, atk.dmg >= 35);
      }
      for (const pr of G.projList) {
        if (this.hurtProj.has(pr.i)) continue;
        if (!AF.overlap({ x: pr.rx, y: pr.ry, w: pr.w, h: pr.h }, me) || this.iframes()) continue;
        this.hurtProj.add(pr.i);
        Net.send({ t: 'hurt', pr: pr.i });
        this.getHit(Math.sign(pr.vx) || 1, pr.k === 'wave');
      }
      if (this.hurtAids.size > 80) this.hurtAids = new Set([...this.hurtAids].slice(-40));
      if (this.hurtProj.size > 80) this.hurtProj = new Set([...this.hurtProj].slice(-40));
    },

    interact() {
      const tx = Math.floor(this.cx() / T), ty = Math.floor(this.cy() / T);
      if (AF.nearInteract(G.world, tx, ty, 'shrine', 2)) UI.openShrine();
    },

    handleBlocks(dt, block, weaponMode, held) {
      const world = G.world, I = Input;
      this.mine.on = false;
      this.hover = null;
      if (block || this.busy()) { this.mine.t = 0; return; }
      const m = R.mouseWorld();
      const tx = Math.floor(m.x / T), ty = Math.floor(m.y / T);
      const dist = Math.hypot(tx * T + T / 2 - this.cx(), ty * T + T / 2 - this.cy());
      if (dist > P.reach * T) { this.mine.t = 0; return; }
      const bl = world.block(tx, ty);
      this.hover = { x: tx, y: ty };

      // 채굴 (무기가 아닐 때 좌클릭 유지)
      if (!weaponMode && I.mouseDown(0)) {
        if (bl.id && bl.hardness >= 0) {
          if (this.mine.x !== tx || this.mine.y !== ty) { this.mine.x = tx; this.mine.y = ty; this.mine.t = 0; }
          this.mine.on = true;
          this.f = m.x >= this.cx() ? 1 : -1;
          this.mine.t += dt;
          if (this.mine.t >= AF.mineTime(bl, held)) {
            Net.send({ t: 'mine', x: tx, y: ty });
            world.set(tx, ty, 0);
            R.debris(tx * T + 8, ty * T + 8, bl);
            this.mine.t = 0;
          }
          return;
        } else if (I.mousePressed(0) && !bl.id) {
          this.buffer = { a: 'light', t: 0.2 }; // 허공을 치면 맨손/도구로 공격
        }
      } else this.mine.t = 0;

      // 설치 / 사용 (우클릭)
      this.placeT -= dt;
      if (held && held.place && (I.mouseDown(2) || I.mousePressed(2)) && this.placeT <= 0) {
        const bd = AF.blocks[AF.B[held.place]];
        const hasN = world.get(tx - 1, ty) || world.get(tx + 1, ty) || world.get(tx, ty - 1) || world.get(tx, ty + 1);
        const hitsMe = bd.solid && AF.overlap({ x: tx * T, y: ty * T, w: T, h: T }, { x: this.b.x, y: this.b.y, w: P.w, h: P.h });
        if (!bl.id && hasN && !hitsMe) {
          Net.send({ t: 'place', x: tx, y: ty, s: this.sel });
          world.set(tx, ty, bd.id);
          this.placeT = 0.16;
        }
      } else if (held && held.use && I.mousePressed(2)) {
        Net.send({ t: 'use', s: this.sel });
      }
    },
  };
  return L;
})();
