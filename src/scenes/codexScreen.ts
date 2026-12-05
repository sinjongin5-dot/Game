/**
 * 각인 도감: 지금까지 만든·불러온 모든 각인 카드. 사용 횟수·듀얼 수·승률, 공유 코드 복사/불러오기, 삭제.
 * mode 'browse' = 열람(타이틀·각인소), 'pick' = 각인 화면에서 본으로 쓸 카드 고르기.
 */
import { Container, FederatedPointerEvent, Graphics, Text } from 'pixi.js';
import gsap from 'gsap';
import type { GameApp } from '../render/app';
import { CARD_H, CARD_W, CardView } from '../render/cardView';
import { COLORS, FONT_TITLE, H, RARITY_COLORS, RARITY_NAMES, TEXT_RES, W } from '../render/theme';
import { HoloButton, holoPanel } from '../render/widgets';
import { Chip, Dialog, ScrollArea, Toaster, WorkbenchBackground, addTicker, label, wrapText } from '../render/uiKit';
import { DomTextField, copyToClipboard } from '../render/domInput';
import { sound } from '../audio/sound';
import type { CardKind } from '../engine/types';
import { codexCard, codexEntries, recordInCodex, removeFromCodex, type CodexEntry } from '../inscription/codex';
import { encodeRecipe, decodeRecipe } from '../inscription/shareCode';
import { cloneRecipe, recipeId, type Recipe } from '../inscription/recipe';

export interface CodexOptions {
  mode: 'browse' | 'pick';
  onClose: () => void;
  onPick?: (recipe: Recipe) => void;
  /** 열람 모드에서 「공방에서 변형」 (타이틀 공방에서만) */
  onEdit?: (recipe: Recipe) => void;
  /** 처음 고를 카드 */
  selectId?: string;
}

type SortKey = 'recent' | 'uses' | 'winrate';
const SOURCE_NAMES: Record<CodexEntry['source'], string> = { run: '런 중 각인', workshop: '공방 각인', import: '공유 코드', fusion: '융합 각인' };

const GX = 40;
const GY = 196;
const GW = 1180;
const GH = 850;
const COLS = 6;
const CELL_W = 194;
const CELL_H = 262;
const SCALE = 0.68;
const DX = 1250;

export class CodexScreen extends Container {
  private bg = new WorkbenchBackground(W * 0.33, H * 0.5);
  private grid = new ScrollArea(GW, GH);
  private detail = new Container();
  private summary!: Text;
  private filter: CardKind | 'all' = 'all';
  private sort: SortKey = 'recent';
  private filterChips: Chip[] = [];
  private sortChips: Chip[] = [];
  private selected: string | null = null;
  private views: CardView[] = [];
  private bigCard: CardView | null = null;
  private codeField: DomTextField;
  private importField: DomTextField;
  private toaster = new Toaster(70);
  private dialog: Dialog | null = null;
  private stopTick: () => void;
  private keyHandler: (e: KeyboardEvent) => void;

