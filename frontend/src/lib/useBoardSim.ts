// 虛擬開發板的模擬狀態（邏輯與畫面分開）
//
// 為什麼這麼複雜：後端每次 POST /board 都要重跑 iverilog（約 1 秒），
// 直接等它會讓按鈕感覺很鈍。所以：
//   1. 按下去的瞬間，用瀏覽器內的 spec 模型（simulateSpec）先算出結果 → 畫面立刻反應（optimistic）
//   2. 200 ms 內的連續按鍵合併成一次 request（batch）
//   3. request 一次要 256 個 cycle 的未來，回應依 stimulus 快取（cache），播放時不用再等
//   4. 後端（RTL）回來後標成「已確認」；若和 spec 模型不同，標出第一個不一致的 cycle，不偷偷蓋掉
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BoardResponse, BtnEvent, DesignSpec } from '../types';
import type { RunClient } from './api';
import { parsePin, parseVerilogNumber, simulateSpec } from './specSim';
import { digitToSegments } from './segments';

export const HORIZON_STEP = 256;
export const MAX_CYCLES = 2048;
export const BATCH_MS = 200;
export const SPEEDS = [1, 2, 4, 8, 16] as const;

export const eventsKey = (evs: BtnEvent[]) => evs.map((e) => `${e.cycle}:${e.btn}:${e.duration ?? 1}`).join(',');

/** 找快取中「同一組 stimulus、長度足夠」的回應 */
export function lookupCache(cache: Map<string, BoardResponse>, evs: BtnEvent[], cycles: number): BoardResponse | undefined {
  const k = eventsKey(evs);
  let best: BoardResponse | undefined;
  for (const [key, val] of cache) {
    const [ek, c] = key.split('|');
    if (ek === k && Number(c) >= cycles && (!best || val.led.length < best.led.length)) best = val;
  }
  return best;
}

/** 第一個 led/hex 不一致的 cycle；完全一致回傳 undefined */
export function firstMismatch(a: BoardResponse, b: BoardResponse): number | undefined {
  const n = Math.min(a.led.length, b.led.length);
  for (let i = 0; i < n; i++) if (a.led[i] !== b.led[i] || a.hex0[i] !== b.hex0[i] || a.hex1[i] !== b.hex1[i]) return i;
  return undefined;
}

/** 新按鍵加入事件清單：同 cycle 同按鈕不重複；這個 cycle 之後的舊事件丟掉（使用者在改寫未來） */
export function addPress(events: BtnEvent[], cycle: number, btn: number): BtnEvent[] {
  if (events.some((e) => e.cycle === cycle && e.btn === btn)) return events;
  return [...events.filter((e) => e.cycle <= cycle), { cycle, btn }].sort((x, y) => x.cycle - y.cycle || x.btn - y.btn);
}

/** 每個 state 在板子上的樣子，用來從 led/hex 值反推目前 state */
export function stateSignatures(spec: DesignSpec) {
  return spec.states.map((s) => {
    let led = 0;
    let ledMask = 0;
    let hex0: number | undefined;
    let hex1: number | undefined;
    for (const [name, raw] of Object.entries(spec.state_outputs[s] ?? {})) {
      const pin = spec.board_map[name];
      if (!pin) continue;
      const { bus, lo, hi } = parsePin(pin);
      const v = parseVerilogNumber(raw);
      const mask = (1 << (hi - lo + 1)) - 1;
      if (bus === 'led') {
        led |= (v & mask) << lo;
        ledMask |= mask << lo;
      } else if (bus === 'hex0') hex0 = digitToSegments(v);
      else if (bus === 'hex1') hex1 = digitToSegments(v);
    }
    return { state: s, led, ledMask, hex0, hex1 };
  });
}

export type ConfirmStatus = 'idle' | 'pending' | 'confirmed' | 'mismatch' | 'error';

