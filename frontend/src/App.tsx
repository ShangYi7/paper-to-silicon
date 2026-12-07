import { useCallback, useEffect, useMemo, useState } from 'react';
import { getClient } from './lib/api';
import { useRun } from './lib/useRun';
import { EXAMPLES, type ExampleId } from './examples';
import { Uploader } from './components/Uploader';
import { PipelineRail } from './components/PipelineRail';
import { StateDiagram } from './components/StateDiagram';
import { RepairTimeline } from './components/RepairTimeline';
import { Waveform } from './components/Waveform';
import { DevBoard } from './components/DevBoard';
import { ThemeToggle } from './components/ThemeToggle';
import type { WaveJson } from './types';

function modeHref(mock: boolean) {
  const u = new URL(window.location.href);
  if (mock) u.searchParams.set('mock', '1');
  else u.searchParams.set('mock', '0');
  return u.pathname + u.search;
}

function useElapsed(start?: number, end?: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!start || end) return;
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, [start, end]);
  if (!start) return 0;
  return ((end ?? now) - start) / 1000;
}

export default function App() {
  const client = useMemo(() => getClient(), []);
  const { state: run, start, attach, reset } = useRun(client);
  const [wave, setWave] = useState<WaveJson>();
  const [waveErr, setWaveErr] = useState<string>();
  const [boardState, setBoardState] = useState<string>();
  const elapsed = useElapsed(run.startedAt, run.finishedAt);

  const runExample = useCallback(
    (id: ExampleId) => start({ exampleId: id, imageUrl: EXAMPLES[id].image, label: EXAMPLES[id].title }),
    [start],
  );
  const runFile = useCallback((file: File) => start({ file, imageUrl: URL.createObjectURL(file), label: file.name }), [start]);

  // ?example=traffic_light 直接開跑；?run=<id> 重開後端已存在的 run（拍影片時方便）
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const id = q.get('example') as ExampleId | null;
    const existing = q.get('run');
    if (existing && client.mode === 'live') {
      const ex = id && id in EXAMPLES ? EXAMPLES[id] : undefined;
      attach(existing, ex?.image ?? '/examples/traffic_light.png', ex?.title ?? `Run ${existing}`);
    } else if (id && id in EXAMPLES) runExample(id);
  }, [runExample, attach, client.mode]);

  useEffect(() => {
    setWave(undefined);
    setWaveErr(undefined);
    setBoardState(undefined);
    if (run.phase !== 'done' || !run.runId) return;
    client
      .vcd(run.runId)
      .then(setWave)
      .catch((e) => setWaveErr(`Could not load the waveform: ${e instanceof Error ? e.message : String(e)}`));
  }, [run.phase, run.runId, client]);

  const n = run.attempts.length;
  const summary =
    run.phase === 'done'
      ? run.passed
        ? n > 1
          ? `Fixed its own bugs in ${n} attempts`
          : 'Passed on the first try'
        : `Gave up after ${n} attempts`
      : run.phase === 'error'
        ? 'Stopped'
        : n === 0
          ? 'Writing Verilog and a testbench'
          : `Testing attempt ${run.stageAttempt}`;

  const codeStageStarted = run.visited.includes('rtl') || n > 0;

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href={client.mode === 'mock' ? modeHref(true) : '/'} onClick={(e) => { e.preventDefault(); reset(); }}>
          <BrandMark />
          <span className="brand-name">Paper → Silicon</span>
        </a>
        <nav className="topbar-right">
          <a className={`mode-chip ${client.mode}`} href={modeHref(client.mode !== 'mock')} title="Switch data source">
            <span className="dot" aria-hidden />
            {client.mode === 'mock' ? 'Demo data' : 'Live backend'}
          </a>
          <ThemeToggle />
        </nav>
      </header>

      {run.phase === 'idle' ? (
        <main className="intro">
          <section className="intro-copy">
            <h1>
              Draw a state machine.
              <br />
              Get a working circuit.
            </h1>
            <p className="lede">
              Photograph a hand-drawn FSM. A vision model reads it, a code model writes Verilog and a testbench, the simulator
              checks it, and when it fails the model reads the error and fixes its own code. Then you can play with the result
              on a virtual board.
            </p>
            <ol className="how">
              <li>
                <b>Read</b> the sketch into states, transitions and outputs
              </li>
              <li>
                <b>Write</b> Verilog plus a self-checking testbench
              </li>
              <li>
                <b>Simulate</b> with Icarus Verilog, and repair up to four times
              </li>
              <li>
                <b>Play</b> with it: press buttons, watch LEDs
              </li>
            </ol>
            <p className="fineprint">
              All models run locally through Ollama ({'qwen2.5vl:7b'} and {'qwen2.5-coder:7b'}). Works for synchronous Moore
              and Mealy machines and small counters.
            </p>
          </section>
          <Uploader onFile={runFile} onExample={runExample} />
        </main>
      ) : (
        <main className="run">
          <div className="run-bar">
            <PipelineRail run={run} />
            <div className="run-bar-side">
              <span className="elapsed" aria-label="Elapsed time">
                {elapsed.toFixed(1)} s
              </span>
              <button className="btn ghost" onClick={reset}>
                New sketch
              </button>
            </div>
          </div>

          {run.phase === 'error' && (
            <div className="error-card" role="alert">
              <p>
                <b>The run stopped.</b> {run.error}
              </p>
              <div className="error-actions">
                <button className="btn" onClick={reset}>
                  Try another sketch
                </button>
                {client.mode === 'live' && (
                  <a className="btn ghost" href={modeHref(true)}>
                    Use demo data instead
                  </a>
                )}
              </div>
            </div>
          )}

          <section className="sheet read" aria-labelledby="read-h">
            <header className="sheet-head">
              <h2 id="read-h">What the AI read</h2>
              <p className="sheet-sub">Your photo on the left, the structured spec it extracted on the right.</p>
            </header>
            <div className="read-grid">
              <figure className="photo">
                <span className="tape tape-l" aria-hidden />
                <span className="tape tape-r" aria-hidden />
                <img src={run.imageUrl} alt={`Uploaded sketch: ${run.sourceLabel}`} />
                <figcaption className="hand">{run.sourceLabel}</figcaption>
              </figure>
              <div className="spec-view">
                {run.spec ? (
                  <>
                    <StateDiagram spec={run.spec} active={boardState} />
                    <SpecFacts spec={run.spec} warnings={run.warnings} />
                  </>
                ) : (
                  <div className="reading">
                    <span className="scanline" aria-hidden />
                    <p className="hand">reading the sketch…</p>
                  </div>
                )}
              </div>
            </div>
          </section>

          {codeStageStarted && (
            <section className="sheet repairs" aria-labelledby="rep-h">
              <header className="sheet-head">
                <h2 id="rep-h">{summary}</h2>
                <p className="sheet-sub">
                  Every attempt is compiled and run against the testbench. Failures go back to the model with the exact error.
                </p>
              </header>
              <RepairTimeline attempts={run.attempts} running={run.phase === 'running'} />
            </section>
          )}

          {run.phase === 'done' && run.spec && run.runId && (
            <section className="sheet bench" aria-labelledby="bench-h">
              <header className="sheet-head">
                <h2 id="bench-h">Try it on the board</h2>
                <p className="sheet-sub">Your design, wired to buttons and lights. The highlighted state follows the board.</p>
              </header>
              <div className="bench-grid">
                <DevBoard client={client} runId={run.runId} spec={run.spec} enabled={!!run.passed} onState={setBoardState} />
                <aside className="bench-side">
                  <StateDiagram spec={run.spec} active={boardState} />
                  <TitleBlock name={run.spec.name} attempts={n} passed={!!run.passed} seconds={elapsed} mode={client.mode} />
                </aside>
              </div>
              <div className="wave-block">
                <h3>Testbench waveform</h3>
                {waveErr ? <p className="muted pad">{waveErr}</p> : <Waveform wave={wave} />}
              </div>
            </section>
          )}
        </main>
      )}

      <footer className="foot">
        <p>
          Built for AI OpenBuild 2026. Local models via Ollama, simulation by Icarus Verilog, waveforms by WaveDrom.
        </p>
      </footer>
    </div>
  );
}

