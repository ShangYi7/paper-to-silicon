import { describe, expect, it } from 'vitest';
import { bestCircularOrder, layoutFsm } from './fsmLayout';
import { addPress, eventsKey, firstMismatch, lookupCache } from './useBoardSim';
import { evalCond, simulateSpec } from './specSim';
import { seqSpec } from '../mock/seqDetector';
import type { BoardResponse, DesignSpec } from '../types';
import sharedSpec from '../../../shared/fixtures/traffic_light_scripted/spec.json';
import sharedReq from '../../../shared/fixtures/traffic_light_scripted/board_request.json';
import sharedResp from '../../../shared/fixtures/traffic_light_scripted/board_response.json';

describe('fsm layout', () => {
  it('draws the 101 detector without crossing edges', () => {
    expect(layoutFsm(seqSpec).crossings).toBe(0);
  });

  it('keeps the reset state first', () => {
    const { order } = bestCircularOrder(['A', 'B', 'C', 'D'], 'C', [
      ['A', 'B'],
      ['C', 'D'],
    ]);
    expect(order[0]).toBe('C');
  });

  it('finds a crossing-free order for a 6-cycle with chords that admit one', () => {
    // 6 個狀態的環 + 兩條不交叉的弦，順序打亂後仍應找到 0 交叉
    const states = ['S0', 'S3', 'S1', 'S4', 'S2', 'S5'];
    const pairs: [string, string][] = [
      ['S0', 'S1'],
      ['S1', 'S2'],
      ['S2', 'S3'],
      ['S3', 'S4'],
      ['S4', 'S5'],
      ['S5', 'S0'],
      ['S0', 'S2'],
      ['S3', 'S5'],
    ];
    expect(bestCircularOrder(states, 'S0', pairs).crossings).toBe(0);
  });

  it('places every state and edge inside the view box', () => {
    const l = layoutFsm(seqSpec);
    for (const n of l.nodes) {
      expect(n.x - l.radius).toBeGreaterThanOrEqual(0);
      expect(n.y + l.radius).toBeLessThanOrEqual(l.height);
    }
    expect(l.edges).toHaveLength(8);
  });
});

describe('spec model matches the recorded RTL run', () => {
  it('reproduces shared/fixtures/traffic_light_scripted/board_response.json, duration included', () => {
    const got = simulateSpec(sharedSpec as DesignSpec, sharedReq);
    expect(got.led).toEqual(sharedResp.led);
    expect(got.hex0).toEqual(sharedResp.hex0);
  });

  it('evaluates conditions with !, &, |', () => {
    expect(evalCond('go & !ped', { go: 1, ped: 0 })).toBe(true);
    expect(evalCond('go & !ped', { go: 1, ped: 1 })).toBe(false);
    expect(evalCond('a | b', { a: 0, b: 1 })).toBe(true);
    expect(evalCond('1', {})).toBe(true);
  });
});

describe('board batching helpers', () => {
  it('drops duplicate presses and rewrites the future', () => {
    let evs = addPress([], 5, 0);
    evs = addPress(evs, 5, 0);
    expect(evs).toHaveLength(1);
    evs = addPress(evs, 20, 1);
    evs = addPress(evs, 10, 2); // 回到 cycle 10 按 → cycle 20 的事件作廢
    expect(evs.map((e) => e.cycle)).toEqual([5, 10]);
  });

  it('reuses a longer cached response for a shorter request', () => {
    const cache = new Map<string, BoardResponse>();
    const evs = [{ cycle: 3, btn: 0 }];
    const resp = { cycles: 512, led: [], hex0: [], hex1: [] };
    cache.set(`${eventsKey(evs)}|512`, resp);
    expect(lookupCache(cache, evs, 256)).toBe(resp);
    expect(lookupCache(cache, evs, 1024)).toBeUndefined();
    expect(lookupCache(cache, [], 256)).toBeUndefined();
  });

  it('reports the first cycle where RTL and the spec model disagree', () => {
    const a = { cycles: 3, led: [4, 1, 2], hex0: [0, 0, 0], hex1: [0, 0, 0] };
    const b = { cycles: 3, led: [4, 1, 4], hex0: [0, 0, 0], hex1: [0, 0, 0] };
    expect(firstMismatch(a, b)).toBe(2);
    expect(firstMismatch(a, a)).toBeUndefined();
  });
});

