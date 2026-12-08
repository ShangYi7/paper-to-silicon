import { useSyncExternalStore } from 'react';
import { zhTW, type MessageKey } from './messages';

export type Locale = 'en' | 'zh-TW';
export const STORAGE_KEY = 'p2s-locale';
const listeners = new Set<() => void>();

/** 儲存不可用或值不合法時固定使用英文，不讀取瀏覽器語系。 */
export function readLocale(): Locale {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'zh-TW' ? 'zh-TW' : 'en';
  } catch {
    return 'en';
  }
}

let locale: Locale = readLocale();

/** 只更新語系，不觸碰 run、規格、草稿或模擬狀態。 */
export function setLocale(next: Locale): void {
  locale = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // NOTE: 儲存被封鎖時仍允許本次頁面切換語言。
  }
  listeners.forEach((notify) => notify());
}

/** 根元件訂閱一次，保持整棵既有元件樹的 identity 與編輯狀態。 */
export function useLocale(): Locale {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    () => locale,
    () => 'en',
  );
}

/** 翻譯介面訊息；參數永遠保持原文，避免改寫訊號名稱或使用者輸入。 */
export function t(key: MessageKey, values: readonly (string | number)[] = [], targetLocale: Locale = locale): string {
  const template: string = targetLocale === 'zh-TW' ? zhTW[key] : key;
  return template.replace(/\{(\d+)\}/g, (_, index: string) => String(values[Number(index)] ?? `{${index}}`));
}

const keys = Object.keys(zhTW) as MessageKey[];
const patterns = keys
  .filter((key) => key.includes('{'))
  .map((key) => {
    const source = key
      .split(/\{\d+\}/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('([\\s\\S]*?)');
    return { key, pattern: new RegExp(`^${source}$`) };
  });

/** 僅供應用程式產生的訊息與已知 fixture 文案，不用於使用者欄位或程式碼。 */
export function message(value: string | undefined, targetLocale: Locale = locale): string {
  if (!value) return '';
  if (Object.prototype.hasOwnProperty.call(zhTW, value)) return t(value as MessageKey, [], targetLocale);
  for (const { key, pattern } of patterns) {
    const match = pattern.exec(value);
    if (match) {
      const args = match.slice(1);
      // NOTE: 這些欄位是內部驗證器組合的訊息，其餘參數均維持原文。
      if (key === '{0} to {1}: {2}') args[2] = message(args[2], targetLocale);
      if (key.startsWith('{0} name ')) args[0] = message(args[0], targetLocale);
      if (key === 'New {0} name' || key === '"{0}" is used as an {1} and an {2}.') {
        for (let i = key.startsWith('New') ? 0 : 1; i < args.length; i++)
          args[i] = message(args[i] === 'input' ? 'Input' : args[i] === 'output' ? 'Output' : args[i], targetLocale);
      }
      return t(key, args, targetLocale);
    }
  }
  return value;
}

/** 未知伺服器訊息不直接呈現，避免把原始錯誤或敏感細節當作介面文案。 */
export function errorMessage(value?: string): string {
  if (value && /no longer waiting|closed|expired|cancelled/i.test(value)) return t('This run is closed.');
  if (value && /backend|fetch|NetworkError|50[0234]/i.test(value))
    return t('Could not reach the backend. Start the local backend or use demo data.');
  return t('Request failed. Please retry; your edits are kept.');
}

/** 翻譯可識別的後端警告；未知格式仍提供可操作的介面提示。 */
export function warningMessage(value: string): string {
  const translated = message(value);
  return translated !== value || patterns.some(({ pattern }) => pattern.test(value))
    ? translated
    : t('The spec has warnings. Review the diagram before building.');
}
