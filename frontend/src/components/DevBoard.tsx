import { t } from '../i18n';
// 虛擬開發板（畫面）：8 顆 LED、2 位七段顯示器、4 顆按鍵、reset。
// 模擬邏輯全部在 lib/useBoardSim；這裡只負責畫與接收輸入。
// 整塊板子是 data-ui 的「真實介面片段」，所以可以有自己的材質：防焊綠漆、銅箔、絲印、LED 光暈。
import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { DesignSpec } from '../types';
import type { BoardSim } from '../lib/useBoardSim';
import { SPEEDS } from '../lib/useBoardSim';
import { parsePin } from '../lib/specSim';
import { isSegmentOn } from '../lib/segments';
import { IconPause, IconPlay, IconReset, IconStep } from './Icons';

/** board_map → 每顆 LED / 按鍵對應的訊號名稱（絲印用） */
export function pinLabels(spec: DesignSpec) {
  const led: (string | undefined)[] = Array(8).fill(undefined);
  const btn: (string | undefined)[] = Array(4).fill(undefined);
  let hex0: string | undefined;
  let hex1: string | undefined;
  for (const [sig, pin] of Object.entries(spec.board_map)) {
    const { bus, lo, hi } = parsePin(pin);
    const width = hi - lo + 1;
    for (let b = lo; b <= hi; b++) {
      const name = width > 1 ? `${sig}[${b - lo}]` : sig;
      if (bus === 'led' && b < 8) led[b] = name;
      if (bus === 'btn' && b < 4) btn[b] = name;
    }
    if (bus === 'hex0') hex0 = sig;
    if (bus === 'hex1') hex1 = sig;
  }
  return { led, btn, hex0, hex1 };
}

// ---------- 七段顯示器 ----------
const SW = 46; // 單一位數寬
const SH = 84; // 高
const ST = 9; // 段的粗細
const GAP = 1.6;

function hSeg(y: number, x1: number, x2: number) {
  const h = ST / 2;
  return `${x1},${y} ${x1 + h},${y - h} ${x2 - h},${y - h} ${x2},${y} ${x2 - h},${y + h} ${x1 + h},${y + h}`;
}
function vSeg(x: number, y1: number, y2: number) {
  const h = ST / 2;
  return `${x},${y1} ${x + h},${y1 + h} ${x + h},${y2 - h} ${x},${y2} ${x - h},${y2 - h} ${x - h},${y1 + h}`;
}
const L = ST / 2;
const R = SW - ST / 2;
const T = ST / 2;
const M = SH / 2;
const B = SH - ST / 2;
// 順序 = bit0..bit6 = a..g
const SEGMENTS = [
  hSeg(T, L + GAP, R - GAP),
  vSeg(R, T + GAP, M - GAP),
  vSeg(R, M + GAP, B - GAP),
  hSeg(B, L + GAP, R - GAP),
  vSeg(L, M + GAP, B - GAP),
  vSeg(L, T + GAP, M - GAP),
  hSeg(M, L + GAP, R - GAP),
];

function Digit({ x, y, pattern }: { x: number; y: number; pattern: number }) {
  return (
    <g transform={`translate(${x} ${y}) skewX(-7)`}>
      {SEGMENTS.map((pts, i) => {
        const on = isSegmentOn(pattern, i);
        return (
          <g key={i}>
            {on && <polygon points={pts} className="seg-glow" filter="url(#b-glow)" />}
            <polygon points={pts} className={on ? 'seg on' : 'seg'} />
          </g>
        );
      })}
      <circle cx={SW + 7} cy={B} r={3.6} className="seg" />
    </g>
  );
}

// ---------- LED ----------
function Led({ x, y, on, label, index }: { x: number; y: number; on: boolean; label?: string; index: number }) {
  return (
    <g className={on ? 'led on' : 'led'}>
      {on && <circle cx={x} cy={y} r={17} className="led-halo" filter="url(#b-glow-wide)" />}
      <circle cx={x} cy={y} r={11} className="led-rim" />
      <path d={`M${x + 8.5} ${y - 7} A11 11 0 0 1 ${x + 8.5} ${y + 7}`} className="led-flat" />
      <circle cx={x} cy={y} r={8.2} className="led-lens" />
      <circle cx={x - 2.6} cy={y - 2.8} r={2.4} className="led-spec" />
      <text x={x} y={y + 27} textAnchor="middle" className="silk">
        D{index + 1}
      </text>
      <text x={x} y={y + 39} textAnchor="middle" className="silk silk-sig">
        {label ?? `led[${index}]`}
      </text>
    </g>
  );
}

