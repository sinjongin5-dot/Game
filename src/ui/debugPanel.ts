/** 개발자 디버그 패널 (F1). DOM 오버레이. 모든 조작은 엔진 액션을 통해 실행되어 연출과 동기화된다. */
import { applyTimeScale } from '../render/fx/timeScale';
import type { Game } from '../game';
import { ALL_CARDS } from '../data/cards';
import { ENEMIES } from '../data/enemies';
import { generateSeedCode } from '../core/rng';
import { settings, settingsEvents, updateSettings, type AnimSpeed } from '../core/settings';
import { Rng } from '../core/rng';
import { randomRecipe } from '../inscription/random';
import { recordInCodex } from '../inscription/codex';

export class DebugPanel {
  private root: HTMLDivElement;
  private logEl!: HTMLPreElement;
  private statusEl!: HTMLDivElement;
  private timer: number | null = null;

  constructor(private game: Game) {
    this.root = document.createElement('div');
    this.root.id = 'debug-panel';
    this.root.innerHTML = this.template();
    document.body.appendChild(this.root);
    this.bind();
    window.addEventListener('keydown', (e) => {
      if (e.key === 'F1') {
        e.preventDefault();
        this.toggle();
      }
    });
    applySpeed();
  }

  private template(): string {
    const cardOpts = ALL_CARDS.map((c) => `<option value="${c.id}">[${c.pool}] ${c.name} (${c.id})</option>`).join('');
    const monOpts = ALL_CARDS.filter((c) => c.kind === 'monster')
      .map((c) => `<option value="${c.id}">${c.name} Lv${c.level} ${c.atk}/${c.def}</option>`)
      .join('');
    const enemyOpts = ENEMIES.map((e) => `<option value="${e.id}">[${e.tier}] ${e.name}</option>`).join('');
    return `
      <div class="dbg-head">DEV PANEL <span>F1로 닫기</span></div>
      <div class="dbg-status" data-el="status"></div>
      <section>
        <h4>카드 추가 (패)</h4>
        <input data-el="cardSearch" placeholder="검색 (이름/id)" />
        <select data-el="cardSel" size="6">${cardOpts}</select>
        <button data-act="addCard">패에 추가</button>
      </section>
      <section>
        <h4>적 몬스터 소환</h4>
        <select data-el="monSel">${monOpts}</select>
        <button data-act="enemySummon">적 필드에 특수 소환</button>
      </section>
      <section class="row">
        <h4>LP 조절</h4>
        <label>플레이어 <input data-el="pLp" type="number" step="100" value="4000" /></label>
        <button data-act="setPLp">적용</button>
        <label>적 <input data-el="eLp" type="number" step="100" value="3000" /></label>
        <button data-act="setELp">적용</button>
      </section>
      <section class="row">
        <h4>층 이동 / 적 선택</h4>
        <label>층 <input data-el="floor" type="number" min="1" max="60" value="1" /></label>
        <button data-act="gotoFloor">이 층으로 이동</button>
        <select data-el="enemySel">${enemyOpts}</select>
        <button data-act="fightEnemy">이 적과 듀얼</button>
      </section>
      <section class="row">
        <h4>시드</h4>
        <input data-el="seed" placeholder="XXXX-XXXX" />
        <button data-act="seedRun">이 시드로 새 런</button>
        <button data-act="randomSeed">랜덤 시드</button>
      </section>
      <section class="row">
        <h4>편의 기능</h4>
        <button data-act="draw">드로우 1</button>
        <button data-act="energy">에너지 +3</button>
        <button data-act="win">즉시 승리</button>
        <button data-act="lose">즉시 패배</button>
        <button data-act="auto">이번 턴 자동 플레이</button>
        <label><input type="checkbox" data-el="reveal" /> 적 세트 카드 공개</label>
      </section>
      <section class="row">
        <h4>각인</h4>
        <button data-act="inscHand">무작위 각인 카드 → 패</button>
        <button data-act="inscDeck">무작위 각인 카드 → 런 덱</button>
        <button data-act="blanks">백지 +3</button>
        <button data-act="shards">파편 +10</button>
        <button data-act="workshop">각인소 열기</button>
      </section>
      <section class="row">
        <h4>연출</h4>
        <label>속도 <select data-el="speed"><option value="1">1x</option><option value="2">2x</option><option value="0">즉시</option></select></label>
        <label><input type="checkbox" data-el="shake" /> 화면 흔들림</label>
      </section>
      <section>
        <h4>전투 로그</h4>
        <pre data-el="log"></pre>
      </section>`;
  }

  private el<T extends HTMLElement>(name: string): T {
    return this.root.querySelector(`[data-el="${name}"]`) as T;
  }

