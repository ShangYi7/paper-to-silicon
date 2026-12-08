import { t } from '../i18n';
// DesignSpec 狀態圖（自製 SVG）。版面由 lib/fsmLayout 計算，這裡只負責畫。
import { useId, useMemo } from 'react';
import type { DesignSpec } from '../types';
import { contentBox, labelWidth, layoutFsm } from '../lib/fsmLayout';

interface Props {
  spec: DesignSpec;
  /** 目前所在的 state（從板子反推），會用資料色標出 */
  active?: string;
  /** 小尺寸：不顯示輸出值 */
  compact?: boolean;
}

function outputLabel(spec: DesignSpec, state: string): string {
  const o = spec.state_outputs[state];
  if (!o) return '';
  return Object.entries(o)
    .map(([k, v]) => `${k}=${v.replace(/^\d+'[bdh]/i, '')}`)
    .join(' ');
}

export function StateDiagram({ spec, active, compact }: Props) {
  const layout = useMemo(() => layoutFsm(spec), [spec]);
  const box = useMemo(() => contentBox(layout, !compact), [layout, compact]);
  const markerId = `sd-arrow-${useId().replace(/:/g, '')}`;
  const hotId = `${markerId}-hot`;

  return (
    <svg
      className="state-diagram"
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      role="img"
      aria-label={t('State diagram of {0}: {1} states, {2} transitions{3}', [
        spec.name,
        spec.states.length,
        spec.transitions.length,
        active ? t(', now in {0}', [active]) : '',
      ])}
    >
      <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" className="sd-head" />
        </marker>
        <marker id={hotId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" className="sd-head hot" />
        </marker>
      </defs>

      {layout.edges.map((e) => {
        const hot = active === e.from;
        const w = labelWidth(e.label);
        return (
          <g key={`${e.from}-${e.to}`} className={hot ? 'sd-edge hot' : 'sd-edge'}>
            <path d={e.d} markerEnd={`url(#${hot ? hotId : markerId})`} />
            <rect x={e.labelX - w / 2} y={e.labelY - 9} width={w} height={18} rx={4} className="sd-label-bg" />
            <text x={e.labelX} y={e.labelY + 4} textAnchor="middle" className="sd-label">
              {e.label === 'always' ? t('always') : e.label}
            </text>
          </g>
        );
      })}

      {layout.reset && (
        <g className="sd-reset">
          <path d={`M${layout.reset.x1} ${layout.reset.y1} L${layout.reset.x2} ${layout.reset.y2}`} markerEnd={`url(#${markerId})`} />
          <text x={layout.reset.tx} y={layout.reset.ty} textAnchor="middle">
            {t('reset')}{' '}
          </text>
        </g>
      )}

      {layout.nodes.map((nd) => {
        const isActive = nd.name === active;
        const isReset = nd.name === spec.reset_state;
        return (
          <g key={nd.name} className={`sd-node${isActive ? ' active' : ''}`}>
            <circle cx={nd.x} cy={nd.y} r={layout.radius} />
            {isReset && <circle cx={nd.x} cy={nd.y} r={layout.radius - 4.5} className="sd-inner" />}
            <text x={nd.x} y={nd.y + 4} textAnchor="middle" className="sd-name" style={{ fontSize: nd.name.length > 6 ? 11 : 12.5 }}>
              {nd.name}
            </text>
            {!compact && (
              <text x={nd.x} y={nd.y + layout.radius + 16} textAnchor="middle" className="sd-out">
                {outputLabel(spec, nd.name)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
