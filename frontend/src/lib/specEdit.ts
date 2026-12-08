// 確認畫面的 spec 編輯：純函式（不改原物件），加上即時驗證。
// 驗證規則與 backend/confirm.py 的 validate_user_spec() 一致；後端是最後把關，這裡負責即時提示。
import type { DesignSpec, Port, Transition } from '../types';
import { evalCond } from './specSim';

export const LIMITS = { states: 32, transitions: 128, name: 32, cond: 200, inputBits: 10 } as const;

const RESERVED = new Set([
  'clk', 'rst_n', 'module', 'input', 'output', 'reg', 'wire', 'begin', 'end', 'case',
  'if', 'else', 'always', 'assign', 'default', 'state', 'next_state', 'logic', 'for',
]);
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ALWAYS = new Set(['', '1', 'else', 'always', 'otherwise', 'default', 'true', '-', "1'b1"]);
const WORD_OPS: Record<string, string> = { and: '&&', or: '||', not: '!', true: '1', false: '0' };

// ---------------- 編輯動作 ----------------
// 每個動作回傳新的 spec；「一條箭頭」= 同一對 (from, to) 的所有 transition（畫面上合成一條）。

const samePair = (t: Transition, from: string, to: string) => t.from === from && t.to === to;

/** 把同一對 from→to 的 transition 換成一條（放在第一條原本的位置，保留 first-match 的相對順序） */
function replacePair(spec: DesignSpec, from: string, to: string, next: Transition | null): DesignSpec {
  const out: Transition[] = [];
  let placed = false;
  for (const t of spec.transitions) {
    if (!samePair(t, from, to)) out.push(t);
    else if (!placed && next) {
      out.push(next);
      placed = true;
    }
  }
  return { ...spec, transitions: out };
}

export function pairCond(spec: DesignSpec, from: string, to: string): string {
  const conds = spec.transitions.filter((t) => samePair(t, from, to)).map((t) => t.cond.trim() || '1');
  if (conds.length <= 1) return conds[0] ?? '1';
  return conds.map((c) => `(${c})`).join(' || ');
}

export function flipEdge(spec: DesignSpec, from: string, to: string): DesignSpec {
  return {
    ...spec,
    transitions: spec.transitions.map((t) => (samePair(t, from, to) ? { ...t, from: to, to: from } : t)),
  };
}

export function setEdgeCond(spec: DesignSpec, from: string, to: string, cond: string): DesignSpec {
  return replacePair(spec, from, to, { from, to, cond: cond.trim() || '1' });
}

export function deleteEdge(spec: DesignSpec, from: string, to: string): DesignSpec {
  return replacePair(spec, from, to, null);
}

export function addEdge(spec: DesignSpec, from: string, to: string, cond = '1'): DesignSpec {
  if (spec.transitions.some((t) => samePair(t, from, to))) return spec;
  return { ...spec, transitions: [...spec.transitions, { from, to, cond }] };
}

export function renameState(spec: DesignSpec, from: string, to: string): DesignSpec {
  const r = (s: string) => (s === from ? to : s);
  const outputs: DesignSpec['state_outputs'] = {};
  for (const [k, v] of Object.entries(spec.state_outputs)) outputs[r(k)] = v;
  return {
    ...spec,
    states: spec.states.map(r),
    reset_state: r(spec.reset_state),
    transitions: spec.transitions.map((t) => ({ ...t, from: r(t.from), to: r(t.to) })),
    state_outputs: outputs,
  };
}

export function setReset(spec: DesignSpec, state: string): DesignSpec {
  return { ...spec, reset_state: state };
}

export function nextStateName(spec: DesignSpec): string {
  const taken = new Set(spec.states.map((s) => s.toUpperCase()));
  for (let i = spec.states.length; ; i++) if (!taken.has(`S${i}`)) return `S${i}`;
}

export function addState(spec: DesignSpec, name = nextStateName(spec)): DesignSpec {
  return { ...spec, states: [...spec.states, name], reset_state: spec.states.length ? spec.reset_state : name };
}