// ---------- 按鍵 ----------
interface SwitchProps {
  x: number;
  y: number;
  label: string;
  sub: string;
  hint: string;
  danger?: boolean;
  disabled: boolean;
  onPress: () => void;
}

function Switch({ x, y, label, sub, hint, danger, disabled, onPress }: SwitchProps) {
  const [down, setDown] = useState(false);
  // 放開後至少維持 120 ms 的按下狀態，快速點擊也看得到鍵帽下沉
  useEffect(() => {
    if (!down) return;
    const up = () => window.setTimeout(() => setDown(false), 120);
    window.addEventListener('pointerup', up, { once: true });
    window.addEventListener('pointercancel', up, { once: true });
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [down]);

  const trigger = () => {
    if (disabled) return;
    onPress();
  };
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setDown(true);
      window.setTimeout(() => setDown(false), 140);
      trigger();
    }
  };

  return (
    <g
      className={`switch${down ? ' down' : ''}${danger ? ' danger' : ''}${disabled ? ' disabled' : ''}`}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={t('{0}{1}, key {2}', [label, sub ? ` (${sub})` : '', hint])}
      aria-disabled={disabled}
      onPointerDown={(e) => {
        if (e.button !== 0 || disabled) return;
        setDown(true);
        trigger();
      }}
      onKeyDown={onKey}
    >
      <rect x={x - 50} y={y - 52} width={100} height={112} rx={8} className="sw-hit" />
      {[-1, 1].map((sx) =>
        [-1, 1].map((sy) => (
          <rect key={`${sx}${sy}`} x={x + sx * 21 - 3} y={y + sy * 13 - 2} width={6} height={4} rx={1} className="sw-leg" />
        )),
      )}
      <rect x={x - 18} y={y - 18} width={36} height={36} rx={4} className="sw-base" />
      {[-1, 1].map((sx) =>
        [-1, 1].map((sy) => <circle key={`d${sx}${sy}`} cx={x + sx * 13} cy={y + sy * 13} r={1.6} className="sw-dot" />),
      )}
      <g className="sw-cap-g">
        <circle cx={x} cy={y + 1.5} r={12} className="sw-cap-side" />
        <circle cx={x} cy={y} r={12} className="sw-cap" />
        <circle cx={x} cy={y} r={8} className="sw-cap-top" />
      </g>
      <text x={x} y={y + 34} textAnchor="middle" className="silk">
        {label}
      </text>
      <text x={x} y={y + 46} textAnchor="middle" className="silk silk-sig">
        {sub}
      </text>
      <rect x={x - 8} y={y - 44} width={16} height={14} rx={3} className="key-hint-bg" />
      <text x={x} y={y - 33.5} textAnchor="middle" className="key-hint">
        {hint}
      </text>
    </g>
  );
}

// ---------- 晶片 ----------
function Qfp({ x, y, name }: { x: number; y: number; name: string }) {
  const s = 92;
  const pins = 12;
  const pitch = (s - 16) / (pins - 1);
  const legs = [];
  for (let i = 0; i < pins; i++) {
    const o = 8 + i * pitch;
    legs.push(
      <rect key={`t${i}`} x={x + o - 1.5} y={y - 8} width={3} height={9} className="qfp-leg" />,
      <rect key={`b${i}`} x={x + o - 1.5} y={y + s - 1} width={3} height={9} className="qfp-leg" />,
      <rect key={`l${i}`} x={x - 8} y={y + o - 1.5} width={9} height={3} className="qfp-leg" />,
      <rect key={`r${i}`} x={x + s - 1} y={y + o - 1.5} width={9} height={3} className="qfp-leg" />,
    );
  }
  const label = name.length > 12 ? `${name.slice(0, 11)}…` : name;
  return (
    <g>
      {legs}
      <rect x={x} y={y} width={s} height={s} rx={3} className="qfp-body" />
      <rect x={x + 5} y={y + 5} width={s - 10} height={s - 10} rx={2} className="qfp-face" />
      <circle cx={x + 14} cy={y + 14} r={3.5} className="qfp-dimple" />
      <text x={x + s / 2} y={y + s / 2 - 2} textAnchor="middle" className="qfp-text">
        {label}
      </text>
      <text x={x + s / 2} y={y + s / 2 + 12} textAnchor="middle" className="qfp-sub">
        design.v
      </text>
      <text x={x} y={y - 14} className="silk">
        U1
      </text>
    </g>
  );
}

