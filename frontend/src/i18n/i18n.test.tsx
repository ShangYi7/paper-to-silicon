// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { errorMessage, message, readLocale, setLocale, STORAGE_KEY, t, warningMessage } from './index';
import { attemptSummary } from '../lib/runFacts';
import type { AttemptEvent } from '../types';
import { displaySource } from './source';
import { EXAMPLES } from '../examples';
import { zhTW } from './messages';

let root: Root;
let host: HTMLDivElement;

/** 使用真實 DOM 事件測試語系切換，避免只驗證字典本身。 */
function click(selector: string): void {
  const button = host.querySelector<HTMLElement>(selector);
  if (!button) throw new Error(`Missing test control: ${selector}`);
  act(() => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubEnv('VITE_MOCK', '1');
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  localStorage.clear();
  sessionStorage.clear();
  setLocale('en');
  window.history.replaceState(null, '', '/?mock=1&speed=8');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setLocale('en');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('英繁語系切換', () => {
  it('首次造訪固定英文，即使瀏覽器語系是繁中', () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('zh-TW');
    expect(readLocale()).toBe('en');
    act(() => root.render(<App />));
    expect(host.querySelector('h1')?.textContent).toBe('New run');
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('New run | Paper to Silicon');
  });

  it('點繁中及 EN 往返切換，更新頁面語言與標題', () => {
    act(() => root.render(<App />));
    click('button[lang="zh-Hant"]');
    expect(host.querySelector('h1')?.textContent).toBe('新增執行');
    expect(document.documentElement.lang).toBe('zh-Hant');
    expect(document.title).toBe('新增執行 | Paper to Silicon');
    click('button[lang="en"]');
    expect(host.querySelector('h1')?.textContent).toBe('New run');
    expect(document.documentElement.lang).toBe('en');
  });

  it('儲存選擇，重新讀取時仍保留繁中', () => {
    act(() => root.render(<App />));
    click('button[lang="zh-Hant"]');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('zh-TW');
    expect(readLocale()).toBe('zh-TW');
  });

  it('不合法的儲存值回到英文', () => {
    for (const invalid of ['zh', 'zh-Hant', 'fr', '', '<script>']) {
      localStorage.setItem(STORAGE_KEY, invalid);
      expect(readLocale()).toBe('en');
    }
  });

  it('儲存遭封鎖時仍能切換，本次頁面不會中斷', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    expect(readLocale()).toBe('en');
    act(() => root.render(<App />));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'QuotaExceededError');
    });
    click('button[lang="zh-Hant"]');
    expect(host.querySelector('h1')?.textContent).toBe('新增執行');
  });

  it('切語言保留同一 run、圖片、未提交欄位與規格草稿', async () => {
    vi.useFakeTimers();
    act(() => root.render(<App />));
    click('.example button');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(host.querySelector('#confirm-h')?.textContent?.trim()).toBe('Check what the model read');
    const photo = host.querySelector('.confirm-photo img');
    const runUrl = window.location.href;
    click('.ed-node');
    const field = host.querySelector<HTMLInputElement>('.ed-pop input');
    expect(field).not.toBeNull();
    if (!field) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    act(() => {
      setter?.call(field, 'DRAFT_NAME');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click('button[lang="zh-Hant"]');
    expect(host.querySelector('.ed-pop input')).toBe(field);
    expect(field.value).toBe('DRAFT_NAME');
    expect(host.querySelector('.confirm-photo img')).toBe(photo);
    expect(window.location.href).toBe(runUrl);
    click('button[lang="en"]');
    expect(field.value).toBe('DRAFT_NAME');
    click('.ed-pop button[type="submit"]');
    const draftKey = Object.keys(sessionStorage).find((key) => key.startsWith('p2s:draft:'));
    expect(draftKey).toBeDefined();
    const draft = sessionStorage.getItem(draftKey ?? '');
    expect(draft).toContain('DRAFT_NAME');
    click('button[lang="zh-Hant"]');
    expect(sessionStorage.getItem(draftKey ?? '')).toBe(draft);
    expect(host.querySelector('.confirm-photo img')).toBe(photo);
  });

  it('所有字典參數在英繁版本都完整保留', () => {
    for (const [key, value] of Object.entries(zhTW)) {
      expect([...value.matchAll(/\{\d+\}/g)].map((match) => match[0]).sort()).toEqual(
        [...key.matchAll(/\{\d+\}/g)].map((match) => match[0]).sort(),
      );
      expect(value.trim()).not.toBe('');
    }
  });

  it('切語言保留完成的 run、板子週期、按鈕輸入與程式碼', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
    act(() => root.render(<App />));
    click('.example button');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    click('.build-btn');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(host.querySelector('.pcb')).not.toBeNull();
    click('button[aria-label="Pause clock"]');
    act(() => host.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true })));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    const board = host.querySelector('.pcb');
    const cycle = host.querySelector<HTMLInputElement>('.scrub input')?.value;
    const stimulus = host.querySelector('.stim tbody')?.textContent;
    const codeTab = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (button) => button.textContent?.trim() === 'design.v',
    );
    if (!codeTab) throw new Error('Missing design.v tab');
    act(() => codeTab.click());
    const code = host.querySelector('.code')?.textContent;
    expect(code).toContain('module');
    expect(stimulus).toContain('BTN0');
    click('button[lang="zh-Hant"]');
    expect(host.querySelector('.pcb')).toBe(board);
    expect(host.querySelector<HTMLInputElement>('.scrub input')?.value).toBe(cycle);
    expect(host.querySelector('.stim tbody')?.textContent).toContain('BTN0');
    expect(host.querySelector('.code')?.textContent).toBe(code);
    click('button[lang="en"]');
    expect(host.querySelector('.stim tbody')?.textContent).toBe(stimulus);
  });

  it('驗證訊息翻譯只改文案，保留識別符與條件', () => {
    setLocale('zh-TW');
    expect(message("GREEN can't be reached from RED. Check the arrow directions.")).toBe('無法從 RED 到達 GREEN，請檢查箭頭方向。');
    expect(t('Condition {0} to {1}', ['GREEN', 'RED'])).toBe('GREEN → RED 的條件');
    expect(message('GREEN to RED: Unknown signal "ped". Add it as an input or fix the spelling.')).toBe(
      'GREEN → RED：找不到訊號「ped」，請新增為輸入，或修正拼字。',
    );
  });

  it('未知錯誤不洩露後端原始文字，上傳檔名不翻譯', () => {
    setLocale('zh-TW');
    expect(errorMessage('secret-internal-detail')).not.toContain('secret');
    expect(displaySource({ imageUrl: 'blob:user-photo', sourceLabel: 'Traffic light' })).toBe('Traffic light');
    expect(displaySource({ imageUrl: EXAMPLES.traffic_light.image, sourceLabel: 'Traffic light' })).toBe('紅綠燈');
  });

  it('已知後端警告翻譯內容，未知格式顯示檢查規格提示', () => {
    setLocale('zh-TW');
    expect(warningMessage('state YELLOW is unreachable from reset')).toBe('無法從重設狀態到達 YELLOW');
    expect(warningMessage('unknown-internal-warning')).toBe('規格有警告，請先檢查狀態圖再建置。');
  });

  it('修正時間軸保留檢查數，不把日誌原文當成翻譯', () => {
    const attempt: AttemptEvent = {
      type: 'attempt',
      attempt: 1,
      passed: false,
      compile_log: '',
      sim_log: 'FAIL 13 of 58 checks mismatched',
      verilog: 'module user_design; endmodule',
      testbench: '',
    };
    expect(attemptSummary(attempt)).toBe('13 of 58 checks failed');
    setLocale('zh-TW');
    expect(attemptSummary(attempt)).toBe('58 項檢查中有 13 項未通過');
    expect(attempt.sim_log).toBe('FAIL 13 of 58 checks mismatched');
  });

  it('波形標題可翻譯，訊號識別符保持原文', () => {
    expect(message('testbench (first 32 cycles)', 'zh-TW')).toBe('Testbench（前 32 個週期）');
    expect(t('Virtual board running {0}', ['user_design'], 'zh-TW')).toBe('虛擬開發板正在執行 user_design');
  });
});
