// Pipeline 進度：像 PCB 走線上的焊盤，一站一站點亮
import type { RunState } from '../lib/useRun';
import type { StageName } from '../types';

const STEPS: { key: StageName; label: string; hint: string }[] = [
  { key: 'vision', label: 'Read sketch', hint: 'vision model' },
  { key: 'rtl', label: 'Write Verilog', hint: 'code model' },
  { key: 'sim', label: 'Simulate', hint: 'iverilog' },
  { key: 'repair', label: 'Repair', hint: 'code model' },
  { key: 'done', label: 'Ready', hint: 'board' },
];

export function PipelineRail({ run }: { run: RunState }) {
  const failedNow = run.phase === 'error';
  return (
    <ol className="rail" aria-label="Pipeline progress">
      {STEPS.map((step, i) => {
        const visited = run.visited.includes(step.key);
        const current = run.stage === step.key && run.phase === 'running';
        const skipped = step.key === 'repair' && run.phase === 'done' && !run.visited.includes('repair');
        let status = 'todo';
        if (current) status = 'current';
        else if (visited) status = 'done';
        if (skipped) status = 'skipped';
        if (failedNow && run.stage === step.key) status = 'failed';
        const showAttempt = (step.key === 'sim' || step.key === 'repair') && visited && run.stageAttempt > 1;
        return (
          <li key={step.key} className={`rail-step ${status}`} aria-current={current ? 'step' : undefined}>
            {i > 0 && <span className="rail-trace" aria-hidden />}
            <span className="rail-pad" aria-hidden>
              <span className="rail-via" />
            </span>
            <span className="rail-text">
              <span className="rail-label">{step.label}</span>
              <span className="rail-hint">
                {skipped ? 'not needed' : showAttempt ? `attempt ${run.stageAttempt}` : step.hint}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
