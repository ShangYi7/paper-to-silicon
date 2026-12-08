import { t } from '../i18n';
// 可編輯的狀態圖：點箭頭 = 反轉方向，點標籤 = 改條件，點 state = 改名／設 reset／輸出值。
// 版面沿用 lib/fsmLayout（跟唯讀的 StateDiagram 同一套），這裡只多了點擊區、選取與錯誤標示。
import { useId, useMemo, type KeyboardEvent, type ReactNode } from 'react';
import type { DesignSpec } from '../types';
import { contentBox, labelWidth, layoutFsm } from '../lib/fsmLayout';
import { issuesFor, type Issue } from '../lib/specEdit';

export type Selection = { kind: 'edge'; from: string; to: string } | { kind: 'state'; name: string } | null;

interface Props {
  spec: DesignSpec;
  issues: Issue[];
  selection: Selection;
  /** 新增箭頭模式：已選好起點時傳入起點名稱 */
  linkFrom?: string | null;
  linking: boolean;
  /** 剛被反轉的箭頭（短暫高亮） */
  flashed?: string | null;
  onFlip: (from: string, to: string) => void;
  onSelectEdge: (from: string, to: string) => void;
  onSelectState: (name: string) => void;
  onBackground: () => void;
  /** 浮在選取元素旁的編輯框；pos 是相對於圖的百分比 */
  renderPopover: (pos: { x: number; y: number; below: boolean }) => ReactNode;
}

function outputLabel(spec: DesignSpec, state: string): string {
  const o = spec.state_outputs[state];
  if (!o) return '';
  return Object.entries(o)
    .map(([k, v]) => `${k}=${v.replace(/^\d+'[bdh]/i, '')}`)
    .join(' ');
}

const onEnter = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fn();
  }
};

export function EditableDiagram(p: Props) {
  const { spec, issues, selection } = p;
  const layout = useMemo(() => layoutFsm(spec), [spec]);
  const box = useMemo(() => contentBox(layout, true, 14), [layout]);
  const uid = useId().replace(/:/g, '');
  const marker = (kind: string) => `ed-${uid}-${kind}`;

  const isSel = (from: string, to: string) => selection?.kind === 'edge' && selection.from === from && selection.to === to;
  const pct = (x: number, y: number) => ({ x: ((x - box.x) / box.w) * 100, y: ((y - box.y) / box.h) * 100 });

  let popoverAt: { x: number; y: number; below: boolean } | null = null;
  if (selection?.kind === 'edge') {
    const e = layout.edges.find((ed) => ed.from === selection.from && ed.to === selection.to);
    if (e) popoverAt = { ...pct(e.labelX, e.labelY + 12), below: true };
  } else if (selection?.kind === 'state') {
    const n = layout.nodes.find((nd) => nd.name === selection.name);
    if (n) popoverAt = { ...pct(n.x, n.y + layout.radius + 24), below: true };
  }

  return (
    // 狀態少時不要放大到整欄寬（字會變得很大）：最多放大 1.25 倍
    <div className={`ed-wrap${p.linking ? ' linking' : ''}`} style={{ maxWidth: Math.round(box.w * 1.25) }}>
      <svg
        className="state-diagram editable"
        viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
        role="group"
        aria-label={t('Editable state diagram: {0} states, {1} arrows', [spec.states.length, layout.edges.length])}
        onClick={(e) => {
          if (e.target === e.currentTarget) p.onBackground();
        }}
      >
        <defs>
          {['base', 'sel', 'bad'].map((k) => (
            <marker
              key={k}
              id={marker(k)}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M0 0 L10 5 L0 10 z" className={`sd-head ed-head-${k}`} />
            </marker>
          ))}
        </defs>

        {layout.edges.map((e) => {
          const bad = issuesFor(issues, { kind: 'edge', from: e.from, to: e.to }).some((i) => i.level === 'error');
          const sel = isSel(e.from, e.to);
          const key = `${e.from}\u0000${e.to}`;
          const w = labelWidth(e.label);
          const cls = ['sd-edge', 'ed-edge', sel && 'sel', bad && 'bad', p.flashed === key && 'flash'].filter(Boolean).join(' ');
          const head = marker(sel ? 'sel' : bad ? 'bad' : 'base');
          return (
            <g key={key} className={cls}>
              <path d={e.d} markerEnd={`url(#${head})`} className="ed-line" />
              {!e.self && (
                <path
                  d={e.d}
                  className="ed-hit"
                  role="button"
                  tabIndex={0}
                  aria-label={t('Arrow {0} to {1}. Press to flip its direction.', [e.from, e.to])}
                  onClick={() => p.onFlip(e.from, e.to)}
                  onKeyDown={onEnter(() => p.onFlip(e.from, e.to))}
                >
                  <title>{t('Flip direction')}</title>
                </path>
              )}
              <g
                className="ed-label"
                role="button"
                tabIndex={0}
                aria-label={t('Condition {0} on {1} to {2}. Press to edit.', [e.label === 'always' ? t('always') : e.label, e.from, e.to])}
                onClick={() => p.onSelectEdge(e.from, e.to)}
                onKeyDown={onEnter(() => p.onSelectEdge(e.from, e.to))}
              >
                <rect x={e.labelX - w / 2} y={e.labelY - 10} width={w} height={20} rx={4} className="sd-label-bg ed-label-bg" />
                <text x={e.labelX} y={e.labelY + 4} textAnchor="middle" className="sd-label">
                  {e.label === 'always' ? t('always') : e.label}
                </text>
              </g>
            </g>
          );
        })}

        {layout.reset && (
          <g className="sd-reset">
            <path
              d={`M${layout.reset.x1} ${layout.reset.y1} L${layout.reset.x2} ${layout.reset.y2}`}
              markerEnd={`url(#${marker('base')})`}
            />
            <text x={layout.reset.tx} y={layout.reset.ty} textAnchor="middle">
              {t('reset')}{' '}
            </text>
          </g>
        )}

        {layout.nodes.map((nd) => {
          const own = issuesFor(issues, { kind: 'state', name: nd.name });
          const bad = own.some((i) => i.level === 'error');
          const warn = !bad && own.length > 0;
          const sel = selection?.kind === 'state' && selection.name === nd.name;
          const from = p.linkFrom === nd.name;
          const cls = ['sd-node', 'ed-node', sel && 'sel', bad && 'bad', warn && 'warn', from && 'link-from'].filter(Boolean).join(' ');
          return (
            <g
              key={nd.name}
              className={cls}
              role="button"
              tabIndex={0}
              aria-label={t('State {0}{1}{2}. Press to edit.', [
                nd.name,
                nd.name === spec.reset_state ? t(', reset state') : '',
                warn ? t(', unreachable') : '',
              ])}
              onClick={() => p.onSelectState(nd.name)}
              onKeyDown={onEnter(() => p.onSelectState(nd.name))}
            >
              <circle cx={nd.x} cy={nd.y} r={layout.radius} />
              {nd.name === spec.reset_state && <circle cx={nd.x} cy={nd.y} r={layout.radius - 4.5} className="sd-inner" />}
              <text x={nd.x} y={nd.y + 4} textAnchor="middle" className="sd-name" style={{ fontSize: nd.name.length > 6 ? 11 : 12.5 }}>
                {nd.name.length > 9 ? `${nd.name.slice(0, 8)}…` : nd.name}
              </text>
              <text x={nd.x} y={nd.y + layout.radius + 16} textAnchor="middle" className="sd-out">
                {outputLabel(spec, nd.name)}
              </text>
            </g>
          );
        })}
      </svg>
      {popoverAt && p.renderPopover(popoverAt)}
    </div>
  );
}