interface Props {
  spec: DesignSpec;
  sim: BoardSim;
  enabled: boolean;
}

export function DevBoard({ spec, sim, enabled }: Props) {
  const labels = useMemo(() => pinLabels(spec), [spec]);
  const { press, reset, setPlaying } = sim;

  // 鍵盤：1 到 4 = BTN0 到 BTN3，R = reset，P = 播放／暫停
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (e.key >= '1' && e.key <= '4') press(Number(e.key) - 1);
      else if (e.key === 'r' || e.key === 'R') reset();
      else if (e.key === 'p' || e.key === 'P') setPlaying((p) => !p);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, press, reset, setPlaying]);

  const ledX = (i: number) => 556 - i * 62; // led[7] 在左、led[0] 在右，跟實體板一樣
  const btnX = (i: number) => 556 - i * 92;

  return (
    <div className={`devboard${enabled ? '' : ' off'}`} data-ui="dev-board">
      <svg viewBox="0 0 720 470" className="pcb" role="group" aria-label={t('Virtual board running {0}', [spec.name])}>
        <defs>
          <filter id="b-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" />
          </filter>
          <filter id="b-glow-wide" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
          <pattern id="b-pour" width="8" height="8" patternUnits="userSpaceOnUse">
            <circle cx="4" cy="4" r="0.9" className="pour-dot" />
          </pattern>
        </defs>

        {/* 板材與銅箔鋪銅 */}
        <rect x="2" y="2" width="716" height="466" rx="16" className="pcb-edge" />
        <rect x="6" y="6" width="708" height="458" rx="13" className="pcb-mask" />
        <rect x="22" y="300" width="676" height="148" rx="8" className="pcb-pour" />
        <rect x="22" y="300" width="676" height="148" rx="8" fill="url(#b-pour)" />

        {/* 走線（銅箔在綠漆下） */}
        <g className="trace">
          <path d="M420 152 H604 V118" />
          <path d="M420 164 H612 V196" />
          <path d="M388 196 V232 H184 V254" />
          <path d="M376 196 V240 H246 V254" />
          <path d="M400 196 V224 H556 V254" />
          <path d="M412 196 V216 H494 V254" />
          <path d="M364 196 V248 H308 V254" />
          <path d="M352 196 V250 H370 V254" />
          <path d="M328 140 H224 V112" />
          <path d="M328 156 H160 V176" />
          {[0, 1, 2, 3].map((i) => (
            <path key={i} d={`M${btnX(i)} 340 V${318 - i * 4} H${470 - i * 20} V196`} />
          ))}
          <path d="M140 372 H96 V196" />
        </g>
        <g className="via">
          {[
            [604, 118],
            [612, 196],
            [224, 112],
            [160, 176],
            [96, 196],
          ].map(([cx, cy]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={3.2} />
          ))}
        </g>

        {/* 固定孔 */}
        {[
          [26, 26],
          [694, 26],
          [26, 444],
          [694, 444],
        ].map(([cx, cy]) => (
          <g key={`${cx}-${cy}`}>
            <circle cx={cx} cy={cy} r={10} className="hole-ring" />
            <circle cx={cx} cy={cy} r={5.5} className="hole" />
          </g>
        ))}

        <text x="48" y="32" className="silk silk-title">
          P2S DEV-1
        </text>
        <text x="672" y="32" textAnchor="end" className="silk">
          REV A
        </text>

        {/* 七段顯示器封裝 */}
        <g>
          <rect x="44" y="56" width="236" height="132" rx="6" className="seg-pkg" />
          <rect x="54" y="66" width="216" height="112" rx="3" className="seg-face" />
          <Digit x={86} y={80} pattern={enabled ? sim.hex1 : 0} />
          <Digit x={182} y={80} pattern={enabled ? sim.hex0 : 0} />
          <text x="110" y="206" textAnchor="middle" className="silk">
            HEX1{labels.hex1 ? `  ${labels.hex1}` : ''}
          </text>
          <text x="206" y="206" textAnchor="middle" className="silk">
            HEX0{labels.hex0 ? `  ${labels.hex0}` : ''}
          </text>
        </g>

        {/* 主晶片、石英振盪器、電源 LED、排針 */}
        <Qfp x={328} y={104} name={spec.name} />
        <g>
          <rect x="584" y="62" width="44" height="22" rx="11" className="xtal" />
          <rect x="589" y="66" width="34" height="14" rx="7" className="xtal-top" />
          <text x="606" y="100" textAnchor="middle" className="silk">
            Y1 50MHz
          </text>
        </g>
        <g className={enabled ? 'pwr on' : 'pwr'}>
          {enabled && <circle cx="606" cy="150" r="10" className="pwr-halo" filter="url(#b-glow-wide)" />}
          <rect x="600" y="145" width="12" height="10" rx="1.5" className="pwr-body" />
          <text x="622" y="154" className="silk">
            PWR
          </text>
        </g>
        <g>
          {Array.from({ length: 2 }, (_, r) =>
            Array.from({ length: 8 }, (_, c) => (
              <g key={`${r}-${c}`}>
                <rect x={482 + c * 13 - 5} y={222 - r * 13 - 5} width={10} height={10} className="hdr-pad" />
                <rect x={482 + c * 13 - 2.5} y={222 - r * 13 - 2.5} width={5} height={5} className="hdr-pin" />
              </g>
            )),
          )}
          <text x="472" y="240" className="silk">
            J1
          </text>
        </g>

        {/* LED 排 */}
        {Array.from({ length: 8 }, (_, i) => (
          <Led key={i} x={ledX(i)} y={268} index={i} on={enabled && ((sim.led >> i) & 1) === 1} label={labels.led[i]} />
        ))}

        {/* 按鍵 */}
        {[0, 1, 2, 3].map((i) => (
          <Switch
            key={i}
            x={btnX(i)}
            y={386}
            label={`BTN${i}`}
            sub={labels.btn[i] ?? ''}
            hint={String(i + 1)}
            disabled={!enabled}
            onPress={() => press(i)}
          />
        ))}
        <Switch x={140} y={386} label="RESET" sub="rst" hint="R" danger disabled={!enabled} onPress={reset} />
      </svg>
    </div>
  );
}

