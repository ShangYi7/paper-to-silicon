// FSM 狀態圖的版面計算（純函式，方便測試）
// 做法：狀態排在橢圓上，順序用窮舉（≤ 8 個狀態）找「弦交叉最少」的排列，
// reset state 固定在最左邊。之後再算曲線、自迴圈與標籤位置，標籤互相避讓。
import type { DesignSpec } from '../types';

export interface NodeBox {
  name: string;
  x: number;
  y: number;
}

export interface EdgeGeom {
  from: string;
  to: string;
  label: string;
  /** SVG path d */
  d: string;
  labelX: number;
  labelY: number;
  self: boolean;
}

export interface FsmLayout {
  width: number;
  height: number;
  radius: number;
  nodes: NodeBox[];
  edges: EdgeGeom[];
  /** reset 箭頭的起訖點 */
  reset?: { x1: number; y1: number; x2: number; y2: number; tx: number; ty: number };
  crossings: number;
}

export const NODE_R = 32;

interface Merged {
  from: string;
  to: string;
  label: string;
}

/** 同一對 from→to 的多條 transition 合併成一條，條件用 | 連起來 */
export function mergeTransitions(spec: DesignSpec): Merged[] {
  const map = new Map<string, Merged>();
  for (const t of spec.transitions) {
    if (!spec.states.includes(t.from) || !spec.states.includes(t.to)) continue;
    const c = t.cond.trim();
    const label = c === '1' || c === '' || c.toLowerCase() === 'else' ? 'always' : c;
    const key = `${t.from}\u0000${t.to}`;
    const m = map.get(key);
    if (m) m.label = `${m.label} | ${label}`;
    else map.set(key, { from: t.from, to: t.to, label });
  }
  return [...map.values()];
}

/** 兩條弦（以圓上位置表示）是否相交；共用端點不算 */
function chordsCross(a: number, b: number, c: number, d: number): boolean {
  if (a === c || a === d || b === c || b === d) return false;
  const [i, j] = a < b ? [a, b] : [b, a];
  const inside = (p: number) => p > i && p < j;
  return inside(c) !== inside(d);
}

function scoreOrder(order: string[], pairs: [string, string][]): { crossings: number; spread: number } {
  const pos = new Map(order.map((s, i) => [s, i]));
  const n = order.length;
  const idx = pairs.map(([a, b]) => [pos.get(a)!, pos.get(b)!] as const);
  let crossings = 0;
  let spread = 0;
  for (let p = 0; p < idx.length; p++) {
    const [a, b] = idx[p];
    const dist = Math.abs(a - b);
    spread += Math.min(dist, n - dist);
    for (let q = p + 1; q < idx.length; q++) if (chordsCross(a, b, idx[q][0], idx[q][1])) crossings++;
  }
  return { crossings, spread };
}

function* permutations<T>(items: T[]): Generator<T[]> {
  if (items.length <= 1) {
    yield items.slice();
    return;
  }
  for (let i = 0; i < items.length; i++) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const p of permutations(rest)) yield [items[i], ...p];
  }
}