function SpecFacts({ spec, warnings }: { spec: import('./types').DesignSpec; warnings: string[] }) {
  return (
    <div className="facts">
      <dl>
        <div>
          <dt>Module</dt>
          <dd>
            <code>{spec.name}</code> <span className="muted">({spec.kind})</span>
          </dd>
        </div>
        <div>
          <dt>Inputs</dt>
          <dd>{spec.inputs.map((p) => <code key={p.name}>{p.width > 1 ? `${p.name}[${p.width - 1}:0]` : p.name}</code>)}</dd>
        </div>
        <div>
          <dt>Outputs</dt>
          <dd>{spec.outputs.map((p) => <code key={p.name}>{p.width > 1 ? `${p.name}[${p.width - 1}:0]` : p.name}</code>)}</dd>
        </div>
        <div>
          <dt>Wiring</dt>
          <dd>
            {Object.entries(spec.board_map).map(([k, v]) => (
              <code key={k}>
                {k} → {v}
              </code>
            ))}
          </dd>
        </div>
      </dl>
      {spec.notes && <p className="margin-note">AI's note: {spec.notes}</p>}
      {warnings.map((w) => (
        <p key={w} className="margin-note warn">
          Checker: {w}
        </p>
      ))}
    </div>
  );
}

function TitleBlock({ name, attempts, passed, seconds, mode }: { name: string; attempts: number; passed: boolean; seconds: number; mode: string }) {
  return (
    <table className="titleblock">
      <tbody>
        <tr>
          <th>Design</th>
          <td colSpan={3}>
            <code>{name}</code>
          </td>
        </tr>
        <tr>
          <th>Read by</th>
          <td>qwen2.5vl:7b</td>
          <th>Written by</th>
          <td>qwen2.5-coder:7b</td>
        </tr>
        <tr>
          <th>Checked by</th>
          <td>iverilog</td>
          <th>Revision</th>
          <td>{attempts}</td>
        </tr>
        <tr>
          <th>Result</th>
          <td className={passed ? 'ok' : 'bad'}>{passed ? 'Pass' : 'Fail'}</td>
          <th>Time</th>
          <td>
            {seconds.toFixed(1)} s{mode === 'mock' ? ' (replay)' : ''}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

function BrandMark() {
  return (
    <svg viewBox="0 0 40 24" width="40" height="24" aria-hidden className="brand-mark">
      <path d="M3 18 C6 6, 12 4, 16 12 S 22 20, 24 12" className="bm-pencil" />
      <path d="M24 12 H30 M30 6 V18 M30 6 H37 M30 18 H37" className="bm-trace" />
      <circle cx="24" cy="12" r="2.4" className="bm-via" />
    </svg>
  );
}
