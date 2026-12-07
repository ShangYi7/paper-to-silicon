// 虛擬開發板：8 LEDs、2 位七段顯示器、4 個按鈕、reset
// 按按鈕 → POST /api/runs/{id}/board（btn_events）→ 逐 cycle 播放回傳的 led/hex 值
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BoardResponse, BtnEvent, DesignSpec } from '../types';
import type { RunClient } from '../lib/api';
import { parsePin, parseVerilogNumber } from '../lib/specSim';
import { digitToSegments, isSegmentOn } from '../lib/segments';

const CHUNK = 128;
const MAX_CYCLES = 2048;
const SPEEDS = [1, 2, 4, 8, 16];

interface Props {
  client: RunClient;
  runId: string;
  spec: DesignSpec;
  enabled: boolean;
  onState?: (state: string | undefined) => void;
}

/** 每個 state 在板子上預期的樣子，用來從 led/hex 反推目前 state */
function stateSignatures(spec: DesignSpec) {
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

function pinLabels(spec: DesignSpec) {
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

export function DevBoard({ client, runId, spec, enabled, onState }: Props) {
  const [resp, setResp] = useState<BoardResponse | null>(null);
  const [events, setEvents] = useState<BtnEvent[]>([]);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(4);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const [flash, setFlash] = useState<number | 'rst' | null>(null);
  const seq = useRef(0);
  const labels = useMemo(() => pinLabels(spec), [spec]);
  const sigs = useMemo(() => stateSignatures(spec), [spec]);

  const fetchBoard = useCallback(
    async (cycles: number, evs: BtnEvent[]) => {
      const my = ++seq.current;
      setBusy(true);
      try {
        const r = await client.board(runId, { cycles, btn_events: evs });
        if (my === seq.current) {
          setResp(r);
          setErr(undefined);
        }
      } catch (e) {
        if (my === seq.current) setErr(`Board simulation failed: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        if (my === seq.current) setBusy(false);
      }
    },
    [client, runId],
  );

  useEffect(() => {
    if (enabled) fetchBoard(CHUNK, []);
  }, [enabled, fetchBoard]);

  const total = resp?.led.length ?? 0;

  // 播放：每 tick 前進一個 cycle，快到尾端時向後端多要一段
  useEffect(() => {
    if (!playing || !resp) return;
    const id = window.setInterval(() => {
      setCursor((c) => Math.min(c + 1, Math.max(0, total - 1)));
    }, 1000 / speed);
    return () => window.clearInterval(id);
  }, [playing, speed, resp, total]);

  useEffect(() => {
    if (!resp || busy) return;
    if (cursor >= total - 16 && total < MAX_CYCLES) fetchBoard(Math.min(MAX_CYCLES, total + CHUNK), events);
    if (cursor >= total - 1 && total >= MAX_CYCLES) setPlaying(false);
  }, [cursor, total, resp, busy, events, fetchBoard]);

  const press = useCallback(
    (btn: number) => {
      if (!enabled || !resp) return;
      setFlash(btn);
      window.setTimeout(() => setFlash(null), 180);
      const at = cursor;
      if (events.some((e) => e.cycle === at && e.btn === btn)) return;
      // 這個 cycle 之後的舊事件丟掉：使用者正在「改寫未來」
      const evs = [...events.filter((e) => e.cycle < at || (e.cycle === at && e.btn !== btn)), { cycle: at, btn }];
      setEvents(evs);
      setPlaying(true);
      fetchBoard(Math.max(total, at + 64), evs);
    },
    [enabled, resp, cursor, events, total, fetchBoard],
  );

  const reset = useCallback(() => {
    setFlash('rst');
    window.setTimeout(() => setFlash(null), 180);
    setEvents([]);
    setCursor(0);
    setPlaying(true);
    fetchBoard(CHUNK, []);
  }, [fetchBoard]);

  // 鍵盤：1–4 = BTN0–3，R = reset，P = play/pause
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key >= '1' && e.key <= '4') press(Number(e.key) - 1);
      else if (e.key === 'r' || e.key === 'R') reset();
      else if (e.key === 'p' || e.key === 'P') setPlaying((p) => !p);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press, reset]);

  const c = Math.min(cursor, Math.max(0, total - 1));
  const led = resp?.led[c] ?? 0;
  const hex0 = resp?.hex0[c] ?? 0;
  const hex1 = resp?.hex1[c] ?? 0;

  const inferred = useMemo(() => {
    if (!resp) return undefined;
    const m = sigs.filter(
      (s) =>
        (led & s.ledMask) === s.led && (s.hex0 === undefined || s.hex0 === hex0) && (s.hex1 === undefined || s.hex1 === hex1),
    );
    return m.length === 1 ? m[0].state : undefined;
  }, [resp, sigs, led, hex0, hex1]);

  useEffect(() => onState?.(inferred), [inferred, onState]);

  const pressedAt = (b: number) => events.some((e) => e.btn === b && e.cycle === c);

  return (
    <div className={`devboard${enabled ? '' : ' off'}`}>
      <svg viewBox="0 0 640 430" className="pcb" role="group" aria-label="Virtual development board">
        <defs>
          <radialGradient id="led-glow">
            <stop offset="0" stopColor="var(--led-on)" stopOpacity="0.9" />
            <stop offset="1" stopColor="var(--led-on)" stopOpacity="0" />
          </radialGradient>
          <pattern id="pcb-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" className="pcb-hatch" />
          </pattern>
        </defs>
        <rect x="4" y="4" width="632" height="422" rx="18" className="pcb-base" />
        <rect x="4" y="4" width="632" height="422" rx="18" fill="url(#pcb-hatch)" opacity="0.5" />
        {[
          [24, 24],
          [616, 24],
          [24, 406],
          [616, 406],
        ].map(([x, y]) => (
          <g key={`${x}-${y}`}>
            <circle cx={x} cy={y} r="9" className="pcb-ring" />
            <circle cx={x} cy={y} r="4.5" className="pcb-hole" />
          </g>
        ))}

        {/* 裝飾用銅箔走線 */}
        <g className="traces">
          <path d="M470 186 V214 H520 V236" />
          <path d="M430 186 V206 H60 V236" />
          <path d="M450 186 V200 H140 V236" />
          <path d="M490 186 V224 H340 V236" />
          <path d="M394 110 H286 V98" />
          <path d="M394 130 H196" />
          <path d="M546 120 H590 V330 H560" />
          <path d="M546 150 H574 V300 H400 V330" />
        </g>

        <text x="44" y="34" className="silk silk-title">P→S DEV-1</text>
        <text x="596" y="34" className="silk" textAnchor="end">rev A · 1 Hz–16 Hz clk</text>

        {/* 七段顯示器 HEX1 HEX0 */}
        <SevenSeg x={60} y={56} pattern={enabled ? hex1 : 0} label="HEX1" sig={labels.hex1} />
        <SevenSeg x={170} y={56} pattern={enabled ? hex0 : 0} label="HEX0" sig={labels.hex0} />

        {/* 晶片 */}
        <g className="chip">
          {Array.from({ length: 8 }, (_, i) => (
            <g key={i}>
              <rect x={410 + i * 16} y={50} width={6} height={12} className="chip-pin" />
              <rect x={410 + i * 16} y={174} width={6} height={12} className="chip-pin" />
              <rect x={382} y={78 + i * 12} width={12} height={6} className="chip-pin" />
              <rect x={534} y={78 + i * 12} width={12} height={6} className="chip-pin" />
            </g>
          ))}
          <rect x="394" y="62" width="140" height="112" rx="5" className="chip-body" />
          <circle cx="408" cy="76" r="4" className="chip-dot" />
          <text x="464" y="112" textAnchor="middle" className="chip-text">fsm_core</text>
          <text x="464" y="132" textAnchor="middle" className="chip-sub">{spec.name}</text>
          <text x="464" y="198" textAnchor="middle" className="silk">U1</text>
        </g>

        {/* LEDs：左邊是 LED7 */}
        {Array.from({ length: 8 }, (_, i) => {
          const bit = 7 - i;
          const on = enabled && ((led >> bit) & 1) === 1;
          const x = 60 + i * 74;
          return (
            <g key={bit} className={`led${on ? ' on' : ''}${labels.led[bit] ? ' used' : ''}`}>
              {on && <circle cx={x} cy={256} r="26" fill="url(#led-glow)" />}
              <rect x={x - 11} y={244} width="22" height="24" rx="4" className="led-body" />
              <rect x={x - 7} y={248} width="14" height="16" rx="3" className="led-lens" />
              <text x={x} y={286} textAnchor="middle" className="silk">LED{bit}</text>
              {labels.led[bit] && (
                <text x={x} y={302} textAnchor="middle" className="sig">{labels.led[bit]}</text>
              )}
            </g>
          );
        })}

        {/* RESET */}
        <BoardButton x={70} y={360} label="RST" sig="rst_n" kind="reset" down={flash === 'rst'} onPress={reset} disabled={!enabled} />

        {/* BTN3..BTN0 */}
        {[3, 2, 1, 0].map((b, i) => (
          <BoardButton
            key={b}
            x={290 + i * 96}
            y={360}
            label={`BTN${b}`}
            sig={labels.btn[b]}
            down={flash === b || pressedAt(b)}
            onPress={() => press(b)}
            disabled={!enabled}
            hotkey={String(b + 1)}
          />
        ))}
      </svg>

      {/* 手機版：板子縮很小時，另外提供大顆的觸控按鈕 */}
      <div className="touchpad" aria-hidden="true">
        <button tabIndex={-1} className="tp reset" onPointerDown={(e) => { e.preventDefault(); reset(); }} disabled={!enabled}>
          RST
        </button>
        {[3, 2, 1, 0].map((b) => (
          <button
            key={b}
            tabIndex={-1}
            className={`tp${labels.btn[b] ? ' used' : ''}`}
            onPointerDown={(e) => {
              e.preventDefault();
              press(b);
            }}
            disabled={!enabled}
          >
            BTN{b}
            {labels.btn[b] && <span>{labels.btn[b]}</span>}
          </button>
        ))}
      </div>

      <div className="board-controls">
        <button className="btn-icon" onClick={() => setPlaying((p) => !p)} disabled={!enabled || !resp} aria-label={playing ? 'Pause clock' : 'Run clock'}>
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <button
          className="btn-icon"
          onClick={() => {
            setPlaying(false);
            setCursor((x) => Math.min(x + 1, total - 1));
          }}
          disabled={!enabled || !resp}
          aria-label="Step one clock cycle"
        >
          <StepIcon />
        </button>
        <label className="speed">
          <span>Clock</span>
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} disabled={!enabled}>
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s} Hz
              </option>
            ))}
          </select>
        </label>
        <div className="scrub">
          <input
            type="range"
            min={0}
            max={Math.max(0, total - 1)}
            value={c}
            onChange={(e) => {
              setPlaying(false);
              setCursor(Number(e.target.value));
            }}
            disabled={!enabled || !resp}
            aria-label="Clock cycle"
          />
          <div className="scrub-marks" aria-hidden>
            {events.map((e) => (
              <span key={`${e.cycle}-${e.btn}`} style={{ left: `${(e.cycle / Math.max(1, total - 1)) * 100}%` }} title={`BTN${e.btn} @ ${e.cycle}`} />
            ))}
          </div>
        </div>
        <output className="cycle">
          cycle <b>{c}</b>
          {inferred && (
            <>
              {' '}
              · state <b>{inferred}</b>
            </>
          )}
        </output>
      </div>
      {err && <p className="error-line">{err}</p>}
      {!enabled && <p className="board-off">The design never passed its testbench, so the board stays powered off.</p>}
      {enabled && (
        <p className="board-hint">
          Press a button (or keys 1–4) while the clock runs. Each press is sent to the simulator as a one-cycle pulse.
        </p>
      )}
    </div>
  );
}

// 七段：bit0=a … bit6=g
const SEG_PATHS = [
  'M12 4 h36 l-6 7 h-24 z', // a
  'M50 6 l0 0 l0 50 l-7 -6 v-38 z', // b
  'M50 64 v50 l-7 -7 v-37 z', // c
  'M12 116 h36 l-6 -7 h-24 z', // d
  'M10 64 v50 l7 -7 v-37 z', // e
  'M10 6 v50 l7 -6 v-38 z', // f
  'M13 60 l6 -5 h22 l6 5 l-6 5 h-22 z', // g
];

function SevenSeg({ x, y, pattern, label, sig }: { x: number; y: number; pattern: number; label: string; sig?: string }) {
  return (
    <g transform={`translate(${x} ${y})`} className="sevenseg">
      <rect x="-8" y="-6" width="96" height="140" rx="6" className="seg-housing" />
      <g transform="translate(14 4) skewX(-6)">
        {SEG_PATHS.map((d, i) => (
          <path key={i} d={d} className={isSegmentOn(pattern, i) ? 'seg on' : 'seg'} />
        ))}
      </g>
      <circle cx="78" cy="122" r="3.5" className="seg" />
      <text x="40" y="152" textAnchor="middle" className="silk">{label}</text>
      {sig && (
        <text x="40" y="168" textAnchor="middle" className="sig">{sig}</text>
      )}
    </g>
  );
}

function BoardButton({
  x,
  y,
  label,
  sig,
  down,
  onPress,
  disabled,
  kind,
  hotkey,
}: {
  x: number;
  y: number;
  label: string;
  sig?: string;
  down: boolean;
  onPress: () => void;
  disabled: boolean;
  kind?: 'reset';
  hotkey?: string;
}) {
  return (
    <g
      className={`pushbtn${down ? ' down' : ''}${kind === 'reset' ? ' reset' : ''}${sig ? ' used' : ''}`}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={`${label}${sig ? ` (${sig})` : ''}${hotkey ? `, key ${hotkey}` : ''}`}
      aria-disabled={disabled}
      onPointerDown={(e) => {
        e.preventDefault();
        if (!disabled) onPress();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          if (!disabled) onPress();
        }
      }}
    >
      <rect x={x - 26} y={y - 26} width="52" height="52" rx="6" className="btn-base" />
      <circle cx={x - 20} cy={y - 20} r="2.5" className="btn-leg" />
      <circle cx={x + 20} cy={y - 20} r="2.5" className="btn-leg" />
      <circle cx={x - 20} cy={y + 20} r="2.5" className="btn-leg" />
      <circle cx={x + 20} cy={y + 20} r="2.5" className="btn-leg" />
      <circle cx={x} cy={y} r="15" className="btn-cap" />
      <text x={x + 32} y={y - 12} className="silk">{label}</text>
      {sig && (
        <text x={x + 32} y={y + 6} className="sig">{sig}</text>
      )}
      {hotkey && (
        <text x={x + 32} y={y + 22} className="silk dim">key {hotkey}</text>
      )}
    </g>
  );
}

const PlayIcon = () => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
    <path d="M6 4 L16 10 L6 16 Z" fill="currentColor" />
  </svg>
);
const PauseIcon = () => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
    <rect x="5" y="4" width="3.5" height="12" fill="currentColor" />
    <rect x="11.5" y="4" width="3.5" height="12" fill="currentColor" />
  </svg>
);
const StepIcon = () => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
    <path d="M4 4 L12 10 L4 16 Z" fill="currentColor" />
    <rect x="13" y="4" width="3" height="12" fill="currentColor" />
  </svg>
);