/** 找出交叉最少（其次是相連狀態盡量相鄰）的環狀順序 */
export function bestCircularOrder(states: string[], reset: string, pairs: [string, string][]): { order: string[]; crossings: number } {
  const first = states.includes(reset) ? reset : states[0];
  const rest = states.filter((s) => s !== first);
  if (states.length > 8) {
    // 太多狀態不窮舉：從 reset 做 BFS，讓相連的狀態排在一起
    const adj = new Map<string, Set<string>>(states.map((s) => [s, new Set()]));
    for (const [a, b] of pairs) {
      adj.get(a)?.add(b);
      adj.get(b)?.add(a);
    }
    const seen = new Set([first]);
    const order = [first];
    for (let i = 0; i < order.length; i++) {
      for (const nb of adj.get(order[i]) ?? []) {
        if (seen.has(nb)) continue;
        seen.add(nb);
        order.push(nb);
      }
    }
    for (const s of states) if (!seen.has(s)) order.push(s);
    return { order, crossings: scoreOrder(order, pairs).crossings };
  }
  let best = [first, ...rest];
  let bestScore = scoreOrder(best, pairs);
  for (const p of permutations(rest)) {
    const order = [first, ...p];
    const sc = scoreOrder(order, pairs);
    if (sc.crossings < bestScore.crossings || (sc.crossings === bestScore.crossings && sc.spread < bestScore.spread)) {
      best = order;
      bestScore = sc;
    }
  }
  return { order: best, crossings: bestScore.crossings };
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const overlaps = (a: Box, b: Box) => Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;

export function labelWidth(text: string): number {
  return Math.max(26, text.length * 6.6 + 12);
}

export function layoutFsm(spec: DesignSpec): FsmLayout {
  const merged = mergeTransitions(spec);
  const pairKeys = new Set<string>();
  const pairs: [string, string][] = [];
  for (const e of merged) {
    if (e.from === e.to) continue;
    const k = [e.from, e.to].sort().join('\u0000');
    if (!pairKeys.has(k)) {
      pairKeys.add(k);
      pairs.push([e.from, e.to]);
    }
  }
  const { order, crossings } = bestCircularOrder(spec.states, spec.reset_state, pairs);
  const n = order.length;
  const ring = n <= 1 ? 0 : n === 2 ? 130 : Math.max(118, 46 * n);
  const squash = n === 2 ? 1 : 0.78;

  const raw = order.map((name, i) => {
    // 從左邊（π）開始順時針；4 個狀態時轉 45° 讓它們站成方形
    const a = Math.PI + (i / Math.max(1, n)) * Math.PI * 2 + (n === 4 ? Math.PI / 4 : 0);
    return { name, a, x: ring * Math.cos(a), y: ring * Math.sin(a) * squash };
  });
  const margin = NODE_R + 86;
  const minX = Math.min(...raw.map((p) => p.x)) - margin;
  const maxX = Math.max(...raw.map((p) => p.x)) + margin;
  const minY = Math.min(...raw.map((p) => p.y)) - margin;
  const maxY = Math.max(...raw.map((p) => p.y)) + margin;
  const cx = -minX;
  const cy = -minY;
  const nodes: NodeBox[] = raw.map((p) => ({ name: p.name, x: p.x + cx, y: p.y + cy }));
  const at = new Map(nodes.map((nd) => [nd.name, nd]));

  // 標籤避讓：節點本身也算障礙物
  const taken: Box[] = nodes.map((nd) => ({ x: nd.x, y: nd.y, w: NODE_R * 2 + 6, h: NODE_R * 2 + 6 }));
  const place = (x: number, y: number, nx: number, ny: number, text: string) => {
    const w = labelWidth(text);
    let box = { x, y, w, h: 18 };
    for (let k = 0; k < 6 && taken.some((t) => overlaps(t, box)); k++) {
      box = { ...box, x: box.x + nx * 12, y: box.y + ny * 12 };
    }
    taken.push(box);
    return box;
  };

  const directed = new Set(merged.map((e) => `${e.from}\u0000${e.to}`));
  const edges: EdgeGeom[] = [];
  // 先放自迴圈的標籤（位置固定），再放其他邊
  const sorted = [...merged].sort((a, b) => Number(b.from === b.to) - Number(a.from === a.to));
  for (const e of sorted) {
    const a = at.get(e.from)!;
    const b = at.get(e.to)!;
    if (e.from === e.to) {
      const ang = Math.atan2(a.y - cy, a.x - cx) || -Math.PI / 2;
      const p1 = { x: a.x + NODE_R * Math.cos(ang - 0.42), y: a.y + NODE_R * Math.sin(ang - 0.42) };
      const p2 = { x: a.x + NODE_R * Math.cos(ang + 0.42), y: a.y + NODE_R * Math.sin(ang + 0.42) };
      const reach = NODE_R + 52;
      const c1 = { x: a.x + reach * Math.cos(ang - 0.62), y: a.y + reach * Math.sin(ang - 0.62) };
      const c2 = { x: a.x + reach * Math.cos(ang + 0.62), y: a.y + reach * Math.sin(ang + 0.62) };
      const lx = a.x + (reach + 6) * Math.cos(ang);
      const ly = a.y + (reach + 6) * Math.sin(ang);
      const box = place(lx + Math.cos(ang) * 14, ly + Math.sin(ang) * 12, Math.cos(ang), Math.sin(ang), e.label);
      edges.push({ ...e, self: true, d: `M${p1.x} ${p1.y} C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${p2.x} ${p2.y}`, labelX: box.x, labelY: box.y });
      continue;
    }
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    let nx = -dy / len;
    let ny = dx / len;
    const twoWay = directed.has(`${e.to}\u0000${e.from}`);
    const mx0 = (a.x + b.x) / 2;
    const my0 = (a.y + b.y) / 2;
    if (!twoWay) {
      // 單向邊往圓外彎，看起來像沿著圓走
      const out = (mx0 - cx) * nx + (my0 - cy) * ny;
      if (out < 0) {
        nx = -nx;
        ny = -ny;
      }
    }
    const bend = twoWay ? 26 : 14;
    const mx = mx0 + nx * bend;
    const my = my0 + ny * bend;
    const sa = Math.atan2(my - a.y, mx - a.x);
    const ea = Math.atan2(my - b.y, mx - b.x);
    const s = { x: a.x + NODE_R * Math.cos(sa), y: a.y + NODE_R * Math.sin(sa) };
    const t = { x: b.x + (NODE_R + 3) * Math.cos(ea), y: b.y + (NODE_R + 3) * Math.sin(ea) };
    const qx = (s.x + 2 * mx + t.x) / 4;
    const qy = (s.y + 2 * my + t.y) / 4;
    const box = place(qx + nx * 11, qy + ny * 11, nx, ny, e.label);
    edges.push({ ...e, self: false, d: `M${s.x} ${s.y} Q${mx} ${my} ${t.x} ${t.y}`, labelX: box.x, labelY: box.y });
  }

  let reset: FsmLayout['reset'];
  const r = at.get(spec.reset_state);
  if (r) {
    // reset 箭頭：從自迴圈旁邊（往外方向再轉 0.95 rad）進來
    const ra = (Math.atan2(r.y - cy, r.x - cx) || -Math.PI / 2) + 0.95;
    const c = Math.cos(ra);
    const sn = Math.sin(ra);
    reset = {
      x1: r.x + (NODE_R + 40) * c,
      y1: r.y + (NODE_R + 40) * sn,
      x2: r.x + (NODE_R + 3) * c,
      y2: r.y + (NODE_R + 3) * sn,
      tx: r.x + (NODE_R + 54) * c,
      ty: r.y + (NODE_R + 54) * sn + 4,
    };
  }

  return { width: maxX - minX, height: maxY - minY, radius: NODE_R, nodes, edges, reset, crossings };
}

/** 內容實際佔用的範圍（節點、輸出文字、標籤、自迴圈、reset 箭頭），讓 viewBox 貼齊內容，不留大片空白 */
export function contentBox(l: FsmLayout, showOutputs: boolean, pad = 8): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const n of l.nodes) {
    add(n.x - l.radius, n.y - l.radius);
    add(n.x + l.radius, n.y + (showOutputs ? l.radius + 20 : l.radius));
    if (showOutputs) {
      add(n.x - 44, n.y);
      add(n.x + 44, n.y);
    }
  }
  for (const e of l.edges) {
    const w = labelWidth(e.label) / 2;
    add(e.labelX - w, e.labelY - 10);
    add(e.labelX + w, e.labelY + 10);
    // 自迴圈：從 path 的數字取出控制點範圍
    if (e.self) {
      const nums = e.d.match(/-?d+(.d+)?/g)?.map(Number) ?? [];
      for (let i = 0; i + 1 < nums.length; i += 2) add(nums[i], nums[i + 1]);
    }
  }
  if (l.reset) {
    add(l.reset.x1, l.reset.y1);
    add(l.reset.tx - 16, l.reset.ty - 10);
    add(l.reset.tx + 16, l.reset.ty + 4);
  }
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
}
