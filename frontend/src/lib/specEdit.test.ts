// 確認步驟的編輯動作與即時驗證
import { describe, expect, it } from 'vitest';
import tlJson from '../../../shared/fixtures/traffic_light_scripted/spec.json';
import { trafficLightMisread } from '../examples';
import type { DesignSpec } from '../types';
import {
  addEdge,
  addPort,
  checkCond,
  deleteState,
  flipEdge,
  hasErrors,
  pairCond,
  renameState,
  sameBehaviour,
  setEdgeCond,
  validateSpec,
} from './specEdit';

const truth = tlJson as DesignSpec;

describe('specEdit', () => {
  it('一次反轉就把讀反的箭頭修好，修好後與正確 spec 行為相同', () => {
    const issues = validateSpec(trafficLightMisread);
    expect(issues.map((i) => i.level)).toEqual(['warning']);
    expect(issues[0].message).toContain('YELLOW');
    expect(sameBehaviour(trafficLightMisread, truth)).toBe(false);

    const fixed = flipEdge(trafficLightMisread, 'YELLOW', 'GREEN');
    expect(validateSpec(fixed)).toEqual([]);
    expect(sameBehaviour(fixed, truth)).toBe(true);
    expect(flipEdge(fixed, 'GREEN', 'YELLOW')).toEqual(trafficLightMisread); // 再點一次就回去
  });

  it('未知 signal 是錯誤，並提供「新增 input」的快速修正', () => {
    const bad = setEdgeCond(truth, 'RED', 'GREEN', 'go && walk');
    const issues = validateSpec(bad);
    expect(hasErrors(issues)).toBe(true);
    const err = issues.find((i) => i.level === 'error')!;
    expect(err.target).toEqual({ kind: 'edge', from: 'RED', to: 'GREEN' });
    expect(err.message).toContain('walk');
    expect(err.fix?.label).toBe('Add input walk');
    expect(validateSpec(err.fix!.apply(bad))).toEqual([]);
  });

  it('條件語法對齊後端：比較、位元選取、文字運算子都接受，殘缺的式子拒絕', () => {
    const widths = { key: 2, go: 1 };
    expect(checkCond("key == 2'b10 && !go", widths)).toBeNull();
    expect(checkCond('key[1] or go', widths)).toBeNull();
    expect(checkCond('else', widths)).toBeNull();
    expect(checkCond('go &&', widths)).toMatch(/ends too early/);
    expect(checkCond('(go', widths)).toMatch(/Expected/);
    expect(checkCond('go $ 1', widths)).toMatch(/Unexpected character/);
  });

  it('重複名稱、保留字、input 與 output 撞名都會被擋下', () => {
    const dup = { ...truth, states: [...truth.states, 'red'] };
    expect(validateSpec(dup).some((i) => i.level === 'error' && i.message.includes('Two states'))).toBe(true);
    const reserved = renameState(truth, 'YELLOW', 'module');
    expect(validateSpec(reserved).some((i) => i.message.includes('reserved'))).toBe(true);
    const clash = addPort(truth, 'outputs', 'go');
    expect(validateSpec(clash).some((i) => i.target.kind === 'port')).toBe(true);
  });

  it('空 spec 與超大 spec 都有清楚的錯誤', () => {
    const empty = truth.states.reduce((s, name) => deleteState(s, name), truth);
    expect(empty.states).toEqual([]);
    expect(empty.transitions).toEqual([]);
    expect(validateSpec(empty)[0].message).toMatch(/no states/);

    const states = Array.from({ length: 40 }, (_, i) => `S${i}`);
    const huge: DesignSpec = {
      ...truth,
      states,
      reset_state: 'S0',
      state_outputs: {},
      transitions: states.map((s, i) => ({ from: s, to: states[(i + 1) % states.length], cond: 'go' })),
    };
    expect(validateSpec(huge).some((i) => i.message.includes('Too many states'))).toBe(true);
  });

  it('改名會一併更新 reset、箭頭與輸出；刪掉 reset state 會換一個', () => {
    const r = renameState(truth, 'RED', 'STOP');
    expect(r.reset_state).toBe('STOP');
    expect(r.transitions.some((t) => t.from === 'STOP')).toBe(true);
    expect(r.state_outputs.STOP).toEqual(truth.state_outputs.RED);
    expect(deleteState(truth, 'RED').reset_state).toBe('GREEN');
  });

  it('同一對 state 的多條 transition 當成一條箭頭編輯', () => {
    const two = { ...truth, transitions: [...truth.transitions, { from: 'RED', to: 'GREEN', cond: 'ped' }] };
    expect(pairCond(two, 'RED', 'GREEN')).toBe('(go) || (ped)');
    const one = setEdgeCond(two, 'RED', 'GREEN', 'go | ped');
    expect(one.transitions.filter((t) => t.from === 'RED')).toEqual([{ from: 'RED', to: 'GREEN', cond: 'go | ped' }]);
    expect(addEdge(one, 'RED', 'GREEN')).toBe(one); // 已存在就不重複加
  });
});
