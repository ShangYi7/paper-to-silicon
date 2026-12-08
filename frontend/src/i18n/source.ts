import { EXAMPLES } from '../examples';
import type { RunState } from '../lib/useRun';
import { message } from './index';

/** 只有內建圖片的內建名稱需要翻譯；上傳檔名與使用者的模組名稱保持原文。 */
export function displaySource(run: Pick<RunState, 'imageUrl' | 'sourceLabel'>): string | undefined {
  const example = Object.values(EXAMPLES).find((item) => item.image === run.imageUrl && item.title === run.sourceLabel);
  return example ? message(example.title) : run.sourceLabel;
}
