import { displaySource } from '../i18n/source';
import { t, message, errorMessage, warningMessage } from '../i18n';
// 執行頁：標題是模組名稱，下面一句 finding；左邊「模型讀到什麼」，右邊修正時間軸；完成後是 KPI、板子、波形。
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { RunClient } from '../lib/api';
import type { RunState } from '../lib/useRun';
import type { DesignSpec, WaveJson } from '../types';
import { checkCounts, runFinding } from '../lib/runFacts';
import { PipelineRail } from '../components/PipelineRail';
import { RepairTimeline } from '../components/RepairTimeline';
import { StateDiagram } from '../components/StateDiagram';
import { Waveform } from '../components/Waveform';
import { IconClock, IconDownload, IconPlus } from '../components/Icons';
import { BoardSection } from './BoardSection';
import { ConfirmStep } from './ConfirmStep';
import { mockMatchesRecording } from '../lib/api';
import { runSource } from '../examples';

const MAX_ATTEMPTS = 4;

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

const portName = (p: { name: string; width: number }) => (p.width > 1 ? `${p.name}[${p.width - 1}:0]` : p.name);

function SpecFacts({ spec, warnings, edited, noteLabel }: { spec: DesignSpec; warnings: string[]; edited?: boolean; noteLabel: string }) {
  return (
    <>
      {edited && <p className="note">{t("You edited the model's reading before the build.")}</p>}
      <table className="facts">
        <tbody>
          <tr>
            <th scope="row">{t('Kind')}</th>
            <td>{spec.kind === 'moore' ? t('Moore machine') : spec.kind === 'mealy' ? t('Mealy machine') : spec.kind}</td>
          </tr>
          <tr>
            <th scope="row">{t('Inputs')}</th>
            <td>
              {spec.inputs.map((p) => (
                <code key={p.name}>{portName(p)}</code>
              ))}
            </td>
          </tr>
          <tr>
            <th scope="row">{t('Outputs')}</th>
            <td>
              {spec.outputs.map((p) => (
                <code key={p.name}>{portName(p)}</code>
              ))}
            </td>
          </tr>
          <tr>
            <th scope="row">{t('Wiring')}</th>
            <td>
              {Object.entries(spec.board_map).map(([k, v]) => (
                <code key={k}>
                  {k} {t('to')} {v}
                </code>
              ))}
            </td>
          </tr>
        </tbody>
      </table>
      {spec.notes && (
        <p className="note">
          {message(noteLabel)}: {message(spec.notes)}
        </p>
      )}
      {warnings.map((w) => (
        <p key={w} className="note warn">
          {t('Spec check:')} {warningMessage(w)}
        </p>
      ))}
    </>
  );
}

function ReadSkeleton() {
  return (
    <div className="read-skel" aria-label={t('Reading the sketch')}>
      <div className="skel skel-diagram" />
      <div className="skel skel-line w60" />
      <div className="skel skel-line w80" />
      <div className="skel skel-line w40" />
    </div>
  );
}

interface Props {
  client: RunClient;
  run: RunState;
  onNew: () => void;
}