  private bind(): void {
    this.logEl = this.el('log');
    this.statusEl = this.el('status');
    const search = this.el<HTMLInputElement>('cardSearch');
    const sel = this.el<HTMLSelectElement>('cardSel');
    search.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      for (const o of Array.from(sel.options)) o.hidden = !!q && !o.text.toLowerCase().includes(q);
    });
    const speed = this.el<HTMLSelectElement>('speed');
    speed.value = String(settings.animSpeed);
    speed.addEventListener('change', () => {
      updateSettings({ animSpeed: Number(speed.value) as AnimSpeed });
      applySpeed();
    });
    const shake = this.el<HTMLInputElement>('shake');
    shake.checked = settings.screenShake;
    shake.addEventListener('change', () => updateSettings({ screenShake: shake.checked }));
    // 게임 내 설정 패널에서 바꾼 값도 반영
    settingsEvents.on('changed', (s) => {
      speed.value = String(s.animSpeed);
      shake.checked = s.screenShake;
    });
    const reveal = this.el<HTMLInputElement>('reveal');
    reveal.addEventListener('change', () => this.game.battleScene?.debugReveal(reveal.checked));

    this.root.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button[data-act]') as HTMLButtonElement | null;
      if (!btn) return;
      this.run(btn.dataset.act!);
      this.refresh();
    });
    this.root.addEventListener('keydown', (e) => e.stopPropagation());
  }

  private run(act: string): void {
    const g = this.game;
    const sc = g.battleScene;
    const num = (name: string) => Number(this.el<HTMLInputElement>(name).value);
    switch (act) {
      case 'addCard': {
        const id = this.el<HTMLSelectElement>('cardSel').value;
        if (id && sc) sc.debug({ t: 'debugAddToHand', cardId: id });
        break;
      }
      case 'enemySummon': {
        const id = this.el<HTMLSelectElement>('monSel').value;
        if (id && sc) sc.debug({ t: 'debugEnemySummon', cardId: id });
        break;
      }
      case 'setPLp':
        sc?.debugSetLp('player', num('pLp'));
        break;
      case 'setELp':
        sc?.debugSetLp('enemy', num('eLp'));
        break;
      case 'gotoFloor': {
        const f = Math.max(1, Math.floor(num('floor')) || 1);
        if (!g.run) g.startRun(undefined, 'inscriber', f);
        else g.startBattle(f);
        break;
      }
      case 'fightEnemy': {
        const id = this.el<HTMLSelectElement>('enemySel').value;
        if (!g.run) g.startRun();
        g.startBattle(g.run!.floor, id);
        break;
      }
      case 'seedRun': {
        const s = this.el<HTMLInputElement>('seed').value.trim();
        g.startRun(s || generateSeedCode());
        break;
      }
      case 'randomSeed':
        g.startRun(generateSeedCode());
        break;
      case 'draw':
        sc?.debug({ t: 'draw', side: 'player', n: 1 });
        break;
      case 'energy':
        sc?.debug({ t: 'gainEnergy', side: 'player', n: 3 });
        break;
      case 'win':
        sc?.debugSetLp('enemy', 0);
        break;
      case 'lose':
        sc?.debugSetLp('player', 0);
        break;
      case 'auto':
        void sc?.autoPlay();
        break;
      case 'inscHand':
      case 'inscDeck': {
        const r = randomRecipe(new Rng(`debug-insc-${Date.now()}-${Math.random()}`));
        const e = recordInCodex(r, 'workshop');
        if (act === 'inscHand') sc?.debug({ t: 'debugAddToHand', cardId: e.id });
        else {
          if (!g.run) g.startRun();
          g.run!.deck.push(e.id);
          if (g.workshop) g.showWorkshop();
        }
        break;
      }
      case 'blanks':
      case 'shards':
        if (!g.run) g.startRun();
        if (act === 'blanks') g.run!.blanks += 3;
        else g.run!.shards += 10;
        if (g.workshop) g.showWorkshop();
        break;
      case 'workshop':
        g.showWorkshop();
        break;
    }
  }

  private syncedFloor = -1;

  private refresh(): void {
    const sc = this.game.battleScene;
    const run = this.game.run;
    if (!sc || !run) {
      const names = { title: '타이틀', battle: '전투', workshop: '각인소', sandbox: '각인 공방', codex: '각인 도감' };
      this.statusEl.textContent = `전투 중이 아님 (${names[this.game.sceneName]})${run ? ` · 백지 ${run.blanks} · 파편 ${run.shards} · 덱 ${run.deck.length}` : ''}`;
      this.logEl.textContent = '';
      return;
    }
    const st = sc.battle.state;
    this.statusEl.innerHTML = `시드 <b>${run.seed}</b> · 층 <b>${st.floor}</b> · 적 <b>${sc.battle.enemyDef.name}</b><br>턴 ${st.turn} · ${st.active} / ${st.phase} · 큐 ${sc.battle.queue.length} · 체인 ${st.chain.length}<br>LP ${st.player.lp} vs ${st.enemy.lp} · 덱 ${st.player.deck.length} · 묘지 ${st.player.grave.length}`;
    this.logEl.textContent = st.log.slice(-60).join('\n');
    this.logEl.scrollTop = this.logEl.scrollHeight;
    const seedInput = this.el<HTMLInputElement>('seed');
    if (document.activeElement !== seedInput && !seedInput.value) seedInput.placeholder = run.seed;
    // 층이 실제로 바뀌었을 때만 동기화 (입력 중인 값을 주기 갱신이 덮어쓰지 않게)
    if (this.syncedFloor !== st.floor) {
      this.syncedFloor = st.floor;
      this.el<HTMLInputElement>('floor').value = String(st.floor);
    }
  }

  toggle(): void {
    const open = !this.root.classList.contains('open');
    this.root.classList.toggle('open', open);
    if (open) {
      this.refresh();
      this.timer = window.setInterval(() => this.refresh(), 500);
    } else if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export function applySpeed(): void {
  applyTimeScale();
}
