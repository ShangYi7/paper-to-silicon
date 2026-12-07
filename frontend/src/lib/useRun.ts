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
}

const initial: RunState = { phase: 'idle', stageAttempt: 1, visited: [], attempts: [], warnings: [] };

type Action =
  | { kind: 'start'; imageUrl: string; sourceLabel: string }
  | { kind: 'runId'; runId: string }
  | { kind: 'event'; event: RunEvent }
  | { kind: 'fail'; message: string }
  | { kind: 'reset' };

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
    case 'event': {
      const e = a.event;
      switch (e.type) {
        case 'stage':
          return {
            ...s,
            stage: e.stage,
            stageAttempt: e.attempt ?? s.stageAttempt,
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
        dispatch({
          kind: 'fail',
          message:
            err instanceof Error && /fetch|NetworkError|Failed/.test(err.message)
              ? 'Could not reach the backend at /api. Start it, or switch to demo data.'
              : String(err instanceof Error ? err.message : err),
        });
      }
    },
    [client],
  );

  const reset = useCallback(() => {
    unsub.current?.();
    dispatch({ kind: 'reset' });
  }, []);

  return { state, start, reset };
}
