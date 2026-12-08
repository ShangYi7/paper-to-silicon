// 從 SSE 事件算出畫面上要講的「事實」：每次嘗試的一句話摘要、testbench 檢查數、標題下的 finding。
// 全部從資料推導，不寫死文案。
import { diffLines } from 'diff';
import { t } from '../i18n';
import type { MessageKey } from '../i18n/messages';
import type { AttemptEvent } from '../types';
import type { RunState } from './useRun';

export type AttemptKind = 'compile' | 'sim' | 'timeout' | 'pass';

/** 從 log 中抓出最重要的一行，當作嘗試的摘要 */
export function attemptHeadline(a: AttemptEvent): { kind: AttemptKind; text: string } {
  if (a.passed) {
    const pass = a.sim_log.split('\n').find((l) => /PASS/.test(l));
    return { kind: 'pass', text: pass ? pass.trim() : 'Testbench printed PASS' };
  }
  if (a.failure_stage === 'timeout') return { kind: 'timeout', text: 'Simulation ran past the time limit' };
  const compileLines = a.compile_log.split('\n').filter((l) => /error|syntax/i.test(l));
  if (compileLines.length || a.failure_stage === 'compile')
    return { kind: 'compile', text: (compileLines[0] ?? a.compile_log.split('\n')[0] ?? 'Compile failed').trim() };
  const simLines = a.sim_log.split('\n');
  // 後端會印「FAIL 13 of 31 checks mismatched」這種總結行，優先用它
  const fail = simLines.find((l) => /FAIL \d+ of \d+/.test(l)) ?? simLines.find((l) => /FAIL/.test(l));
  return { kind: 'sim', text: (fail ?? simLines.filter(Boolean).pop() ?? 'Testbench did not print PASS').trim() };
}

export const KIND_LABEL: Record<AttemptKind, MessageKey> = {
  pass: 'Passed',
  compile: "Didn't compile",
  sim: 'Test failed',
  timeout: 'Timed out',
};

/** 日誌原文留在技術輸出頁籤；摘要使用可翻譯的檢查數與狀態。 */
export function attemptSummary(attempt: AttemptEvent): string {
  const checks = checkCounts(attempt);
  if (checks)
    return attempt.passed
      ? t('All {0} checks passed', [checks.total])
      : t('{0} of {1} checks failed', [checks.total - checks.passed, checks.total]);
  const kind = attemptHeadline(attempt).kind;
  return t(
    kind === 'pass'
      ? 'Testbench printed PASS'
      : kind === 'compile'
        ? 'Compile failed'
        : kind === 'timeout'
          ? 'Simulation ran past the time limit'
          : 'Testbench did not print PASS',
  );
}

/** testbench 檢查數：「PASS all 31 checks」或「FAIL 13 of 31 checks」；抓不到回傳 undefined */
export function checkCounts(a: AttemptEvent): { passed: number; total: number } | undefined {
  const all = a.sim_log.match(/PASS all (\d+) checks?/);
  if (all) return { passed: Number(all[1]), total: Number(all[1]) };
  const some = a.sim_log.match(/FAIL (\d+) of (\d+) checks?/);
  if (some) return { passed: Number(some[2]) - Number(some[1]), total: Number(some[2]) };
  return undefined;
}

/** 兩次嘗試之間改動的行 */
export function changedLines(before: string, after: string): { removed: string[]; added: string[] } {
  const removed: string[] = [];
  const added: string[] = [];
  for (const p of diffLines(before, after)) {
    const ls = p.value.replace(/\n$/, '').split('\n');
    if (p.removed) removed.push(...ls);
    else if (p.added) added.push(...ls);
  }
  return { removed, added };
}

/** log 行可能自己就以句號結尾，接句子前拿掉，避免「assignment..」 */
export interface Finding {
  text: string;
  /** 最後一次修正只改了一行時：改之前與之後的那行（畫面用等寬字顯示） */
  change?: { from: string; to: string };
}

/** 標題下的一句 finding：結果加上模型改了什麼 */
export function runFinding(run: RunState): Finding {
  const sorted = [...run.attempts].sort((x, y) => x.attempt - y.attempt);
  const n = sorted.length;
  if (run.phase === 'done' && run.passed && n > 1) {
    const { removed, added } = changedLines(sorted[n - 2].verilog, sorted[n - 1].verilog);
    if (removed.length === 1 && added.length === 1) {
      return {
        text: t('Passed on attempt {0}. The last fix changed one line:', [n]),
        change: { from: removed[0].trim(), to: added[0].trim() },
      };
    }
  }
  return { text: findingText(run) };
}

function findingText(run: RunState): string {
  const sorted = [...run.attempts].sort((x, y) => x.attempt - y.attempt);
  const n = sorted.length;
  if (run.phase === 'error') return t('The run stopped.');
  if (run.phase === 'confirm' && run.visionSpec) {
    const v = run.visionSpec;
    return t('Read {0} states and {1} transitions. Check them against your drawing before any code is written.', [
      v.states.length,
      v.transitions.length,
    ]);
  }
  if (run.phase === 'running') {
    if (!run.spec && run.visionSpec) return t('Spec confirmed. Waiting for the code model.');
    if (!run.spec) return t('Reading the sketch into states and transitions.');
    if (n === 0)
      return t('Read {0} states and {1} transitions. Writing Verilog and a testbench.', [
        run.spec.states.length,
        run.spec.transitions.length,
      ]);
    const last = sorted[n - 1];
    // 最後一次已經 PASS、done 事件還沒到的空檔：不能寫「Repairing」
    if (last.passed) return t('Attempt {0} passed. Finishing up.', [last.attempt]);
    return t('Attempt {0} failed. Repairing.', [last.attempt]);
  }
  if (run.phase !== 'done' || n === 0) return '';
  const last = sorted[n - 1];
  if (!run.passed) return t('No attempt passed after {0}.', [n]);
  if (n === 1) return t('Passed the testbench on the first attempt.');
  const prev = sorted[n - 2];
  const { removed, added } = changedLines(prev.verilog, last.verilog);
  return t('Passed on attempt {0}. The last fix changed {1} lines of design.v.', [n, Math.max(removed.length, added.length)]);
}

/** 每個 pipeline stage 花的時間（秒），由 stage 事件抵達時間相減 */
export function stageDurations(run: RunState): Partial<Record<string, number>> {
  const out: Partial<Record<string, number>> = {};
  const log = run.stageLog;
  for (let i = 0; i < log.length; i++) {
    const end = log[i + 1]?.at ?? (run.phase === 'running' ? undefined : run.finishedAt);
    if (end === undefined) continue;
    out[log[i].stage] = (out[log[i].stage] ?? 0) + (end - log[i].at) / 1000;
  }
  return out;
}