export function deleteState(spec: DesignSpec, name: string): DesignSpec {
  const states = spec.states.filter((s) => s !== name);
  const outputs = { ...spec.state_outputs };
  delete outputs[name];
  return {
    ...spec,
    states,
    reset_state: spec.reset_state === name ? (states[0] ?? '') : spec.reset_state,
    transitions: spec.transitions.filter((t) => t.from !== name && t.to !== name),
    state_outputs: outputs,
  };
}

export function addPort(spec: DesignSpec, kind: 'inputs' | 'outputs', name: string, width = 1): DesignSpec {
  return { ...spec, [kind]: [...spec[kind], { name, width }] };
}

export function removePort(spec: DesignSpec, kind: 'inputs' | 'outputs', name: string): DesignSpec {
  const next: DesignSpec = { ...spec, [kind]: spec[kind].filter((p: Port) => p.name !== name) };
  if (kind === 'outputs') {
    next.state_outputs = Object.fromEntries(
      Object.entries(spec.state_outputs).map(([s, o]) => [s, Object.fromEntries(Object.entries(o).filter(([k]) => k !== name))]),
    );
  }
  return next;
}

export function setPortWidth(spec: DesignSpec, kind: 'inputs' | 'outputs', name: string, width: number): DesignSpec {
  return { ...spec, [kind]: spec[kind].map((p: Port) => (p.name === name ? { ...p, width } : p)) };
}

export function setOutputValue(spec: DesignSpec, state: string, output: string, value: string): DesignSpec {
  const cur = { ...(spec.state_outputs[state] ?? {}) };
  if (value.trim() === '') delete cur[output];
  else cur[output] = value.trim();
  return { ...spec, state_outputs: { ...spec.state_outputs, [state]: cur } };
}

// ---------------- 條件式檢查（對齊 backend/expr.py 的文法） ----------------

const TOKEN = /\s*(\d*'[sS]?[bBhHdDoO][0-9a-fA-F_xXzZ]+|\d+|&&|\|\||==|!=|<=|>=|[()!~&|^<>[\]]|[A-Za-z_][A-Za-z0-9_]*)/y;
const BINOPS: Record<string, number> = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7 };

/** 回傳錯誤訊息，或 null（合法）。unknown 會收集條件裡沒宣告的 signal 名稱，給「新增 input」的快速修正用 */
export function checkCond(cond: string, inputs: Record<string, number>, unknown?: Set<string>): string | null {
  const src = cond.trim();
  if (ALWAYS.has(src.toLowerCase())) return null;
  if (src.length > LIMITS.cond) return `Condition is longer than ${LIMITS.cond} characters.`;
  const toks: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    const start = TOKEN.lastIndex;
    const m = TOKEN.exec(src);
    if (!m) {
      const ch = src.slice(start).trimStart()[0];
      return ch ? `Unexpected character "${ch}".` : null;
    }
    const t = m[1];
    toks.push(WORD_OPS[t.toLowerCase()] ?? t);
  }
  let i = 0;
  let missing: string | null = null;
  const fail = (msg: string): never => {
    throw new Error(msg);
  };
  const take = (expect?: string) => {
    const t = toks[i];
    if (t === undefined || (expect && t !== expect)) fail(expect ? `Expected "${expect}".` : 'The condition ends too early.');
    i++;
    return t;
  };
  const binary = (min: number): void => {
    unary();
    for (;;) {
      const p = BINOPS[toks[i] ?? ''];
      if (p === undefined || p < min) return;
      i++;
      binary(p + 1);
    }
  };
  const unary = (): void => {
    if (toks[i] === '!' || toks[i] === '~') {
      i++;
      unary();
      return;
    }
    atom();
  };
  const atom = (): void => {
    const t = take();
    if (t === '(') {
      binary(1);
      take(')');
      return;
    }
    if (/^\d|^'/.test(t)) return;
    if (IDENT.test(t)) {
      if (!(t in inputs)) {
        unknown?.add(t);
        missing ??= t;
      }
      if (toks[i] === '[') {
        i++;
        if (!/^\d+$/.test(toks[i] ?? '')) fail('Bit select needs a number, like x[1].');
        i++;
        take(']');
      }
      return;
    }
    fail(`Unexpected "${t}".`);
  };
  try {
    binary(1);
    if (i < toks.length) fail(`Unexpected "${toks[i]}".`);
  } catch (e) {
    return (e as Error).message;
  }
  return missing ? `Unknown signal "${missing}". Add it as an input or fix the spelling.` : null;
}