  constructor(
    gameApp: GameApp,
    private opts: CodexOptions,
  ) {
    super();
    this.eventMode = 'static';
    const blocker = new Graphics().rect(0, 0, W, H).fill({ color: 0x000000, alpha: 0.01 });
    blocker.eventMode = 'static';
    this.addChild(this.bg, blocker);
    const title = new Text({
      text: opts.mode === 'pick' ? '각인 도감 — 본으로 쓸 카드 고르기' : '각인 도감',
      style: { fontFamily: FONT_TITLE, fontSize: 46, fill: COLORS.white, letterSpacing: 3, dropShadow: { color: COLORS.gold, blur: 16, distance: 0, alpha: 0.6 } },
      resolution: TEXT_RES,
    });
    title.position.set(GX, 28);
    this.summary = label('', 18, COLORS.dim, '400');
    this.summary.position.set(GX, 92);
    this.addChild(title, this.summary);
    const kinds: { id: CardKind | 'all'; name: string }[] = [
      { id: 'all', name: '전체' },
      { id: 'monster', name: '몬스터' },
      { id: 'spell', name: '마법' },
      { id: 'trap', name: '함정' },
    ];
    kinds.forEach((k, i) => {
      const c = new Chip(k.name, 100, 40, COLORS.cyan, () => {
        this.filter = k.id;
        this.rebuildGrid();
      }, 16);
      c.position.set(GX + i * 108, 134);
      this.filterChips.push(c);
      this.addChild(c);
    });
    const sorts: { id: SortKey; name: string }[] = [
      { id: 'recent', name: '최근 순' },
      { id: 'uses', name: '많이 쓴 순' },
      { id: 'winrate', name: '승률 순' },
    ];
    sorts.forEach((s, i) => {
      const c = new Chip(s.name, 120, 40, COLORS.gold, () => {
        this.sort = s.id;
        this.rebuildGrid();
      }, 16);
      c.position.set(GX + GW - (sorts.length - i) * 128, 134);
      this.sortChips.push(c);
      this.addChild(c);
    });
    this.grid.position.set(GX, GY);
    this.addChild(this.grid);
    const dp = holoPanel(W - DX - 30, H - 60, COLORS.panelEdge, 0.85);
    dp.position.set(DX - 10, 30);
    this.addChild(dp, this.detail);
    const back = new HoloButton('돌아가기', 220, 60, COLORS.magenta, () => this.close(), 22);
    back.position.set(W - 160, 80);
    this.addChild(back);
    // 공유 코드 (선택 카드) + 불러오기
    this.codeField = new DomTextField(gameApp, { x: DX + 10, y: 822, w: 470, h: 44, readOnly: true, fontSize: 15, placeholder: '카드를 고르면 공유 코드가 나온다' });
    this.importField = new DomTextField(gameApp, {
      x: DX + 10,
      y: 966,
      w: 470,
      h: 44,
      fontSize: 15,
      placeholder: 'BD1-… 공유 코드를 붙여 넣는다',
      onEnter: () => this.importCode(),
    });
    const codeL = label('공유 코드', 17, COLORS.gold, '900');
    codeL.position.set(DX + 10, 790);
    const copy = new Chip('코드 복사', 116, 44, COLORS.cyan, () => void this.copyCode(), 16);
    copy.position.set(DX + 494, 822);
    const impL = label('공유 코드 불러오기', 17, COLORS.gold, '900');
    impL.position.set(DX + 10, 934);
    const imp = new Chip('불러오기', 116, 44, COLORS.green, () => this.importCode(), 16);
    imp.position.set(DX + 494, 966);
    this.addChild(codeL, copy, impL, imp, this.toaster);
    this.keyHandler = (e: KeyboardEvent) => {
      if (this.dialog) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        this.close();
      }
    };
    window.addEventListener('keydown', this.keyHandler, true);
    this.stopTick = addTicker(gameApp.app, (dt) => {
      this.bg.tick(dt);
      this.bigCard?.tick(dt);
    });
    this.selected = opts.selectId ?? null;
    this.rebuildGrid();
    this.alpha = 0;
    gsap.to(this, { alpha: 1, duration: 0.25 });
  }

  private sorted(): CodexEntry[] {
    let list = codexEntries();
    if (this.filter !== 'all') list = list.filter((e) => e.recipe.kind === this.filter);
    const rate = (e: CodexEntry) => (e.duels ? e.wins / e.duels : -1);
    if (this.sort === 'uses') list.sort((a, b) => b.uses - a.uses || b.createdAt - a.createdAt);
    else if (this.sort === 'winrate') list.sort((a, b) => rate(b) - rate(a) || b.duels - a.duels);
    return list;
  }

  private rebuildGrid(): void {
    this.filterChips.forEach((c, i) => c.setSelected(['all', 'monster', 'spell', 'trap'][i] === this.filter));
    this.sortChips.forEach((c, i) => c.setSelected(['recent', 'uses', 'winrate'][i] === this.sort));
    const all = codexEntries();
    const duels = all.reduce((a, e) => a + e.duels, 0);
    const wins = all.reduce((a, e) => a + e.wins, 0);
    this.summary.text = `기록 ${all.length}장  ·  각인 카드로 치른 듀얼 ${duels}회  ·  승률 ${duels ? Math.round((wins / duels) * 100) : 0}%`;
    const content = this.grid.content;
    content.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.views = [];
    const list = this.sorted();
    list.forEach((e, i) => {
      const def = codexCard(e);
      const v = new CardView(-3000 - i, def);
      v.scale.set(SCALE);
      v.position.set((i % COLS) * CELL_W + CELL_W / 2, Math.floor(i / COLS) * CELL_H + (CARD_H * SCALE) / 2 + 10);
      v.eventMode = 'static';
      v.cursor = 'pointer';
      v.tiltEnabled = false;
      v.on('pointerover', () => gsap.to(v.scale, { x: SCALE * 1.06, y: SCALE * 1.06, duration: 0.12 }));
      v.on('pointerout', () => gsap.to(v.scale, { x: SCALE, y: SCALE, duration: 0.12 }));
      v.on('pointertap', (ev: FederatedPointerEvent) => {
        if (ev.button !== 0 || this.grid.dragged) return;
        sound.play('cardPlace', { volume: 0.6 });
        this.select(e.id);
      });
      const st = label(e.duels ? `${e.uses}회 · 승률 ${Math.round((e.wins / e.duels) * 100)}%` : `${e.uses}회 사용`, 13, COLORS.dim, '400');
      st.anchor.set(0.5, 0);
      st.position.set(v.x, v.y + (CARD_H * SCALE) / 2 + 4);
      content.addChild(v, st);
      this.views.push(v);
    });
    if (list.length === 0) {
      const t = wrapText(
        all.length === 0 ? '아직 각인한 카드가 없다.\n각인 공방이나 런 중의 각인소에서 백지 카드에 모듈을 새기면 여기에 기록된다.\n친구에게 받은 공유 코드를 오른쪽 아래에 붙여 넣어도 된다.' : '이 종류의 각인 카드가 없다.',
        GW - 80,
        22,
        COLORS.dim,
        34,
      );
      t.position.set(40, 60);
      content.addChild(t);
    }
    this.grid.setContentHeight(Math.ceil(list.length / COLS) * CELL_H + 20, false);
    const keep = this.selected && list.some((e) => e.id === this.selected) ? this.selected : (list[0]?.id ?? null);
    this.select(keep);
  }

  private select(id: string | null): void {
    this.selected = id;
    const list = this.sorted();
    this.views.forEach((v, i) => v.setHighlight(list[i]?.id === id ? 'selected' : null));
    this.detail.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.bigCard = null;
    const e = id ? list.find((x) => x.id === id) : undefined;
    if (!e) {
      this.codeField.setValue('');
      const t = wrapText('카드를 고르면 자세한 기록이 여기에 나온다.', W - DX - 80, 18, COLORS.dim, 26);
      t.position.set(DX + 10, 180);
      this.detail.addChild(t);
      return;
    }
    const def = codexCard(e);
    const cv = new CardView(7, def);
    cv.scale.set(1.0);
    cv.position.set(DX + 10 + CARD_W / 2, 160 + CARD_H / 2);
    cv.eventMode = 'static';
    cv.on('pointerover', () => (cv.hovered = true));
    cv.on('pointerout', () => (cv.hovered = false));
    this.bigCard = cv;
    this.detail.addChild(cv);
    const sx = DX + CARD_W + 36;
    const rate = e.duels ? `${Math.round((e.wins / e.duels) * 100)}%` : '—';
    const rows: [string, string, number][] = [
      ['레어도', RARITY_NAMES[def.rarity], RARITY_COLORS[def.rarity]],
      ['코스트', `${def.cost} 에너지`, COLORS.cyan],
      ['출처', SOURCE_NAMES[e.source], COLORS.white],
      ['각인일', new Date(e.createdAt).toLocaleDateString('ko-KR'), COLORS.white],
      ['사용', `${e.uses}회`, COLORS.white],
      ['듀얼', `${e.duels}회 (승 ${e.wins})`, COLORS.white],
      ['승률', rate, e.duels ? (e.wins / e.duels >= 0.5 ? COLORS.green : 0xffb36b) : COLORS.dim],
    ];
    rows.forEach(([k, v, c], i) => {
      const a = label(k, 15, COLORS.dim, '700');
      a.position.set(sx, 160 + i * 50);
      const b = label(v, 19, c, '900');
      b.position.set(sx, 180 + i * 50);
      this.detail.addChild(a, b);
    });
    // 플레이버
    const fl = wrapText(`“${def.flavor}”`, W - DX - 60, 15, 0x8f9cc4, 22);
    fl.style.fontStyle = 'italic';
    fl.position.set(DX + 10, 520);
    this.detail.addChild(fl);
    // 버튼
    let bx = DX + 10;
    const by = 680;
    if (this.opts.mode === 'pick') {
      const b = new HoloButton('이 카드를 본으로', 300, 64, COLORS.gold, () => this.opts.onPick?.(cloneRecipe(e.recipe)), 22);
      b.position.set(bx + 150, by + 32);
      this.detail.addChild(b);
      bx += 320;
    } else if (this.opts.onEdit) {
      const b = new HoloButton('공방에서 변형', 260, 64, COLORS.gold, () => this.opts.onEdit?.(cloneRecipe(e.recipe)), 22);
      b.position.set(bx + 130, by + 32);
      this.detail.addChild(b);
      bx += 280;
    }
    const del = new Chip('기록 삭제', 130, 50, COLORS.red, () => this.confirmDelete(e), 16);
    del.position.set(bx, by + 7);
    this.detail.addChild(del);
    this.codeField.setValue(encodeRecipe(e.recipe));
    // 선택한 카드가 보이도록
    const idx = list.indexOf(e);
    if (idx >= 0) this.grid.reveal(Math.floor(idx / COLS) * CELL_H, CELL_H);
  }

  private async copyCode(): Promise<void> {
    const code = this.codeField.value;
    if (!code) {
      sound.play('error');
      this.toaster.show('먼저 카드를 고른다.', 'warn');
      return;
    }
    const ok = await copyToClipboard(code, this.codeField);
    if (ok) this.toaster.show('공유 코드를 복사했다.', 'good');
    else this.toaster.show('복사 권한이 없다. 코드가 선택되었으니 Ctrl+C로 복사한다.', 'warn', 3);
  }

  private importCode(): void {
    const code = this.importField.value.trim();
    if (!code) {
      sound.play('error');
      this.toaster.show('공유 코드를 붙여 넣는다.', 'warn');
      return;
    }
    const res = decodeRecipe(code);
    if (!res.ok) {
      sound.play('error');
      this.toaster.show(res.error, 'bad', 3.2);
      return;
    }
    const existed = codexEntries().some((x) => x.id === recipeId(res.recipe));
    const e = recordInCodex(res.recipe, 'import');
    this.importField.setValue('');
    sound.play('engrave');
    this.toaster.show(existed ? '이미 도감에 있는 카드다.' : `「${codexCard(e).name}」을(를) 도감에 기록했다.`, existed ? 'info' : 'good');
    this.filter = 'all';
    this.selected = e.id;
    this.rebuildGrid();
  }

  private confirmDelete(e: CodexEntry): void {
    if (this.dialog) return;
    this.codeField.setVisible(false);
    this.importField.setVisible(false);
    const close = () => {
      this.dialog?.destroy();
      this.dialog = null;
      this.codeField.setVisible(true);
      this.importField.setVisible(true);
    };
    this.dialog = new Dialog(
      '기록을 지울까?',
      `「${codexCard(e).name}」의 도감 기록과 통계가 사라진다. 이미 덱에 들어 있는 카드는 그대로 남는다. 공유 코드가 있다면 언제든 다시 불러올 수 있다.`,
      [
        {
          label: '삭제',
          color: COLORS.red,
          onClick: () => {
            close();
            removeFromCodex(e.id);
            if (this.selected === e.id) this.selected = null;
            sound.play('unengrave');
            this.rebuildGrid();
          },
        },
        { label: '취소', onClick: close },
      ],
    );
    this.addChild(this.dialog);
  }

  private close(): void {
    this.opts.onClose();
  }

  override destroy(): void {
    this.stopTick();
    window.removeEventListener('keydown', this.keyHandler, true);
    this.codeField.destroy();
    this.importField.destroy();
    this.dialog?.destroy();
    gsap.killTweensOf(this);
    super.destroy({ children: true });
  }
}