// ---------- runFacts / verilogTokens ----------
import { attemptHeadline, checkCounts, runFinding } from './runFacts';
import { tokenizeLine } from './verilogTokens';
import sharedEventsForFacts from '../../../shared/fixtures/traffic_light_scripted/events.json';
import type { AttemptEvent, RunEvent } from '../types';
import type { RunState } from './useRun';

const recordedAttempts = (sharedEventsForFacts as RunEvent[]).filter((e): e is AttemptEvent => e.type === 'attempt');

describe('runFacts', () => {
  it('parses testbench check counts from the recorded sim logs', () => {
    expect(checkCounts(recordedAttempts[0])).toEqual({ passed: 18, total: 31 });
    expect(checkCounts(recordedAttempts[1])).toEqual({ passed: 31, total: 31 });
  });
  it('summarises a failing attempt with the FAIL summary line', () => {
    expect(attemptHeadline(recordedAttempts[0])).toEqual({ kind: 'sim', text: 'FAIL 13 of 31 checks mismatched' });
  });
  it('states the one-line fix in the finding', () => {
    const run = {
      phase: 'done',
      passed: true,
      attempts: recordedAttempts,
      visited: [],
      warnings: [],
      stageLog: [],
      stageAttempt: 2,
    } as RunState;
    const f = runFinding(run);
    expect(f.text).toBe('Passed on attempt 2. The last fix changed one line:');
    expect(f.change).toEqual({ from: 'YELLOW: next_state = GREEN;', to: 'YELLOW: next_state = RED;' });
  });
  it('does not say "Repairing" once the last attempt passed but done has not arrived', () => {
    const run = {
      phase: 'running',
      spec: sharedSpec as DesignSpec,
      attempts: recordedAttempts,
      visited: [],
      warnings: [],
      stageLog: [],
      stageAttempt: 2,
    } as RunState;
    const t = runFinding(run).text;
    expect(t).toBe('Attempt 2 passed. Finishing up.');
  });
  it('原始編譯錯誤只保留在技術日誌，摘要使用介面訊息', () => {
    const failed = {
      ...recordedAttempts[0],
      passed: false,
      failure_stage: 'compile',
      compile_log: 'design.v:12: error: bad continuous assignment.\n',
      sim_log: '',
    } as AttemptEvent;
    const run = {
      phase: 'running',
      spec: sharedSpec as DesignSpec,
      attempts: [failed],
      visited: [],
      warnings: [],
      stageLog: [],
      stageAttempt: 1,
    } as RunState;
    expect(runFinding(run).text).toBe('Attempt 1 failed. Repairing.');
  });
  it('reports a stopped run without a change', () => {
    const run = { phase: 'error', error: 'boom', attempts: [], visited: [], warnings: [], stageLog: [], stageAttempt: 1 } as RunState;
    expect(runFinding(run)).toEqual({ text: 'The run stopped.' });
  });
});

describe('tokenizeLine', () => {
  it('splits keywords, sized numbers, comments and identifiers', () => {
    const toks = tokenizeLine("always @(posedge clk) state <= 3'b100; // reset");
    expect(toks.filter((t) => t.k === 'kw').map((t) => t.t)).toEqual(['always', 'posedge']);
    expect(toks.find((t) => t.k === 'num')?.t).toBe("3'b100");
    expect(toks[toks.length - 1]).toEqual({ k: 'com', t: '// reset' });
    expect(toks.map((t) => t.t).join('')).toBe("always @(posedge clk) state <= 3'b100; // reset");
  });
});
