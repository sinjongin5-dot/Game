// 잿불 심연 — DOM UI (접속 화면, 가방/제작, 제단, 채팅, 알림)
'use strict';
const UI = (() => {
  const $ = (id) => document.getElementById(id);
  let invOpen = false, shrineOpen = false, chatOpen = false, helpOpen = false, picked = -1;
  let toastT = null, bannerT = null;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function init() {
    const name = localStorage.getItem('ed_name') || '';
    $('name').value = name;
    $('name').focus();
    $('loginForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const n = $('name').value.trim();
      if (!n) return;
      localStorage.setItem('ed_name', n);
      $('loginErr').textContent = '';
      $('joinBtn').disabled = true;
      $('joinBtn').textContent = '연결 중…';
      Main.start(n, localStorage.getItem('ed_token_' + n) || '');
    });
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', (e) => { if (e.code === 'Tab') $('plist').classList.add('hidden'); });
    $('chatin').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const v = $('chatin').value.trim();
        if (v) Net.send({ t: 'chat', m: v });
        closeChat();
        e.preventDefault();
        e.stopPropagation();
      } else if (e.key === 'Escape') { closeChat(); e.stopPropagation(); }
    });
    $('restBtn').addEventListener('click', () => { Net.send({ t: 'rest' }); closeAll(); });
    for (const s of ['vig', 'end', 'str']) $('lv_' + s).addEventListener('click', () => Net.send({ t: 'lvl', s }));
    $('trash').addEventListener('click', () => { if (picked >= 0) { Net.send({ t: 'trash', s: picked }); picked = -1; renderInv(); } });
    document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeAll));
  }

  function onKey(e) {
    if (!G.joined) return;
    if (document.activeElement === $('chatin')) return;
    if (e.key === 'Enter') { openChat(); e.preventDefault(); return; }
    if (e.code === 'Escape') { closeAll(); return; }
    if (e.code === 'KeyE' || e.code === 'KeyI') { if (shrineOpen) return; invOpen ? closeAll() : openInv(); return; }
    if (e.code === 'KeyH') { helpOpen = !helpOpen; $('help').classList.toggle('hidden', !helpOpen); return; }
    if (e.code === 'Tab') { e.preventDefault(); renderPlayers(); $('plist').classList.remove('hidden'); }
  }

  function typing() { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'); }
  function blocking() { return invOpen || shrineOpen || chatOpen; }

  function openChat() { chatOpen = true; $('chatbar').classList.remove('hidden'); $('chatin').value = ''; $('chatin').focus(); Input.keys.clear(); }
  function closeChat() { chatOpen = false; $('chatbar').classList.add('hidden'); $('chatin').blur(); }

  function closeAll() {
    invOpen = shrineOpen = false; picked = -1;
    $('inv').classList.add('hidden');
    $('shrine').classList.add('hidden');
    helpOpen = false; $('help').classList.add('hidden');
    if (chatOpen) closeChat();
  }

  function openInv() { closeAll(); invOpen = true; $('inv').classList.remove('hidden'); renderInv(); }
  function openShrine() {
    if (G.dead) return;
    closeAll();
    shrineOpen = true;
    $('shrine').classList.remove('hidden');
    renderShrine();
  }

  function slotHTML(it, i) {
    const sel = i === picked ? ' picked' : '', hot = i < 9 && i === Local.sel ? ' hot' : '';
    if (!it) return `<div class="slot${sel}${hot}" data-i="${i}"></div>`;
    const def = AF.items[it.id];
    const tip = esc(def.label + (def.desc ? '\n' + def.desc : '') + (def.weapon ? `\n약공격 ${def.weapon.light.dmg} · 강공격 ${def.weapon.heavy.dmg}` : '') + (def.tool ? `\n채굴 등급 ${def.tool.tier}` : '') + (def.use ? '\n(손에 들고 우클릭으로 사용)' : ''));
    return `<div class="slot${sel}${hot}" data-i="${i}" title="${tip}"><img src="${TX.iconURL(it.id)}" alt="">${it.n > 1 ? `<b>${it.n}</b>` : ''}</div>`;
  }

  function renderInv() {
    if (!invOpen) return;
    const inv = G.self.inv;
    $('hotgrid').innerHTML = inv.slice(0, 9).map((it, i) => slotHTML(it, i)).join('');
    $('baggrid').innerHTML = inv.slice(9).map((it, i) => slotHTML(it, i + 9)).join('');
    document.querySelectorAll('#inv .slot').forEach((el) => {
      el.addEventListener('click', (e) => {
        const i = +el.dataset.i;
        if (e.shiftKey && inv[i]) {
          const range = i < 9 ? [9, 36] : [0, 9];
          for (let j = range[0]; j < range[1]; j++) if (!inv[j]) { Net.send({ t: 'swap', a: i, b: j }); break; }
          return;
        }
        if (picked < 0) { if (inv[i]) picked = i; }
        else { if (picked !== i) Net.send({ t: 'swap', a: picked, b: i }); picked = -1; }
        renderInv();
      });
    });
    // 제작
    const tx = Math.floor(Local.cx() / AF.TILE), ty = Math.floor(Local.cy() / AF.TILE);
    const near = { workbench: AF.nearStation(G.world, tx, ty, 'workbench', 4), furnace: AF.nearStation(G.world, tx, ty, 'furnace', 4) };
    const list = AF.recipes.map((r, i) => ({ r, i, ok: AF.canCraft(inv, r) && (!r.at || near[r.at]) }));
    list.sort((a, b) => b.ok - a.ok);
    $('craft').innerHTML = list.map(({ r, i, ok }) => {
      const out = AF.items[r.out];
      const ing = Object.keys(r.in).map((k) => {
        const have = AF.invCount(inv, k), need = r.in[k];
        return `<span class="${have >= need ? 'ok' : 'no'}"><img src="${TX.iconURL(k)}" alt="">${esc(AF.items[k].label)} ${have}/${need}</span>`;
      }).join('');
      const at = r.at ? `<span class="at ${near[r.at] ? 'ok' : 'no'}">${esc(AF.blocks[AF.B[r.at]].label)} 필요</span>` : '';
      return `<div class="recipe${ok ? '' : ' dim'}"><img class="out" src="${TX.iconURL(r.out)}" alt=""><div class="rinfo"><div class="rname">${esc(out.label)}${r.n > 1 ? ' ×' + r.n : ''} ${at}</div><div class="ring">${ing}</div></div><button data-r="${i}" ${ok ? '' : 'disabled'}>제작</button></div>`;
    }).join('');
    document.querySelectorAll('#craft button').forEach((b) => b.addEventListener('click', () => Net.send({ t: 'craft', r: +b.dataset.r })));
  }

  function renderShrine() {
    if (!shrineOpen) return;
    const s = G.self, st = AF.playerStats(s.lv), level = AF.levelOf(s.lv), cost = AF.levelCost(level);
    $('shrineInfo').innerHTML = `레벨 <b>${level}</b> · 보유 잔불 <b>${s.em.toLocaleString()}</b> · 다음 레벨 비용 <b class="${s.em >= cost ? 'ok' : 'no'}">${cost.toLocaleString()}</b>`;
    const rows = { vig: ['생명력', `최대 체력 ${st.maxHp}`], end: ['지구력', `최대 스태미나 ${st.maxSta}`], str: ['힘', `공격력 ×${st.dmgMul.toFixed(2)}`] };
    for (const k in rows) {
      $('lvn_' + k).textContent = `${rows[k][0]} ${s.lv[k]}`;
      $('lvd_' + k).textContent = rows[k][1];
      $('lv_' + k).disabled = s.em < cost;
    }
  }

  function renderPlayers() {
    const all = [{ n: G.name + ' (나)', c: G.color }, ...G.playerList.map((p) => ({ n: p.n, c: p.c }))];
    $('plist').innerHTML = `<h3>근처 플레이어</h3>` + all.map((p) => `<div><i style="background:${esc(p.c)}"></i>${esc(p.n)}</div>`).join('');
  }

  function refresh() { renderInv(); renderShrine(); }

  function chat(m) {
    const el = document.createElement('div');
    el.className = 'msg' + (m.sys ? ' sys' : '');
    el.innerHTML = m.sys ? esc(m.m) : `<b style="color:${esc(m.c || '#fc8')}">${esc(m.n)}</b> ${esc(m.m)}`;
    $('chatlog').appendChild(el);
    while ($('chatlog').children.length > 40) $('chatlog').firstChild.remove();
    setTimeout(() => el.classList.add('old'), 9000);
  }

  function toast(m) {
    const el = $('toast');
    el.textContent = m;
    el.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function banner(text, kind, hold) {
    const el = $('banner');
    el.textContent = text;
    el.className = 'show ' + kind;
    clearTimeout(bannerT);
    if (!hold) bannerT = setTimeout(() => (el.className = ''), 3800);
  }
  function clearBanner() { $('banner').className = ''; }

  function joined() { $('login').classList.add('hidden'); $('hud').classList.remove('hidden'); if (!localStorage.getItem('ed_seenHelp')) { helpOpen = true; $('help').classList.remove('hidden'); localStorage.setItem('ed_seenHelp', '1'); } }
  function loginError(m) { $('loginErr').textContent = m; $('joinBtn').disabled = false; $('joinBtn').textContent = '심연으로'; }
  function disconnected() {
    if (!G.joined) return loginError('서버에 연결할 수 없습니다.');
    $('disc').classList.remove('hidden');
  }

  return { init, typing, blocking, openInv, openShrine, closeAll, refresh, chat, toast, banner, clearBanner, joined, loginError, disconnected };
})();