export function useBoardSim({ client, runId, spec, enabled }: { client: RunClient; runId: string; spec: DesignSpec; enabled: boolean }) {
  const [events, setEvents] = useState<BtnEvent[]>([]);
  const [horizon, setHorizon] = useState(HORIZON_STEP);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(4);
  const [confirmed, setConfirmed] = useState<{ key: string; resp: BoardResponse } | null>(null);
  const [error, setError] = useState<string>();
  const [inflight, setInflight] = useState(false);
  const cache = useRef(new Map<string, BoardResponse>());
  const seq = useRef(0);
  const timer = useRef<number>();

  // spec 模型：每次 events 改變立刻重算（幾千個 cycle 以內是微秒等級）
  const predicted = useMemo(() => simulateSpec(spec, { cycles: horizon, btn_events: events }), [spec, horizon, events]);
  const key = eventsKey(events);

  const request = useCallback(
    async (evs: BtnEvent[], cycles: number) => {
      const hit = lookupCache(cache.current, evs, cycles);
      if (hit) {
        setConfirmed({ key: eventsKey(evs), resp: hit });
        setError(undefined);
        return;
      }
      const my = ++seq.current;
      setInflight(true);
      try {
        const resp = await client.board(runId, { cycles, btn_events: evs });
        cache.current.set(`${eventsKey(evs)}|${cycles}`, resp);
        if (cache.current.size > 64) cache.current.delete(cache.current.keys().next().value as string);
        if (my === seq.current) {
          setConfirmed({ key: eventsKey(evs), resp });
          setError(undefined);
        }
      } catch (e) {
        if (my === seq.current) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (my === seq.current) setInflight(false);
      }
    },
    [client, runId],
  );

  // 一開板子就請後端先 compile（後端有快取），之後每次請求只跑 vvp。
  // warmup 失敗只記在 console：板子仍可用 spec 模型，真正的請求錯誤會顯示在狀態列。
  useEffect(() => {
    if (!enabled) return;
    client.warmup(runId).catch((e: unknown) => console.warn('board warmup failed', e));
  }, [enabled, client, runId]);

  // events / horizon 改變後 BATCH_MS 才送出，連按幾下只發一次
  useEffect(() => {
    if (!enabled) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => request(events, horizon), events.length ? BATCH_MS : 0);
    return () => window.clearTimeout(timer.current);
  }, [enabled, events, horizon, request]);

  // 播放：每 tick 前進一個 cycle；接近 horizon 時提早延長
  useEffect(() => {
    if (!enabled || !playing) return;
    const id = window.setInterval(() => setCursor((c) => Math.min(c + 1, MAX_CYCLES - 1)), 1000 / speed);
    return () => window.clearInterval(id);
  }, [enabled, playing, speed]);

  useEffect(() => {
    if (cursor >= horizon - 48 && horizon < MAX_CYCLES) setHorizon((h) => Math.min(MAX_CYCLES, h + HORIZON_STEP));
    if (cursor >= MAX_CYCLES - 1) setPlaying(false);
  }, [cursor, horizon]);

  const press = useCallback(
    (btn: number) => {
      if (!enabled) return;
      setEvents((evs) => addPress(evs, cursor, btn));
      setPlaying(true);
    },
    [enabled, cursor],
  );

  const reset = useCallback(() => {
    setEvents([]);
    setCursor(0);
    setHorizon(HORIZON_STEP);
    setPlaying(true);
  }, []);

  const step = useCallback(() => {
    setPlaying(false);
    setCursor((c) => Math.min(c + 1, MAX_CYCLES - 1));
  }, []);

  // 顯示值：已確認的 RTL 結果優先，沒有就用 spec 模型
  const live = confirmed && confirmed.key === key ? confirmed.resp : undefined;
  const mismatchAt = live ? firstMismatch(live, predicted) : undefined;
  const c = Math.min(cursor, horizon - 1);
  const useLive = live && c < live.led.length;
  const led = (useLive ? live.led[c] : predicted.led[c]) ?? 0;
  const hex0 = (useLive ? live.hex0[c] : predicted.hex0[c]) ?? 0;
  const hex1 = (useLive ? live.hex1[c] : predicted.hex1[c]) ?? 0;

  // 這次回應實際比對過的 cycle 數（快取可能回傳比 horizon 更長的結果，只算畫面上看得到的部分）
  const checkedCycles = live ? Math.min(live.led.length, horizon) : 0;

  let status: ConfirmStatus = 'idle';
  if (error) status = 'error';
  else if (!live) status = 'pending';
  else if (mismatchAt !== undefined) status = 'mismatch';
  else status = 'confirmed';

  const sigs = useMemo(() => stateSignatures(spec), [spec]);
  const state = useMemo(() => {
    const m = sigs.filter((s) => (led & s.ledMask) === s.led && (s.hex0 === undefined || s.hex0 === hex0) && (s.hex1 === undefined || s.hex1 === hex1));
    if (m.length === 1) return m[0].state;
    // 輸出無法唯一對應時，只有在 RTL 與 spec 模型一致的情況下才借用模型的 state
    return mismatchAt === undefined || c < mismatchAt ? predicted.state[c] : undefined;
  }, [sigs, led, hex0, hex1, mismatchAt, c, predicted]);

  // 已被某次 RTL 回應涵蓋的按鍵（用在 stimulus 清單上標「已確認」）
  const confirmedSet = new Set(confirmed ? confirmed.key.split(',') : []);
  const confirmedEvents = events.filter((e) => confirmedSet.has(eventsKey([e])));

  return {
    events,
    confirmedEvents,
    cursor: c,
    setCursor: (v: number) => {
      setPlaying(false);
      setCursor(Math.max(0, Math.min(v, horizon - 1)));
    },
    horizon,
    checkedCycles,
    playing,
    setPlaying,
    speed,
    setSpeed,
    press,
    reset,
    step,
    led,
    hex0,
    hex1,
    state,
    status,
    mismatchAt,
    inflight,
    error,
    retry: () => request(events, horizon),
  };
}

export type BoardSim = ReturnType<typeof useBoardSim>;