// ---------------- 驗證 ----------------

export type Target =
  | { kind: 'edge'; from: string; to: string }
  | { kind: 'state'; name: string }
  | { kind: 'port'; port: 'inputs' | 'outputs'; name: string }
  | { kind: 'spec' };

export interface Issue {
  level: 'error' | 'warning';
  message: string;
  target: Target;
  /** 快速修正：例如把沒宣告的 signal 加成 input */
  fix?: { label: string; apply: (s: DesignSpec) => DesignSpec };
}

function nameProblem(name: string, what: string): string | null {
  if (!name.trim()) return `${what} name is empty.`;
  if (name.length > LIMITS.name) return `${what} name is longer than ${LIMITS.name} characters.`;
  if (!IDENT.test(name)) return `${what} name "${name}" can use letters, digits and _ only, and must not start with a digit.`;
  if (RESERVED.has(name.toLowerCase())) return `"${name}" is a reserved Verilog word.`;
  return null;
}

export function validateSpec(spec: DesignSpec): Issue[] {
  const issues: Issue[] = [];
  const err = (message: string, target: Target, fix?: Issue['fix']) => issues.push({ level: 'error', message, target, fix });
  const warn = (message: string, target: Target) => issues.push({ level: 'warning', message, target });

  if (spec.states.length === 0) {
    err('The spec has no states. Add one to start.', { kind: 'spec' });
    return issues;
  }
  if (spec.states.length > LIMITS.states) err(`Too many states (${spec.states.length}, max ${LIMITS.states}).`, { kind: 'spec' });
  if (spec.transitions.length > LIMITS.transitions)
    err(`Too many transitions (${spec.transitions.length}, max ${LIMITS.transitions}).`, { kind: 'spec' });

  const seen = new Map<string, string>();
  for (const s of spec.states) {
    const p = nameProblem(s, 'State');
    if (p) err(p, { kind: 'state', name: s });
    else if (seen.has(s.toUpperCase())) err(`Two states are called "${s}".`, { kind: 'state', name: s });
    seen.set(s.toUpperCase(), s);
  }
  if (!spec.states.includes(spec.reset_state)) err('Pick a reset state.', { kind: 'spec' });

  const portKind = new Map<string, string>();
  const widths: Record<string, number> = {};
  for (const kind of ['inputs', 'outputs'] as const) {
    for (const p of spec[kind]) {
      const target: Target = { kind: 'port', port: kind, name: p.name };
      const prob = nameProblem(p.name, kind === 'inputs' ? 'Input' : 'Output');
      if (prob) err(prob, target);
      else if (portKind.has(p.name)) err(`"${p.name}" is used as an ${portKind.get(p.name)} and an ${kind.slice(0, -1)}.`, target);
      else if (seen.has(p.name.toUpperCase())) err(`"${p.name}" is also a state name.`, target);
      if (!Number.isInteger(p.width) || p.width < 1 || p.width > 16) err(`${p.name}: width must be 1 to 16 bits.`, target);
      portKind.set(p.name, kind.slice(0, -1));
      if (kind === 'inputs') widths[p.name] = p.width;
    }
  }
  const bits = Object.values(widths).reduce((a, b) => a + b, 0);
  if (bits > LIMITS.inputBits) err(`Inputs add up to ${bits} bits; the testbench supports ${LIMITS.inputBits}.`, { kind: 'spec' });

  // 條件：同一條箭頭只報一次
  const reported = new Set<string>();
  for (const t of spec.transitions) {
    const key = `${t.from}\u0000${t.to}`;
    if (!spec.states.includes(t.from) || !spec.states.includes(t.to)) {
      err(`An arrow points to a state that no longer exists (${t.from} to ${t.to}).`, { kind: 'edge', from: t.from, to: t.to }, {
        label: 'Delete arrow',
        apply: (s) => deleteEdge(s, t.from, t.to),
      });
      continue;
    }
    if (reported.has(key)) continue;
    const unknown = new Set<string>();
    const prob = checkCond(t.cond, widths, unknown);
    if (prob) {
      reported.add(key);
      const name = [...unknown][0];
      const fixable = name && IDENT.test(name) && !portKind.has(name) && !seen.has(name.toUpperCase());
      err(`${t.from} to ${t.to}: ${prob}`, { kind: 'edge', from: t.from, to: t.to }, fixable
        ? { label: `Add input ${name}`, apply: (s) => addPort(s, 'inputs', name) }
        : undefined);
    }
  }

  for (const [state, outs] of Object.entries(spec.state_outputs)) {
    for (const [name, value] of Object.entries(outs)) {
      if (!portKind.has(name) || portKind.get(name) !== 'output') continue;
      if (!/^(\d+'[bdhoBDHO][0-9a-fA-F_]+|\d+|0[bx][0-9a-fA-F]+|true|false|on|off|high|low)$/.test(value.trim()))
        err(`${state}: output value "${value}" for ${name} is not a number (try 1, 0 or 3'b100).`, { kind: 'state', name: state });
    }
  }

  // 警告：從 reset 走不到的 state（不擋建置，但通常代表箭頭方向反了）
  if (spec.states.includes(spec.reset_state)) {
    const reach = new Set([spec.reset_state]);
    const queue = [spec.reset_state];
    while (queue.length) {
      const s = queue.shift()!;
      for (const t of spec.transitions)
        if (t.from === s && spec.states.includes(t.to) && !reach.has(t.to)) {
          reach.add(t.to);
          queue.push(t.to);
        }
    }
    for (const s of spec.states)
      if (!reach.has(s)) warn(`${s} can't be reached from ${spec.reset_state}. Check the arrow directions.`, { kind: 'state', name: s });
  }
  return issues;
}

export const hasErrors = (issues: Issue[]) => issues.some((i) => i.level === 'error');

export function issuesFor(issues: Issue[], target: Target): Issue[] {
  return issues.filter((i) => {
    const t = i.target;
    if (t.kind !== target.kind) return false;
    if (t.kind === 'edge' && target.kind === 'edge') return t.from === target.from && t.to === target.to;
    if (t.kind === 'state' && target.kind === 'state') return t.name === target.name;
    if (t.kind === 'port' && target.kind === 'port') return t.name === target.name && t.port === target.port;
    return true;
  });
}

// ---------------- 行為比較（mock 用：使用者的 spec 跟錄好的 build 是否同一個電路） ----------------

function outputsOf(spec: DesignSpec, state: string): string {
  return spec.outputs.map((o) => `${o.name}=${spec.state_outputs[state]?.[o.name] ?? '0'}`).join(',');
}

function nextOf(spec: DesignSpec, state: string, env: Record<string, number>): string {
  for (const t of spec.transitions) if (t.from === state && evalCond(t.cond, env)) return t.to;
  return state;
}

/** 從 reset 出發、窮舉所有輸入，兩個 spec 的輸出序列是否永遠相同（product machine BFS） */
export function sameBehaviour(a: DesignSpec, b: DesignSpec): boolean {
  const names = new Map<string, number>();
  for (const p of [...a.inputs, ...b.inputs]) names.set(p.name, Math.max(p.width, names.get(p.name) ?? 0));
  const total = [...names.values()].reduce((x, y) => x + y, 0);
  if (total > LIMITS.inputBits) return false;
  const envs: Record<string, number>[] = [];
  for (let v = 0; v < 1 << total; v++) {
    const env: Record<string, number> = {};
    let shift = 0;
    for (const [n, w] of names) {
      env[n] = (v >> shift) & ((1 << w) - 1);
      shift += w;
    }
    envs.push(env);
  }
  const start = `${a.reset_state}\u0000${b.reset_state}`;
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const [sa, sb] = queue.shift()!.split('\u0000');
    if (outputsOf(a, sa) !== outputsOf(b, sb)) return false;
    for (const env of envs) {
      const k = `${nextOf(a, sa, env)}\u0000${nextOf(b, sb, env)}`;
      if (!seen.has(k)) {
        seen.add(k);
        queue.push(k);
      }
    }
  }
  return true;
}
