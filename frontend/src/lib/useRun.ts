// Run 狀態：把 SSE 事件 reduce 成 UI 需要的狀態
import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { AttemptEvent, DesignSpec, RunEvent, StageName } from '../types';
import type { RunClient } from './api';
import type { ExampleId } from '../examples';

export interface RunState {
  /** confirm = vision 讀完，等使用者確認 spec */
  phase: 'idle' | 'running' | 'confirm' | 'done' | 'error';
  runId?: string;
  imageUrl?: string;
  sourceLabel?: string;
  stage?: StageName;
  stageAttempt: number;
  /** 已經走過的 stage（用來點亮 pipeline rail） */
  visited: StageName[];
  spec?: DesignSpec;
  /** 模型讀到的 spec（確認步驟的起點） */
  visionSpec?: DesignSpec;
  /** demo 資料的來源說明 */
  confirmNote?: string;
  /** 確認期限（epoch ms），過了後端會關掉這個 run */
  confirmDeadline?: number;
  /** 使用者確認時有沒有改過 spec */
  edited?: boolean;
  /** SSE 斷線、瀏覽器正在重連 */
  reconnecting?: boolean;
  warnings: string[];
  attempts: AttemptEvent[];
  passed?: boolean;
  error?: string;
  startedAt?: number;
  finishedAt?: number;
  /** 每個 stage 事件抵達的時間，用來算各階段耗時（pipeline strip） */
  stageLog: { stage: StageName; attempt: number; at: number }[];
}

const initial: RunState = { phase: 'idle', stageAttempt: 1, visited: [], attempts: [], warnings: [], stageLog: [] };

type Action =
  | { kind: 'start'; imageUrl: string; sourceLabel: string }
  | { kind: 'runId'; runId: string }
  | { kind: 'event'; event: RunEvent }
  | { kind: 'fail'; message: string }
  | { kind: 'reset' }
  | { kind: 'restore'; snapshot: RunState };

function reducer(s: RunState, a: Action): RunState {
  switch (a.kind) {
    case 'start':
      return { ...initial, phase: 'running', imageUrl: a.imageUrl, sourceLabel: a.sourceLabel, startedAt: Date.now() };
    case 'runId':
      return { ...s, runId: a.runId };
    case 'fail':
      return { ...s, phase: 'error', error: a.message, finishedAt: Date.now() };
    case 'reset':
      return initial;
    case 'restore':
      return a.snapshot;
    case 'event': {
      const e = a.event;
      switch (e.type) {
        case 'stage':
          return {
            ...s,
            stage: e.stage,
            stageAttempt: e.attempt ?? s.stageAttempt,
            stageLog: [...s.stageLog, { stage: e.stage, attempt: e.attempt ?? s.stageAttempt, at: Date.now() }],
            visited: s.visited.includes(e.stage) ? s.visited : [...s.visited, e.stage],
          };
        case 'spec':
          return { ...s, spec: e.spec, warnings: e.warnings ?? [] };
        case 'awaiting_confirm':
          return {
            ...s,
            phase: 'confirm',
            stage: 'confirm',
            visionSpec: e.spec,
            confirmNote: e.note,
            warnings: e.warnings ?? [],
            confirmDeadline: e.deadline ? e.deadline * 1000 : e.timeout_s ? Date.now() + e.timeout_s * 1000 : undefined,
            stageLog: [...s.stageLog, { stage: 'confirm', attempt: 0, at: Date.now() }],
            visited: s.visited.includes('confirm') ? s.visited : [...s.visited, 'confirm'],
          };
        case 'confirmed':
          return { ...s, phase: 'running', edited: e.edited };
        case 'connection':
          return { ...s, reconnecting: e.status === 'reconnecting' };
        case 'attempt':
          return { ...s, attempts: [...s.attempts.filter((x) => x.attempt !== e.attempt), e] };
        case 'done':
          return { ...s, phase: 'done', stage: 'done', passed: e.passed, finishedAt: Date.now(), visited: [...new Set([...s.visited, 'done' as const])] };
        case 'error':
          return { ...s, phase: 'error', error: e.message, stage: e.stage ?? s.stage, finishedAt: Date.now(), reconnecting: false };
      }
    }
  }
  return s;
}

/** 網址上的 ?run=<id>（重新整理後 App 會用它接回 run） */
function setRunParam(runId: string | null) {
  try {
    const u = new URL(window.location.href);
    if (runId) u.searchParams.set('run', runId);
    else u.searchParams.delete('run');
    u.searchParams.delete('example');
    window.history.replaceState(null, '', u.pathname + u.search);
  } catch {
    /* 沙箱環境可能不允許改網址，不影響功能 */
  }
}

export function useRun(client: RunClient) {
  const [state, dispatch] = useReducer(reducer, initial);
  const unsub = useRef<(() => void) | null>(null);
  // 每次 start/attach/reset 加一；等 POST 回來時若已經不是最新的一次，就丟掉（避免兩個 run 的事件混在同一個畫面）
  const generation = useRef(0);

  useEffect(() => () => unsub.current?.(), []);

  const start = useCallback(
    async (input: { file?: File; exampleId?: ExampleId; imageUrl: string; label: string }) => {
      unsub.current?.();
      unsub.current = null;
      const gen = ++generation.current;
      dispatch({ kind: 'start', imageUrl: input.imageUrl, sourceLabel: input.label });
      try {
        const runId = await client.startRun({ file: input.file, exampleId: input.exampleId });
        if (gen !== generation.current) {
          void client.cancel(runId); // 使用者已經換到別的 run
          return;
        }
        dispatch({ kind: 'runId', runId });
        if (client.mode === 'live') setRunParam(runId);
        unsub.current = client.subscribe(runId, (event) => dispatch({ kind: 'event', event }));
      } catch (err) {
        const msg = String(err instanceof Error ? err.message : err);
        // fetch 失敗或 dev proxy 連不到後端（回 5xx 且沒有內容）都當作「後端沒開」
        const unreachable = /fetch|NetworkError|Failed/.test(msg) || /^50[0234] [^:]*$/.test(msg);
        if (gen !== generation.current) return;
        dispatch({
          kind: 'fail',
          message: unreachable
            ? `Could not reach the backend (${msg}). Start it with "uvicorn backend.app:app --port 8000", or switch to demo data.`
            : msg,
        });
      }
    },
    [client],
  );

  /** 接上一個已存在的 run（後端會從磁碟重播事件），用於 ?run=<id> */
  const attach = useCallback(
    (runId: string, imageUrl: string, label: string) => {
      unsub.current?.();
      generation.current++;
      dispatch({ kind: 'start', imageUrl, sourceLabel: label });
      dispatch({ kind: 'runId', runId });
      unsub.current = client.subscribe(runId, (event) => dispatch({ kind: 'event', event }));
    },
    [client],
  );

  const reset = useCallback(() => {
    unsub.current?.();
    unsub.current = null;
    generation.current++;
    setRunParam(null);
    dispatch({ kind: 'reset' });
  }, []);

  /** 重新打開本次 session 已完成的 run（快照） */
  const restore = useCallback((snapshot: RunState) => {
    unsub.current?.();
    unsub.current = null;
    generation.current++;
    dispatch({ kind: 'restore', snapshot });
  }, []);

  return { state, start, attach, reset, restore };
}
