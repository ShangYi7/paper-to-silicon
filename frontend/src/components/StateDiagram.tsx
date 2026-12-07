// 把 DesignSpec 畫成乾淨的狀態圖（自製 SVG，不依賴 mermaid）
import { useMemo } from 'react';
import type { DesignSpec } from '../types';

interface Props {
  spec: DesignSpec;
  active?: string;
}

const R = 34; // state 圓半徑

interface Edge {
  from: string;
  to: string;
  label: string;
}

function mergeEdges(spec: DesignSpec): Edge[] {
  const map = new Map<string, Edge>();
  for (const t of spec.transitions) {
    const key = `${t.from}→${t.to}`;
    const label = t.cond.trim() === '1' || t.cond.trim() === '' ? 'always' : t.cond;
    const e = map.get(key);
    if (e) e.label = `${e.label} | ${label}`;
    else map.set(key, { from: t.from, to: t.to, label });
  }
  return [...map.values()];
}

function outputLabel(spec: DesignSpec, state: string): string {
  const o = spec.state_outputs[state];
  if (!o) return '';
  return Object.entries(o)
    .map(([k, v]) => `${k}=${v.replace(/^\d+'[bdh]/i, '')}`)
    .join(' ');
}

export function StateDiagram({ spec, active }: Props) {
  const layout = useMemo(() => {
    const n = spec.states.length;
    const ring = n <= 1 ? 0 : Math.max(120, 52 * n);
    const pos = new Map<string, { x: number; y: number; a: number }>();
    const raw = spec.states.map((s, i) => {
      // 從左邊開始順時針排，讓 reset state 在左邊、箭頭從外面進來
      const a = Math.PI + (i / n) * Math.PI * 2 + (n === 4 ? Math.PI / 4 : 0);
      return { s, a, x: ring * Math.cos(a), y: ring * Math.sin(a) * 0.8 };
    });
    // 依節點實際範圍算 viewBox，留空間給 self-loop 與標籤
    const M = R + 92;
    const minX = Math.min(...raw.map((p) => p.x)) - M;
    const maxX = Math.max(...raw.map((p) => p.x)) + M;
    const minY = Math.min(...raw.map((p) => p.y)) - M;
    const maxY = Math.max(...raw.map((p) => p.y)) + M;
    const W = maxX - minX;
    const H = maxY - minY;
    const cx = -minX;
    const cy = -minY;
    raw.forEach((p) => pos.set(p.s, { x: p.x + cx, y: p.y + cy, a: p.a }));
    return { W, H, cx, cy, pos };
  }, [spec.states]);

  const edges = useMemo(() => mergeEdges(spec), [spec]);
  const { W, H, cx, cy, pos } = layout;
  const pairSet = new Set(edges.map((e) => `${e.from}→${e.to}`));

  return (
    <svg
      className="state-diagram"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`State diagram for ${spec.name}: ${spec.states.join(', ')}`}
    >
      <defs>
        <marker id="sd-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" className="sd-arrowhead" />
        </marker>
      </defs>

      {edges.map((e) => {
        const a = pos.get(e.from);
        const b = pos.get(e.to);
        if (!a || !b) return null;
        const hot = active === e.from;
        if (e.from === e.to) {
          // self-loop：朝圓心反方向畫一個小環
          const ang = Math.atan2(a.y - cy, a.x - cx) || -Math.PI / 2;
          const p1 = { x: a.x + R * Math.cos(ang - 0.45), y: a.y + R * Math.sin(ang - 0.45) };
          const p2 = { x: a.x + R * Math.cos(ang + 0.45), y: a.y + R * Math.sin(ang + 0.45) };
          const c1 = { x: a.x + (R + 58) * Math.cos(ang - 0.7), y: a.y + (R + 58) * Math.sin(ang - 0.7) };
          const c2 = { x: a.x + (R + 58) * Math.cos(ang + 0.7), y: a.y + (R + 58) * Math.sin(ang + 0.7) };
          const lx = a.x + (R + 58) * Math.cos(ang);
          const ly = a.y + (R + 58) * Math.sin(ang);
          return (
            <g key={`${e.from}-${e.to}`} className={hot ? 'sd-edge hot' : 'sd-edge'}>
              <path d={`M${p1.x} ${p1.y} C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${p2.x} ${p2.y}`} markerEnd="url(#sd-arrow)" />
              <EdgeLabel x={lx + Math.cos(ang) * 8} y={ly + Math.sin(ang) * 10} text={e.label} />
            </g>
          );
        }
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const bend = pairSet.has(`${e.to}→${e.from}`) ? 30 : 16;
        const mx = (a.x + b.x) / 2 + nx * bend;
        const my = (a.y + b.y) / 2 + ny * bend;
        // 起訖點貼齊圓周
        const sa = Math.atan2(my - a.y, mx - a.x);
        const ea = Math.atan2(my - b.y, mx - b.x);
        const s = { x: a.x + R * Math.cos(sa), y: a.y + R * Math.sin(sa) };
        const t = { x: b.x + (R + 2) * Math.cos(ea), y: b.y + (R + 2) * Math.sin(ea) };
        return (
          <g key={`${e.from}-${e.to}`} className={hot ? 'sd-edge hot' : 'sd-edge'}>
            <path d={`M${s.x} ${s.y} Q${mx} ${my} ${t.x} ${t.y}`} markerEnd="url(#sd-arrow)" />
            <EdgeLabel x={(s.x + 2 * mx + t.x) / 4 + nx * 10} y={(s.y + 2 * my + t.y) / 4 + ny * 10} text={e.label} />
          </g>
        );
      })}

      {spec.states.map((s) => {
        const p = pos.get(s)!;
        const isReset = s === spec.reset_state;
        const isActive = s === active;
        // reset 箭頭從 self-loop 旁邊（往外方向再轉 0.95 rad）進來，避免和 loop 標籤打架
        const ra = (Math.atan2(p.y - cy, p.x - cx) || -Math.PI / 2) + 0.95;
        const rc = Math.cos(ra);
        const rs = Math.sin(ra);
        return (
          <g key={s} className={`sd-state${isActive ? ' active' : ''}`}>
            {isReset && (
              <g className="sd-reset">
                <path
                  d={`M${p.x + (R + 44) * rc} ${p.y + (R + 44) * rs} L${p.x + (R + 3) * rc} ${p.y + (R + 3) * rs}`}
                  markerEnd="url(#sd-arrow)"
                />
                <text x={p.x + (R + 56) * rc} y={p.y + (R + 56) * rs + 5} textAnchor="middle">
                  reset
                </text>
              </g>
            )}
            <circle cx={p.x} cy={p.y} r={R} />
            {isReset && <circle cx={p.x} cy={p.y} r={R - 5} className="sd-inner" />}
            <text x={p.x} y={p.y + 4} textAnchor="middle" className="sd-name" style={{ fontSize: s.length > 6 ? 11 : 13 }}>
              {s}
            </text>
            <text x={p.x} y={p.y + R + 17} textAnchor="middle" className="sd-out">
              {outputLabel(spec, s)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function EdgeLabel({ x, y, text }: { x: number; y: number; text: string }) {
  const w = Math.max(24, text.length * 7 + 10);
  return (
    <g className="sd-label">
      <rect x={x - w / 2} y={y - 10} width={w} height={18} rx={4} />
      <text x={x} y={y + 3} textAnchor="middle">
        {text}
      </text>
    </g>
  );
}
