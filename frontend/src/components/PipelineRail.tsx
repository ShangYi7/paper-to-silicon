import { t, message } from '../i18n';
import type { MessageKey } from '../i18n/messages';
// Pipeline strip：五個分隔的格子，每格顯示這一站花了多久；進行中的那格底下有一條會走動的 2px 線
import type { RunState } from '../lib/useRun';
import { stageDurations } from '../lib/runFacts';
import type { StageName } from '../types';
import { IconCheck, IconX } from './Icons';

const STEPS: { key: StageName; label: MessageKey; tool: MessageKey | 'Icarus Verilog' }[] = [
  { key: 'vision', label: 'Read sketch', tool: 'Vision model' },
  { key: 'confirm', label: 'Check spec', tool: 'You' },
  { key: 'rtl', label: 'Write Verilog', tool: 'Code model' },
  { key: 'sim', label: 'Simulate', tool: 'Icarus Verilog' },
  { key: 'repair', label: 'Repair', tool: 'Code model' },
  { key: 'done', label: 'Ready', tool: 'Virtual board' },
];

type Status = 'todo' | 'current' | 'done' | 'skipped' | 'failed';

export function PipelineRail({ run }: { run: RunState }) {
  const times = stageDurations(run);
  const repairs = run.stageLog.filter((l) => l.stage === 'repair').length;
  const sims = run.stageLog.filter((l) => l.stage === 'sim').length;
  return (
    <ol className="strip" aria-label={t('Pipeline')}>
      {STEPS.map((step) => {
        const visited = run.visited.includes(step.key);
        let status: Status = 'todo';
        if ((run.phase === 'running' || run.phase === 'confirm') && run.stage === step.key) status = 'current';
        else if (visited) status = 'done';
        // 確認步驟被跳過（auto-confirm 或舊的 run）
        if (step.key === 'confirm' && !visited && run.visited.includes('rtl')) status = 'skipped';
        if (step.key === 'repair' && run.phase === 'done' && !visited) status = 'skipped';
        if (run.phase === 'error' && run.stage === step.key) status = 'failed';
        if (step.key === 'done' && run.phase === 'done' && !run.passed) status = 'failed';

        const duration = times[step.key];
        let detail: string = step.tool;
        if (status === 'skipped') detail = step.key === 'confirm' ? t('Skipped') : t('Not needed');
        else if (step.key === 'repair' && repairs > 0) detail = `${repairs} ${repairs === 1 ? 'fix' : 'fixes'}`;
        else if (step.key === 'sim' && sims > 1) detail = t('{0} runs', [sims]);
        else if (step.key === 'done' && status === 'failed') detail = 'No passing design';
        else if (step.key === 'confirm' && status === 'current') detail = 'Waiting for you';
        else if (step.key === 'confirm' && status === 'done') detail = run.edited ? t('Edited') : t('Confirmed as read');

        return (
          <li key={step.key} className={`strip-cell ${status}`} aria-current={status === 'current' ? 'step' : undefined}>
            <span className="strip-top">
              <span className="strip-mark" aria-hidden="true">
                {status === 'done' && <IconCheck size={12} />}
                {status === 'failed' && <IconX size={12} />}
              </span>
              <span className="strip-label">{t(step.label)}</span>
              {duration !== undefined && step.key !== 'done' && <span className="strip-time num">{duration.toFixed(1)} s</span>}
            </span>
            <span className="strip-detail">{message(detail)}</span>
            <span className="strip-line" aria-hidden="true" />
          </li>
        );
      })}
    </ol>
  );
}