/** 手機上板子縮得很小，另外給一排拇指大小的按鍵（只在窄螢幕顯示） */
function TouchKeys({ spec, sim, enabled }: { spec: DesignSpec; sim: BoardSim; enabled: boolean }) {
  const labels = pinLabels(spec);
  return (
    <div className="touch-keys" role="group" aria-label={t('Board buttons')}>
      {[0, 1, 2, 3].map((i) => (
        <button
          key={i}
          className="tkey"
          disabled={!enabled}
          onPointerDown={(e) => (e.preventDefault(), sim.press(i))}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), sim.press(i))}
        >
          <span className="tkey-name">BTN{i}</span>
          <span className="tkey-sig">{labels.btn[i] ?? t('unused')}</span>
        </button>
      ))}
    </div>
  );
}

/** 板子下方的時脈控制列：播放、單步、速度、時間軸 */
export function BoardControls({ sim, enabled, spec }: { sim: BoardSim; enabled: boolean; spec: DesignSpec }) {
  return (
    <>
      <TouchKeys spec={spec} sim={sim} enabled={enabled} />
      <div className="board-controls">
        <div className="bc-group">
          <button
            className="btn icon"
            onClick={() => sim.setPlaying((p) => !p)}
            disabled={!enabled}
            aria-label={sim.playing ? t('Pause clock') : t('Run clock')}
          >
            {sim.playing ? <IconPause /> : <IconPlay />}
          </button>
          <button className="btn icon" onClick={sim.step} disabled={!enabled} aria-label={t('Step one cycle')}>
            <IconStep />
          </button>
          <button className="btn icon" onClick={sim.reset} disabled={!enabled} aria-label={t('Reset board')}>
            <IconReset />
          </button>
        </div>
        <div className="seg-ctl" role="radiogroup" aria-label={t('Clock speed')}>
          {SPEEDS.map((s) => (
            <button
              key={s}
              role="radio"
              aria-checked={sim.speed === s}
              className={sim.speed === s ? 'on' : undefined}
              onClick={() => sim.setSpeed(s)}
              disabled={!enabled}
            >
              {s} Hz
            </button>
          ))}
        </div>
        <label className="scrub">
          <span className="scrub-label num">
            {t('Cycle')} {sim.cursor}
          </span>
          <input
            type="range"
            min={0}
            max={sim.horizon - 1}
            value={sim.cursor}
            onChange={(e) => sim.setCursor(Number(e.target.value))}
            disabled={!enabled}
            aria-label={t('Clock cycle')}
          />
        </label>
      </div>
    </>
  );
}
