// Run 狀態：把 SSE 事件 reduce 成 UI 需要的狀態
import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { AttemptEvent, DesignSpec, RunEvent, StageName } from '../types';
import type { RunClient } from './api';
import type { ExampleId } from '../examples';

export interface RunState {
  phase: 'idle' | 'running' | 'done' | 'error';
  runId?: string;
  imageUrl?: string;
  sourceLabel?: string;
  stage?: StageName;
  stageAttempt: number;
  /** 已經走過的 stage（用來點亮 pipeline rail） */
  visited: StageName[];
  spec?: DesignSpec;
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
        case 'attempt':
          return { ...s, attempts: [...s.attempts.filter((x) => x.attempt !== e.attempt), e] };
        case 'done':
          return { ...s, phase: 'done', stage: 'done', passed: e.passed, finishedAt: Date.now(), visited: [...new Set([...s.visited, 'done' as const])] };
        case 'error':
          return { ...s, phase: 'error', error: e.message, stage: e.stage ?? s.stage, finishedAt: Date.now() };
      }
    }
  }
  return s;
}

export function useRun(client: RunClient) {
  const [state, dispatch] = useReducer(reducer, initial);
  const unsub = useRef<(() => void) | null>(null);

  useEffect(() => () => unsub.current?.(), []);

  const start = useCallback(
    async (input: { file?: File; exampleId?: ExampleId; imageUrl: string; label: string }) => {
      unsub.current?.();
      dispatch({ kind: 'start', imageUrl: input.imageUrl, sourceLabel: input.label });
      try {
        const runId = await client.startRun({ file: input.file, exampleId: input.exampleId });
        dispatch({ kind: 'runId', runId });
        unsub.current = client.subscribe(runId, (event) => dispatch({ kind: 'event', event }));
      } catch (err) {
        const msg = String(err instanceof Error ? err.message : err);
        // fetch 失敗或 dev proxy 連不到後端（回 5xx 且沒有內容）都當作「後端沒開」
        const unreachable = /fetch|NetworkError|Failed/.test(msg) || /^50[0234] [^:]*$/.test(msg);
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
      dispatch({ kind: 'start', imageUrl, sourceLabel: label });
      dispatch({ kind: 'runId', runId });
      unsub.current = client.subscribe(runId, (event) => dispatch({ kind: 'event', event }));
    },
    [client],
  );

  const reset = useCallback(() => {
    unsub.current?.();
    dispatch({ kind: 'reset' });
  }, []);

  /** 重新打開本次 session 已完成的 run（快照） */
  const restore = useCallback((snapshot: RunState) => {
    unsub.current?.();
    dispatch({ kind: 'restore', snapshot });
  }, []);

  return { state, start, attach, reset, restore };
}
