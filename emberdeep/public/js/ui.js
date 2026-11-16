// 잿불 심연 — DOM UI v2 (타이틀, 가방/제작, 제단, 채팅, 알림, 툴팁)
'use strict';
const UI = (() => {
  const $ = (id) => document.getElementById(id);
  let invOpen = false, shrineOpen = false, chatOpen = false, helpOpen = false, picked = -1, tab = 'all';
  let toastT = null, bannerT = null, titleOn = true, lastLv = null;
  let drag = null;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function init() {
    $('name').value = localStorage.getItem('ed_name') || '';
    $('name').focus();
    $('loginForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const n = $('name').value.trim();
      if (!n) return;
      localStorage.setItem('ed_name', n);
      $('loginErr').textContent = '';
      $('joinBtn').disabled = true;
      $('joinBtn').firstChild.textContent = '불씨를 잇는 중…';
      Main.start(n, localStorage.getItem('ed_token_' + n) || '');
    });
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', (e) => { if (e.code === 'Tab') $('plist').classList.add('hidden'); });
    $('chatin').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const v = $('chatin').value.trim();
        if (v) Net.send({ t: 'chat', m: v });
        closeChat(); e.preventDefault(); e.stopPropagation();
      } else if (e.key === 'Escape') { closeChat(); e.stopPropagation(); }
    });
    $('restBtn').addEventListener('click', () => { Net.send({ t: 'rest' }); closeAll(); });
    for (const s of ['vig', 'end', 'str']) $('lv_' + s).addEventListener('click', () => Net.send({ t: 'lvl', s }));
    $('trash').addEventListener('click', () => { if (picked >= 0) { Net.send({ t: 'trash', s: picked }); picked = -1; renderInv(); } });
    document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeAll));
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    fetch('/status').then((r) => r.json()).then((s) => {
      $('serverInfo').innerHTML = s.players.length ? `지금 <b>${s.players.length}명</b>이 심연을 헤매고 있다` : '심연은 고요하다 — 첫 번째 불씨가 되어라';
    }).catch(() => {});
    titleLoop();
  }

  // ── 타이틀 배경 애니메이션 ──
  function titleLoop() {
    const cv = $('bg'), c = cv.getContext('2d');
    const embers = [];
    let t0 = performance.now();
    const frame = (now) => {
      if (!titleOn) return;
      const dpr = window.devicePixelRatio || 1;
      if (cv.width !== innerWidth * dpr) { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; }
      const W = cv.width, H = cv.height, t = (now - t0) / 1000;
      const g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#07060c'); g.addColorStop(0.55, '#1a1220'); g.addColorStop(0.8, '#3a1a14'); g.addColorStop(1, '#120a0a');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.globalCompositeOperation = 'lighter';
      c.drawImage(FX.glow('rgb(255,90,30)'), W * 0.5 - W * 0.6, H * 0.95 - H * 0.5, W * 1.2, H);
      c.globalCompositeOperation = 'source-over';
      const layers = [['#1c1420', 0.62, 0.16, 3], ['#130e16', 0.7, 0.13, 7], ['#0a0709', 0.8, 0.1, 12]];
      layers.forEach(([col, base, amp, sp], i) => {
        c.fillStyle = col;
        c.beginPath(); c.moveTo(0, H);
        for (let x = 0; x <= W + 8; x += 8) {
          const wx = (x / dpr + t * sp) / 140;
          c.lineTo(x, H * (base - AF.fbm1(wx, 50 + i * 17, 4) * amp * 2 + amp));
        }
        c.lineTo(W, H); c.fill();
        const fg = c.createLinearGradient(0, H * base - 40 * dpr, 0, H);
        fg.addColorStop(0, 'rgba(60,30,30,0)'); fg.addColorStop(1, 'rgba(60,24,18,0.35)');
        c.fillStyle = fg; c.fillRect(0, H * base - 40 * dpr, W, H);
      });
      if (embers.length < 90) embers.push({ x: Math.random() * W, y: H + 10, vx: (Math.random() - 0.3) * 20, vy: -20 - Math.random() * 50, s: (1 + Math.random() * 2.5) * dpr, ph: Math.random() * 9, life: 1 });
      c.globalCompositeOperation = 'lighter';
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i];
        e.x += (e.vx + Math.sin(t + e.ph) * 14) * dpr / 60; e.y += e.vy * dpr / 60;
        if (e.y < -10) { embers.splice(i, 1); continue; }
        const a = Math.min(1, (H - e.y) / (H * 0.2)) * Math.min(1, e.y / (H * 0.3));
        c.globalAlpha = a * (0.6 + Math.sin(t * 5 + e.ph) * 0.4);
        c.drawImage(FX.glow(e.s > 2.5 * dpr ? 'rgb(255,200,120)' : 'rgb(255,120,40)'), e.x - e.s * 4, e.y - e.s * 4, e.s * 8, e.s * 8);
      }
      c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
      const v = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.7)');
      c.fillStyle = v; c.fillRect(0, 0, W, H);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  function onKey(e) {
    if (!G.joined) return;
    if (document.activeElement === $('chatin')) return;
    if (e.key === 'Enter') { openChat(); e.preventDefault(); return; }
    if (e.code === 'Escape') { closeAll(); return; }
    if (e.code === 'KeyE' || e.code === 'KeyI') { if (shrineOpen) return; invOpen ? closeAll() : openInv(); return; }
    if (e.code === 'KeyH') { const v = !helpOpen; closeAll(); helpOpen = v; $('help').classList.toggle('hidden', !helpOpen); return; }
    if (e.code === 'Tab') { e.preventDefault(); renderPlayers(); $('plist').classList.remove('hidden'); }
  }

  function typing() { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'); }
  function blocking() { return invOpen || shrineOpen || chatOpen || helpOpen; }
  function openChat() { chatOpen = true; $('chatbar').classList.remove('hidden'); $('chatin').value = ''; $('chatin').focus(); Input.keys.clear(); }
  function closeChat() { chatOpen = false; $('chatbar').classList.add('hidden'); $('chatin').blur(); }
  function closeAll() {
    invOpen = shrineOpen = helpOpen = false; picked = -1;
    $('inv').classList.add('hidden'); $('shrine').classList.add('hidden'); $('help').classList.add('hidden');
    hideTip();
    if (chatOpen) closeChat();
  }
  function openInv() { closeAll(); invOpen = true; $('inv').classList.remove('hidden'); renderInv(); }
  function openShrine() { if (G.dead) return; closeAll(); shrineOpen = true; $('shrine').classList.remove('hidden'); lastLv = { ...G.self.lv }; renderShrine(); }

  // ── 툴팁 ──
  function category(def) { return def.weapon ? '무기' : def.tool ? '도구' : def.place ? '블록' : def.use ? '소모품' : '재료'; }
  function statRow(name, v, max, label) { return `<div class="stat"><span>${name}</span><i style="--v:${Math.round(Math.min(1, v / max) * 100)}%"></i><b>${label ?? v}</b></div>`; }
  function tipHTML(id, n) {
    const def = AF.items[id];
    let h = `<div class="tn${def.weapon ? ' w' : ''}">${esc(def.label)}${n > 1 ? ` <small>×${n}</small>` : ''}</div><div class="tt">${category(def)}</div>`;
    if (def.weapon) {
      const w = def.weapon, spd = 1 / (w.light.windup + w.light.active + w.light.recovery);
      h += statRow('약공격', w.light.dmg, 64) + statRow('강공격', w.heavy.dmg, 64) + statRow('속도', spd, 3.4, spd.toFixed(1)) + statRow('사거리', w.reach, 40) + statRow('강인 파괴', w.heavy.poise, 75) + statRow('치명 배율', w.crit, 4.5, '×' + w.crit);
    }
    if (def.tool) h += statRow('채굴 등급', def.tool.tier, 3) + statRow('채굴 속도', def.tool.speed, 5, '×' + def.tool.speed);
    if (def.place) { const b = AF.blocks[AF.B[def.place]]; h += statRow('단단함', Math.max(0, b.hardness), 3.5, b.hardness < 0 ? '∞' : b.hardness); if (b.light) h += statRow('밝기', b.light, 15); }
    if (def.desc) h += `<div class="td">${esc(def.desc)}</div>`;
    if (def.use) h += `<div class="td">손에 들고 우클릭으로 사용</div>`;
    return h;
  }
  function showTip(html, x, y) {
    const el = $('tip');
    el.innerHTML = html;
    el.className = 'ornate';
    placeTip(x, y);
  }
  function placeTip(x, y) {
    const el = $('tip');
    if (el.classList.contains('hidden')) return;
    const r = el.getBoundingClientRect();
    el.style.left = Math.min(innerWidth - r.width - 8, x + 16) + 'px';
    el.style.top = Math.min(innerHeight - r.height - 8, y + 12) + 'px';
  }
  function hideTip() { $('tip').className = 'hidden'; }

  // ── 가방 ──
  function slotHTML(it, i) {
    const cls = ['slot'];
    if (i === picked) cls.push('picked');
    if (i < 9 && i === Local.sel) cls.push('hot');
    if (it && AF.items[it.id].weapon) cls.push('weapon');
    if (!it) return `<div class="${cls.join(' ')}" data-i="${i}"></div>`;
    return `<div class="${cls.join(' ')}" data-i="${i}" data-item="${esc(it.id)}" data-n="${it.n}"><img src="${TX.iconURL(it.id)}" alt="">${it.n > 1 ? `<b>${it.n}</b>` : ''}</div>`;
  }

  function renderInv() {
    if (!invOpen) return;
    const inv = G.self.inv;
    $('hotgrid').innerHTML = inv.slice(0, 9).map((it, i) => slotHTML(it, i)).join('');
    $('baggrid').innerHTML = inv.slice(9).map((it, i) => slotHTML(it, i + 9)).join('');
    document.querySelectorAll('#inv .slot').forEach((el) => {
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const i = +el.dataset.i;
        drag = { from: i, x: e.clientX, y: e.clientY, active: false, shift: e.shiftKey, el };
      });
      el.addEventListener('pointerenter', (e) => { if (el.dataset.item && !(drag && drag.active)) showTip(tipHTML(el.dataset.item, +el.dataset.n), e.clientX, e.clientY); });
      el.addEventListener('pointerleave', hideTip);
    });
    // 제작
    const tx = Math.floor(Local.cx() / AF.TILE), ty = Math.floor(Local.cy() / AF.TILE);
    const near = { workbench: AF.nearStation(G.world, tx, ty, 'workbench', 4), furnace: AF.nearStation(G.world, tx, ty, 'furnace', 4) };
    const tabs = [['all', '전체'], ['gear', '무기·도구'], ['build', '건축'], ['mat', '재료']];
    $('ctabs').innerHTML = tabs.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('');
    $('ctabs').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; renderInv(); }));
    const inTab = (def) => tab === 'all' || (tab === 'gear' && (def.weapon || def.tool)) || (tab === 'build' && def.place) || (tab === 'mat' && !def.weapon && !def.tool && !def.place);
    const list = AF.recipes.map((r, i) => ({ r, i, ok: AF.canCraft(inv, r) && (!r.at || near[r.at]) })).filter(({ r }) => inTab(AF.items[r.out]));
    list.sort((a, b) => b.ok - a.ok);
    $('craft').innerHTML = list.map(({ r, i, ok }) => {
      const out = AF.items[r.out];
      const ing = Object.keys(r.in).map((k) => {
        const have = AF.invCount(inv, k), need = r.in[k];
        return `<span class="${have >= need ? 'ok' : 'no'}"><img src="${TX.iconURL(k)}" alt="">${esc(AF.items[k].label)} ${have}/${need}</span>`;
      }).join('');
      const at = r.at ? `<span class="at ${near[r.at] ? 'ok' : 'no'}">${esc(AF.blocks[AF.B[r.at]].label)}</span>` : '';
      return `<div class="recipe${ok ? '' : ' dim'}"><div class="rimg" data-item="${esc(r.out)}" data-n="${r.n}"><img src="${TX.iconURL(r.out)}" alt=""></div><div class="rinfo"><div class="rname">${esc(out.label)}${r.n > 1 ? ` <em>×${r.n}</em>` : ''}${at}</div><div class="ring">${ing}</div></div><button data-r="${i}" ${ok ? '' : 'disabled'}>제작</button></div>`;
    }).join('') || '<div style="color:var(--dim);padding:10px">이 분류의 제작법이 없다</div>';
    document.querySelectorAll('#craft button').forEach((b) => b.addEventListener('click', () => Net.send({ t: 'craft', r: +b.dataset.r })));
    document.querySelectorAll('#craft .rimg').forEach((el) => {
      el.addEventListener('pointerenter', (e) => showTip(tipHTML(el.dataset.item, +el.dataset.n), e.clientX, e.clientY));
      el.addEventListener('pointerleave', hideTip);
    });
  }

  function onPointerMove(e) {
    placeTip(e.clientX, e.clientY);
    if (!drag) return;
    if (!drag.active && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5 && G.self.inv[drag.from]) {
      drag.active = true;
      hideTip();
      const g = $('ghost');
      g.querySelector('img').src = TX.iconURL(G.self.inv[drag.from].id);
      g.classList.remove('hidden');
      drag.el.classList.add('dragging');
    }
    if (drag.active) {
      const g = $('ghost');
      g.style.left = e.clientX + 'px'; g.style.top = e.clientY + 'px';
      document.querySelectorAll('#inv .over').forEach((el) => el.classList.remove('over'));
      const t = document.elementFromPoint(e.clientX, e.clientY);
      const target = t && (t.closest('.slot') || t.closest('#trash'));
      if (target) target.classList.add('over');
    }
  }
  function onPointerUp(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    $('ghost').classList.add('hidden');
    document.querySelectorAll('#inv .over, #inv .dragging').forEach((el) => el.classList.remove('over', 'dragging'));
    const inv = G.self.inv, i = d.from;
    if (d.active) {
      const t = document.elementFromPoint(e.clientX, e.clientY);
      const slot = t && t.closest('.slot'), trash = t && t.closest('#trash');
      if (slot && +slot.dataset.i !== i) Net.send({ t: 'swap', a: i, b: +slot.dataset.i });
      else if (trash) Net.send({ t: 'trash', s: i });
      picked = -1;
      return;
    }
    // 클릭
    if (d.shift && inv[i]) {
      const range = i < 9 ? [9, 36] : [0, 9];
      for (let j = range[0]; j < range[1]; j++) if (!inv[j]) { Net.send({ t: 'swap', a: i, b: j }); break; }
      return;
    }
    if (picked < 0) { if (inv[i]) picked = i; }
    else { if (picked !== i) Net.send({ t: 'swap', a: picked, b: i }); picked = -1; }
    renderInv();
  }

  // ── 제단 ──
  function renderShrine() {
    if (!shrineOpen) return;
    const s = G.self, st = AF.playerStats(s.lv), level = AF.levelOf(s.lv), cost = AF.levelCost(level);
    $('shrineInfo').innerHTML = `<span>레벨 <b>${level}</b></span><span>보유 잔불 <b>${s.em.toLocaleString()}</b></span><span>필요 <b class="${s.em >= cost ? 'ok' : 'no'}">${cost.toLocaleString()}</b></span>`;
    const next = (k) => { const lv = { ...s.lv }; lv[k]++; return AF.playerStats(lv); };
    const rows = {
      vig: ['생명력', `최대 체력 ${st.maxHp} <span class="arrow">→ ${next('vig').maxHp}</span>`],
      end: ['지구력', `최대 스태미나 ${st.maxSta} <span class="arrow">→ ${next('end').maxSta}</span>`],
      str: ['힘', `공격력 ×${st.dmgMul.toFixed(2)} <span class="arrow">→ ×${next('str').dmgMul.toFixed(2)}</span>`],
    };
    for (const k in rows) {
      $('lvn_' + k).textContent = `${rows[k][0]}  ${s.lv[k]}`;
      $('lvd_' + k).innerHTML = rows[k][1];
      $('lv_' + k).disabled = s.em < cost;
      if (lastLv && s.lv[k] > lastLv[k]) {
        const row = document.querySelector(`.lvrow[data-s="${k}"]`);
        row.classList.remove('up'); void row.offsetWidth; row.classList.add('up');
      }
    }
    lastLv = { ...s.lv };
  }

  function renderPlayers() {
    const all = [{ n: G.name + ' (나)', c: G.color }, ...G.playerList.map((p) => ({ n: p.n, c: p.c }))];
    $('plist').innerHTML = `<h3>심연의 동료</h3>` + all.map((p) => `<div><i style="background:${esc(p.c)};color:${esc(p.c)}"></i>${esc(p.n)}</div>`).join('');
  }

  function refresh() { renderInv(); renderShrine(); }

  function chat(m) {
    const el = document.createElement('div');
    el.className = 'msg' + (m.sys ? ' sys' : '');
    el.innerHTML = m.sys ? esc(m.m) : `<b style="color:${esc(m.c || '#fc8')}">${esc(m.n)}</b>  ${esc(m.m)}`;
    $('chatlog').appendChild(el);
    while ($('chatlog').children.length > 40) $('chatlog').firstChild.remove();
    setTimeout(() => el.classList.add('old'), 9000);
  }

  function toast(m) {
    const el = $('toast');
    el.textContent = m;
    el.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function banner(text, kind, hold) {
    const el = $('banner');
    el.className = '';
    void el.offsetWidth;
    el.querySelector('.btext').textContent = text;
    el.className = 'show ' + kind;
    clearTimeout(bannerT);
    if (!hold) bannerT = setTimeout(() => (el.className = kind), 3800);
  }
  function clearBanner() { $('banner').className = ''; }
  function fade() { const f = $('fade'); f.classList.add('on'); requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('on'))); }

  function joined() {
    titleOn = false;
    $('login').classList.add('hidden');
    $('hud').classList.remove('hidden');
    fade();
    if (!localStorage.getItem('ed_seenHelp')) { helpOpen = true; $('help').classList.remove('hidden'); localStorage.setItem('ed_seenHelp', '1'); }
  }
  function loginError(m) { $('loginErr').textContent = m; $('joinBtn').disabled = false; $('joinBtn').firstChild.textContent = '심연으로'; }
  function disconnected() {
    if (!G.joined) return loginError('서버에 연결할 수 없습니다.');
    $('disc').classList.remove('hidden');
  }

  return { init, typing, blocking, openInv, openShrine, closeAll, refresh, chat, toast, banner, clearBanner, fade, joined, loginError, disconnected };
})();