export function RunScreen({ client, run, onNew }: Props) {
  const elapsed = useElapsed(run.startedAt, run.finishedAt);
  const [wave, setWave] = useState<WaveJson>();
  const [waveErr, setWaveErr] = useState<string>();
  const [waveTry, setWaveTry] = useState(0);

  // run 結束後才取波形；runId 改變時清掉舊結果，避免舊回應蓋到新畫面
  useEffect(() => {
    setWave(undefined);
    setWaveErr(undefined);
    if (run.phase !== 'done' || !run.runId) return;
    let live = true;
    client
      .vcd(run.runId)
      .then((w) => live && setWave(w))
      .catch(() => live && setWaveErr('Could not load the waveform. Please retry.'));
    return () => {
      live = false;
    };
  }, [run.phase, run.runId, client, waveTry]);

  const sorted = useMemo(() => [...run.attempts].sort((a, b) => a.attempt - b.attempt), [run.attempts]);
  const last = sorted[sorted.length - 1];
  const finding = runFinding(run);
  const checks = last ? checkCounts(last) : undefined;
  const modelTime = sorted.reduce((s, a) => s + (a.duration_s ?? 0), 0);

  const fileName = `${(run.spec ?? run.visionSpec)?.name ?? 'design'}.v`;

  const download = useCallback(() => {
    if (!last) return;
    const url = URL.createObjectURL(new Blob([last.verilog], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [last, fileName]);

  const title = run.spec?.name ?? run.visionSpec?.name ?? (run.phase === 'error' ? t('Run stopped') : t('Reading sketch'));
  const confirming = run.phase === 'confirm' && !!run.visionSpec;
  // demo data：錄好的 build 是照原圖做的；使用者確認的 spec 不一樣時要講清楚，code 與波形不是照修改寫的
  const mockMismatch =
    client.mode === 'mock' && !!run.runId && !!run.spec && run.edited === true && !mockMatchesRecording(run.runId, run.spec);
  // demo 的每個畫面都標出資料來源：真實錄製（從正確 spec 開始）或手寫範例，不讓人誤以為模型正在現場跑
  const source = client.mode === 'mock' ? runSource(run.runId) : undefined;
  const readTitle = run.edited
    ? 'Spec you confirmed'
    : source?.scripted
      ? 'Spec in this sample'
      : source?.fromCorrectSpec
        ? 'Spec given to the code model'
        : 'What the model read';
  const noteLabel = source?.scripted ? 'Sample note' : source?.fromCorrectSpec ? 'Spec note' : 'Model note';
  const codeStarted = run.visited.includes('rtl') || sorted.length > 0;

  return (
    <div className="screen run">
      <header className="page-head">
        <div className="page-head-text">
          <h1>
            <span className={run.spec || run.visionSpec ? 'mono-title' : undefined}>{title}</span>
            {confirming && <span className="pill pill-neutral">{t('Waiting for you')}</span>}
            {source && <span className={`pill source-pill${source.scripted ? ' scripted' : ''}`}>{message(source.label)}</span>}
            {run.phase === 'done' && (
              <span className={`pill ${run.passed ? 'pill-pos' : 'pill-neg'}`}>{run.passed ? t('Passed') : t('Failed')}</span>
            )}
          </h1>
          <p className="page-sub" aria-live="polite">
            {finding.text}
            {finding.change && (
              <>
                {' '}
                <code className="inline-code del">{finding.change.from}</code> {t('became')}{' '}
                <code className="inline-code add">{finding.change.to}</code>
              </>
            )}
          </p>
        </div>
        <div className="page-actions">
          <span className="elapsed num" aria-label={t('Elapsed time')}>
            <IconClock size={14} />
            {elapsed.toFixed(1)} s{client.mode === 'mock' ? t(' replay') : ''}
          </span>
          <button className="btn" onClick={download} disabled={!last}>
            <IconDownload size={14} />
            {t('Download')} {fileName}
          </button>
          <button className="btn primary" onClick={onNew}>
            <IconPlus size={14} />
            {t('New run')}{' '}
          </button>
        </div>
      </header>

      <PipelineRail run={run} />

      {run.reconnecting && (
        <p className="conn-note" role="status">
          {t('Reconnecting to the backend. Your edits stay on this page.')}{' '}
        </p>
      )}

      {mockMismatch && (
        <p className="note warn demo-note">
          {t(
            "Demo data replays a build recorded for the drawing. Your spec is a different circuit, so the code and waveform below don't reflect your edits. The board follows your spec.",
          )}{' '}
        </p>
      )}

      {run.phase === 'error' && (
        <div className="alert" role="alert">
          <p>
            <b>{t('The run stopped.')}</b> {errorMessage(run.error)}
          </p>
          <div className="alert-actions">
            <button className="btn" onClick={onNew}>
              {t('Start a new run')}{' '}
            </button>
            {client.mode === 'live' && (
              <a className="btn" href="?mock=1">
                {t('Use demo data')}{' '}
              </a>
            )}
          </div>
        </div>
      )}

      {run.phase === 'done' && (
        <dl className="kpis">
          <div>
            <dt>{t('Result')}</dt>
            <dd className={run.passed ? 'pos' : 'neg'}>{run.passed ? t('Pass') : t('Fail')}</dd>
          </div>
          <div>
            <dt>{t('Attempts used')}</dt>
            <dd className="num">
              {sorted.length}
              <small>
                {' '}
                {t('of')} {MAX_ATTEMPTS}
              </small>
            </dd>
          </div>
          <div>
            <dt>{t('Testbench checks')}</dt>
            <dd className="num">
              {checks ? (
                <>
                  {checks.passed}
                  <small>
                    {' '}
                    {t('of')} {checks.total}
                  </small>
                </>
              ) : last?.passed ? (
                t('All')
              ) : (
                t('None')
              )}
            </dd>
          </div>
          <div>
            <dt>{source?.scripted ? t('Scripted model time') : source ? t('Recorded model time') : t('Model time')}</dt>
            <dd className="num">
              {modelTime.toFixed(1)}
              <small> s</small>
            </dd>
          </div>
        </dl>
      )}

      <div className="run-grid">
        {confirming ? (
          <ConfirmStep key={run.runId} client={client} run={run} onNew={onNew} />
        ) : (
          <>
            <section className="panel span-5" aria-labelledby="read-h">
              <h2 id="read-h" className="panel-title">
                {message(readTitle)}
              </h2>
              <figure className="photo">
                <img src={run.imageUrl} alt={t('Uploaded sketch: {0}', [displaySource(run) ?? ''])} />
                <figcaption>{displaySource(run)}</figcaption>
              </figure>
              {run.spec ? (
                <div className="spec-view">
                  <StateDiagram spec={run.spec} />
                  <SpecFacts spec={run.spec} warnings={run.warnings} edited={run.edited} noteLabel={message(noteLabel)} />
                </div>
              ) : run.phase === 'error' ? (
                <p className="block-msg">{t('No spec was read from this photo.')}</p>
              ) : (
                <ReadSkeleton />
              )}
            </section>

            <section className="panel span-7" aria-labelledby="att-h">
              <div className="panel-head">
                <h2 id="att-h" className="panel-title">
                  {t('Attempts')}{' '}
                </h2>
                <span className="panel-meta num">
                  {sorted.length} {t('of')} {MAX_ATTEMPTS}
                </span>
              </div>
              {codeStarted ? (
                <RepairTimeline
                  attempts={run.attempts}
                  running={run.phase === 'running'}
                  maxAttempts={MAX_ATTEMPTS}
                  scripted={source?.scripted}
                />
              ) : (
                <p className="block-msg">
                  {run.phase === 'error' ? t('No code was written.') : t('The code model starts after you confirm the spec.')}
                </p>
              )}
            </section>
          </>
        )}

        {run.phase === 'done' && run.spec && run.runId && (
          <BoardSection key={run.runId} client={client} runId={run.runId} spec={run.spec} passed={!!run.passed} />
        )}

        {run.phase === 'done' && run.runId && (
          <section className="panel span-12" aria-labelledby="wave-h">
            <h2 id="wave-h" className="panel-title">
              {t('Testbench waveform')}{' '}
            </h2>
            <Waveform wave={wave} error={waveErr} onRetry={() => setWaveTry((n) => n + 1)} />
          </section>
        )}
      </div>
    </div>
  );
}
