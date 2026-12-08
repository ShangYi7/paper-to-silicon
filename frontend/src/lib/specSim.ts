// 在瀏覽器內直接模擬 DesignSpec（只給 mock mode 用）
// 讓 demo 不需要後端也能真的按按鈕互動。行為對齊 POST /api/runs/{id}/board：
//   - cycle 0 起從 reset_state 開始
//   - btn_events 中的 {cycle, btn} 代表該 button 在那一個 cycle 為 1（單一 cycle 脈衝）
//   - Moore：輸出由當前 state 決定；next state 由當前 cycle 的 inputs 決定
import type { BoardRequest, BoardResponse, DesignSpec } from '../types';
import { digitToSegments } from './segments';

/** 解析 Verilog 數字字面值：3'b100 / 4'd2 / 8'hFF / 5 */
export function parseVerilogNumber(text: string): number {
  const t = text.trim().replace(/_/g, '');
  const m = /^(\d+)?'([bdhoBDHO])([0-9a-fA-FxXzZ]+)$/.exec(t);
  if (m) {
    const radix = { b: 2, d: 10, h: 16, o: 8 }[m[2].toLowerCase() as 'b' | 'd' | 'h' | 'o'];
    const n = parseInt(m[3].replace(/[xXzZ]/g, '0'), radix);
    return Number.isNaN(n) ? 0 : n;
  }
  const n = Number(t);
  return Number.isNaN(n) ? 0 : n;
}

// ---- 簡易條件式 parser（recursive descent）----
type Env = Record<string, number>;

function tokenize(src: string): string[] {
  const re = /\s*(&&|\|\||==|!=|\d+'[bdhoBDHO][0-9a-fA-F_xXzZ]+|[A-Za-z_][A-Za-z0-9_]*(?:\[\d+\])?|\d+|[!~&|^()])/y;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  re.lastIndex = 0;
  while (re.lastIndex < src.length && (m = re.exec(src))) out.push(m[1]);
  return out;
}

export function evalCond(cond: string, env: Env): boolean {
  const c = cond.trim();
  if (c === '' || c === '1' || c.toLowerCase() === 'else' || c.toLowerCase() === 'always') return true;
  const toks = tokenize(c);
  let i = 0;
  const peek = () => toks[i];
  const next = () => toks[i++];

  const primary = (): number => {
    const t = next();
    if (t === undefined) return 0;
    if (t === '(') {
      const v = orExpr();
      next(); // ')'
      return v;
    }
    if (t === '!' || t === '~') return primary() ? 0 : 1;
    if (/^\d/.test(t)) return parseVerilogNumber(t);
    const bit = /^(\w+)\[(\d+)\]$/.exec(t);
    if (bit) return ((env[bit[1]] ?? 0) >> Number(bit[2])) & 1;
    return env[t] ?? 0;
  };
  const eqExpr = (): number => {
    let v = primary();
    while (peek() === '==' || peek() === '!=') {
      const op = next();
      const r = primary();
      v = op === '==' ? Number(v === r) : Number(v !== r);
    }
    return v;
  };
  const andExpr = (): number => {
    let v = eqExpr();
    while (peek() === '&' || peek() === '&&') {
      next();
      v = v && eqExpr() ? 1 : 0;
    }
    return v;
  };
  const xorExpr = (): number => {
    let v = andExpr();
    while (peek() === '^') {
      next();
      v = (v ? 1 : 0) ^ (andExpr() ? 1 : 0);
    }
    return v;
  };
  const orExpr = (): number => {
    let v = xorExpr();
    while (peek() === '|' || peek() === '||') {
      next();
      const r = xorExpr();
      v = v || r ? 1 : 0;
    }
    return v;
  };
  return Boolean(orExpr());
}

/** 解析 board_map 目標，例如 led[2:0] / led[7] / hex0 / btn[1] */
export function parsePin(pin: string): { bus: string; lo: number; hi: number } {
  const m = /^(\w+?)(?:\[(\d+)(?::(\d+))?\])?$/.exec(pin.trim());
  if (!m) return { bus: pin, lo: 0, hi: 0 };
  const bus = m[1];
  if (m[2] === undefined) return { bus, lo: 0, hi: bus === 'led' ? 7 : 6 };
  const a = Number(m[2]);
  const b = m[3] === undefined ? a : Number(m[3]);
  return { bus, lo: Math.min(a, b), hi: Math.max(a, b) };
}

export function simulateSpec(spec: DesignSpec, req: BoardRequest): BoardResponse & { state: string[] } {
  const res = { cycles: req.cycles, led: [] as number[], hex0: [] as number[], hex1: [] as number[], state: [] as string[] };
  const pressed = new Map<number, number>();
  for (const e of req.btn_events)
    for (let k = 0; k < (e.duration ?? 1); k++) pressed.set(e.cycle + k, (pressed.get(e.cycle + k) ?? 0) | (1 << e.btn));

  let state = spec.reset_state;
  for (let cyc = 0; cyc < req.cycles; cyc++) {
    const btn = pressed.get(cyc) ?? 0;
    // inputs：從 board_map 找出接到 btn 的訊號
    const env: Env = {};
    for (const p of spec.inputs) {
      const pin = spec.board_map[p.name];
      if (!pin) continue;
      const { bus, lo, hi } = parsePin(pin);
      if (bus !== 'btn') continue;
      env[p.name] = (btn >> lo) & ((1 << (hi - lo + 1)) - 1);
    }
    // outputs（Moore）
    let led = 0;
    let hex0 = 0;
    let hex1 = 0;
    const outs = spec.state_outputs[state] ?? {};
    for (const [name, raw] of Object.entries(outs)) {
      const pin = spec.board_map[name];
      if (!pin) continue;
      const v = parseVerilogNumber(raw);
      const { bus, lo, hi } = parsePin(pin);
      const mask = (1 << (hi - lo + 1)) - 1;
      if (bus === 'led') led |= (v & mask) << lo;
      else if (bus === 'hex0') hex0 = digitToSegments(v);
      else if (bus === 'hex1') hex1 = digitToSegments(v);
    }
    res.led.push(led);
    res.hex0.push(hex0);
    res.hex1.push(hex1);
    res.state.push(state);
    // next state：第一個成立的 transition 勝出（自迴圈也算）
    const hit = spec.transitions.find((t) => t.from === state && evalCond(t.cond, env));
    if (hit) state = hit.to;
  }
  return res;
}
