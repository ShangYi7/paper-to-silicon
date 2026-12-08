import { describe, expect, it } from 'vitest';
import eventsJson from '../../../shared/fixtures/real_repair/events.json';
import specJson from '../../../shared/fixtures/real_repair/spec.json';
import requestJson from '../../../shared/fixtures/real_repair/board_request.json';
import responseJson from '../../../shared/fixtures/real_repair/board_response.json';
import type { DesignSpec, RunEvent } from '../types';
import { attemptHeadline, changedLines, checkCounts } from './runFacts';
import { simulateSpec } from './specSim';

describe('真實修復錄製的既有消費路徑', () => {
  it('時間軸辨識出首輪模擬失敗與第二輪通過，以及兩行狀態編碼修復', () => {
    const events = eventsJson as RunEvent[];
    const attempts = events.filter((event) => event.type === 'attempt');
    expect(attempts).toHaveLength(2);
    expect(attemptHeadline(attempts[0])).toEqual({ kind: 'sim', text: 'FAIL 13 of 58 checks mismatched' });
    expect(checkCounts(attempts[0])).toEqual({ passed: 45, total: 58 });
    expect(attemptHeadline(attempts[1])).toEqual({ kind: 'pass', text: 'PASS all 58 checks' });
    expect(checkCounts(attempts[1])).toEqual({ passed: 58, total: 58 });
    const changes = changedLines(attempts[0].verilog, attempts[1].verilog);
    expect(changes.removed).toHaveLength(2);
    expect(changes.added).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({ type: 'done', passed: true, attempts: 2 });
  });

  it('瀏覽器板子模型與真實 RTL 的解鎖、警報與保持狀態逐拍一致', () => {
    const board = simulateSpec(specJson as DesignSpec, requestJson);
    expect(board.cycles).toBe(responseJson.cycles);
    expect(board.led).toEqual(responseJson.led);
    expect(board.hex0).toEqual(responseJson.hex0);
    expect(board.hex1).toEqual(responseJson.hex1);
    expect(board.led).toContain(1);
    expect(board.led).toContain(2);
  });
});
