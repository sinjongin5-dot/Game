/**
 * 캔버스 위에 겹치는 DOM 텍스트 입력. 한글 IME·붙여넣기·복사를 브라우저에 맡기기 위해
 * 진짜 <input>/<textarea>를 1920×1080 가상 좌표에 맞춰 띄운다.
 * 창 크기·레터박스가 바뀌면 매 프레임 위치를 다시 맞춘다. 키 입력은 게임 단축키로 새지 않는다.
 */
import type { Ticker } from 'pixi.js';
import type { GameApp } from './app';

export interface DomFieldOptions {
  x: number;
  y: number;
  w: number;
  h: number;
  value?: string;
  placeholder?: string;
  maxLength?: number;
  multiline?: boolean;
  readOnly?: boolean;
  /** 가상 좌표계 기준 글자 크기 */
  fontSize?: number;
  onInput?: (value: string) => void;
  onEnter?: (value: string) => void;
}

export class DomTextField {
  readonly el: HTMLInputElement | HTMLTextAreaElement;
  private tick: (t: Ticker) => void;
  private last = '';
  private destroyed = false;
  private _visible = true;

  constructor(
    private gameApp: GameApp,
    private opts: DomFieldOptions,
  ) {
    const el = opts.multiline ? document.createElement('textarea') : document.createElement('input');
    if (el instanceof HTMLInputElement) el.type = 'text';
    el.className = 'dom-field';
    el.value = opts.value ?? '';
    el.placeholder = opts.placeholder ?? '';
    el.spellcheck = false;
    el.autocomplete = 'off';
    if (opts.maxLength) el.maxLength = opts.maxLength;
    el.readOnly = !!opts.readOnly;
    el.addEventListener('input', () => opts.onInput?.(el.value));
    el.addEventListener('keydown', (e) => {
      // 게임 단축키(ESC·스페이스 등)로 새지 않게 막는다. 한글 조합 중 Enter는 무시.
      e.stopPropagation();
      const ke = e as KeyboardEvent;
      if (ke.key === 'Enter' && !opts.multiline && !ke.isComposing) {
        opts.onEnter?.(el.value);
        el.blur();
      }
      if (ke.key === 'Escape') el.blur();
    });
    el.addEventListener('keyup', (e) => e.stopPropagation());
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(el);
    this.el = el;
    this.tick = () => this.layout();
    gameApp.app.ticker.add(this.tick);
    this.layout();
  }

  get value(): string {
    return this.el.value;
  }

  setValue(v: string): void {
    this.el.value = v;
  }

  setPlaceholder(p: string): void {
    if (this.el.placeholder !== p) this.el.placeholder = p;
  }

  setVisible(v: boolean): void {
    this._visible = v;
    this.el.style.display = v ? '' : 'none';
    if (!v && document.activeElement === this.el) this.el.blur();
  }

  get visible(): boolean {
    return this._visible;
  }

  focus(): void {
    this.el.focus();
  }

  select(): void {
    this.el.focus();
    this.el.select();
  }

  moveTo(x: number, y: number): void {
    this.opts.x = x;
    this.opts.y = y;
    this.last = '';
    this.layout();
  }

  /** 가상 좌표 → CSS 픽셀. 바뀐 경우에만 스타일을 건드린다. */
  private layout(): void {
    if (this.destroyed) return;
    const canvas = this.gameApp.app.canvas;
    const rect = canvas.getBoundingClientRect();
    const world = this.gameApp.world;
    const s = world.scale.x;
    const left = rect.left + world.x + this.opts.x * s;
    const top = rect.top + world.y + this.opts.y * s;
    const key = `${left}|${top}|${s}`;
    if (key === this.last) return;
    this.last = key;
    const st = this.el.style;
    st.left = `${left}px`;
    st.top = `${top}px`;
    st.width = `${this.opts.w * s}px`;
    st.height = `${this.opts.h * s}px`;
    st.fontSize = `${(this.opts.fontSize ?? 24) * s}px`;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.gameApp.app.ticker.remove(this.tick);
    if (document.activeElement === this.el) this.el.blur();
    this.el.remove();
  }
}

/** 클립보드 복사. 실패하면(권한·비보안 컨텍스트) 입력란을 선택 상태로 남겨 Ctrl+C를 유도한다. */
export async function copyToClipboard(text: string, fallbackField?: DomTextField): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 아래 대체 경로 */
  }
  if (fallbackField) {
    fallbackField.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }
  return false;
}
