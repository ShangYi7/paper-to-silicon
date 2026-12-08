// 網址參數的解析與檢查：?speed= ?theme= ?example=
// 不合法的值不靜默失敗：回到預設值，並交給畫面顯示一則小提示。
import { EXAMPLES, isExampleId } from '../examples';

export const SPEED_MIN = 0.25;
export const SPEED_MAX = 8;

/** 解析 speed 參數：非數字或 <= 0 回傳 undefined（不合法），其他夾在 SPEED_MIN..SPEED_MAX */
export function parseSpeed(raw: string | null): number | undefined {
  if (raw === null || raw.trim() === '') return 1;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, n));
}

/** demo 重播速度倍率；不合法時用 1 */
export function replaySpeed(search: string = window.location.search): number {
  return parseSpeed(new URLSearchParams(search).get('speed')) ?? 1;
}

/** 網址上不合法或被調整過的參數，回傳給使用者看的提示（空陣列 = 都合法） */
export function paramNotices(search: string = window.location.search): string[] {
  const q = new URLSearchParams(search);
  const out: string[] = [];
  const example = q.get('example');
  if (example !== null && !isExampleId(example))
    out.push(`There is no example called "${example.slice(0, 40)}". Try ${Object.keys(EXAMPLES).join(', ')}.`);
  const theme = q.get('theme');
  if (theme !== null && theme !== 'light' && theme !== 'dark' && theme !== 'system')
    out.push(`Unknown theme "${theme.slice(0, 40)}". Use light or dark.`);
  const rawSpeed = q.get('speed');
  if (rawSpeed !== null && rawSpeed.trim() !== '') {
    const s = parseSpeed(rawSpeed);
    if (s === undefined) out.push(`Speed "${rawSpeed.slice(0, 20)}" isn't a positive number, so the replay runs at normal speed.`);
    else if (s !== Number(rawSpeed)) out.push(`Speed is limited to ${SPEED_MIN}x to ${SPEED_MAX}x, so the replay runs at ${s}x.`);
  }
  return out;
}
