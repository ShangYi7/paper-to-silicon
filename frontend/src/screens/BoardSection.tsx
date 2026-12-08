// 板子區塊：useBoardSim（即時預測 + 批次送後端確認）接上板子畫面、狀態圖與 stimulus 紀錄
import type { RunClient } from '../lib/api';
import type { DesignSpec } from '../types';
import { useBoardSim, type BoardSim } from '../lib/useBoardSim';
import { BoardControls, DevBoard, pinLabels } from '../components/DevBoard';
import { StateDiagram } from '../components/StateDiagram';

interface Props {
  client: RunClient;
  runId: string;
  spec: DesignSpec;
  passed: boolean;
}

function StatusLine({ sim, mode }: { sim: BoardSim; mode: 'live' | 'mock' }) {
  const source = mode === 'mock' ? 'demo simulator' : 'RTL simulation';
  switch (sim.status) {
    case 'confirmed':
      return (
        <p className="sim-status ok" aria-live="polite">
          <span className="dot" aria-hidden="true" />
          Matches the {source} on cycles 0 to {Math.max(0, sim.checkedCycles - 1)}
        </p>
      );
    case 'mismatch':
      return (
        <p className="sim-status bad" role="status">
          <span className="dot" aria-hidden="true" />
          The {source} differs from the drawn spec at cycle {sim.mismatchAt}. The board shows the simulation.
        </p>
      );
    case 'error':
      return (
        <div className="sim-status bad" role="alert">
          <span className="dot" aria-hidden="true" />
          <span>Simulator request failed: {sim.error}. The board is running the spec model meanwhile.</span>
          <button className="btn small" onClick={sim.retry}>
            Retry
          </button>
        </div>
      );
    default:
      return (
        <p className="sim-status wait" aria-live="polite">
          <span className="dot" aria-hidden="true" />
          {sim.inflight ? `Checking with the ${source}` : 'Waiting to send presses'}
        </p>
      );
  }
}

export function BoardSection({ client, runId, spec, passed }: Props) {
  const sim = useBoardSim({ client, runId, spec, enabled: passed });
  const labels = pinLabels(spec);
  const confirmedKeys = new Set(sim.confirmedEvents.map((e) => `${e.cycle}:${e.btn}`));
  const recent = [...sim.events].reverse().slice(0, 6);

  return (
    <section className="panel board-panel span-12" aria-labelledby="board-h">
      <div className="panel-head">
        <h2 id="board-h" className="panel-title">
          Board
        </h2>
        {passed && <StatusLine sim={sim} mode={client.mode} />}
      </div>
      <div className="board-grid">
        <div className="board-main">
          <DevBoard spec={spec} sim={sim} enabled={passed} />
          {passed ? (
            <BoardControls sim={sim} enabled={passed} spec={spec} />
          ) : (
            <p className="block-msg">No attempt passed the testbench, so the board stays off.</p>
          )}
        </div>
        <aside className="board-side">
          <div className="side-block">
            <p className="side-label">
              State <span className="state-now">{passed ? (sim.state ?? 'unknown') : 'off'}</span>
            </p>
            <StateDiagram spec={spec} active={passed ? sim.state : undefined} compact />
          </div>
          <div className="side-block">
            <p className="side-label">Stimulus sent</p>
            {recent.length === 0 ? (
              <p className="side-empty">No presses yet. <span className="kbd-only">Click a button on the board or press 1 to 4.</span>
                <span className="touch-only">Tap a button on the board.</span></p>
            ) : (
              <table className="stim">
                <thead>
                  <tr>
                    <th scope="col">Cycle</th>
                    <th scope="col">Button</th>
                    <th scope="col">Checked</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((e) => {
                    const ok = confirmedKeys.has(`${e.cycle}:${e.btn}`);
                    return (
                      <tr key={`${e.cycle}-${e.btn}`}>
                        <td className="num">{e.cycle}</td>
                        <td>
                          BTN{e.btn}
                          {labels.btn[e.btn] && <span className="muted"> {labels.btn[e.btn]}</span>}
                        </td>
                        <td>
                          <span className={`pill ${ok ? 'pill-pos' : 'pill-neutral'}`}>{ok ? 'Confirmed' : 'Pending'}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {sim.events.length > recent.length && <p className="side-empty">{sim.events.length - recent.length} earlier presses not shown</p>}
          </div>
        </aside>
      </div>
    </section>
  );
}
