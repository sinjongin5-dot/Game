/** 한국어 조사 처리: 받침 유무에 따라 을/를, 이/가, 은/는, 와/과, (으)로 선택 */

function lastHangul(word: string): string | null {
  const trimmed = word.replace(/[\s)\]」』"'.!?]+$/u, '');
  for (let i = trimmed.length - 1; i >= 0; i--) {
    const ch = trimmed[i];
    const code = ch.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) return ch;
    if (/[0-9]/.test(ch)) return ch;
    if (/[A-Za-z]/.test(ch)) return ch;
  }
  return null;
}

const DIGIT_HAS_BATCHIM: Record<string, boolean> = {
  '0': true, '1': true, '2': false, '3': true, '4': false, '5': false, '6': true, '7': true, '8': true, '9': false,
};
const DIGIT_RIEUL: Record<string, boolean> = { '1': true, '7': true, '8': true };

function batchimInfo(word: string): { has: boolean; rieul: boolean } {
  const ch = lastHangul(word);
  if (!ch) return { has: false, rieul: false };
  if (/[0-9]/.test(ch)) return { has: DIGIT_HAS_BATCHIM[ch], rieul: !!DIGIT_RIEUL[ch] };
  if (/[A-Za-z]/.test(ch)) return { has: /[lmnr]/i.test(ch), rieul: /[lr]/i.test(ch) };
  const jong = (ch.charCodeAt(0) - 0xac00) % 28;
  return { has: jong !== 0, rieul: jong === 8 };
}

export type JosaPair = '을' | '를' | '이' | '가' | '은' | '는' | '와' | '과' | '으로' | '로';

export function josa(word: string, pair: '을/를' | '이/가' | '은/는' | '와/과' | '으로/로'): string {
  const { has, rieul } = batchimInfo(word);
  switch (pair) {
    case '을/를':
      return word + (has ? '을' : '를');
    case '이/가':
      return word + (has ? '이' : '가');
    case '은/는':
      return word + (has ? '은' : '는');
    case '와/과':
      return word + (has ? '과' : '와');
    case '으로/로':
      return word + (has && !rieul ? '으로' : '로');
  }
}
