import { t, message } from '../i18n';
// Repair timeline：每次嘗試一列，失敗時顯示「錯誤送回模型」的接線，最新一列自動展開。
// 新進來的嘗試會滑入；在「What changed」裡，被刪的行先劃掉、新增的行再落下（只有新抵達的那次播放）。
import { useEffect, useMemo, useRef, useState } from 'react';
import { diffLines } from 'diff';
import type { AttemptEvent } from '../types';
import { tokenizeLine } from '../lib/verilogTokens';
import { KIND_LABEL, attemptHeadline, attemptSummary } from '../lib/runFacts';
import { IconCheck, IconReturn, IconX } from './Icons';

type Tab = 'diff' | 'log' | 'code' | 'testbench';

function Code({ code }: { code: string }) {
  const lines = useMemo(() => {
    const ls = code.split('\n');
    if (ls[ls.length - 1] === '') ls.pop();
    return ls.map(tokenizeLine);
  }, [code]);
  return (
    <pre className="code">
      <code>
        {lines.map((toks, i) => (
          <span className="code-line" key={i}>
            <span className="ln" aria-hidden="true">
              {i + 1}
            </span>
            <span>
              {toks.length === 0
                ? ' '
                : toks.map((t, j) =>
                    t.k === 'txt' ? (
                      t.t
                    ) : (
                      <span key={j} className={`tk-${t.k}`}>
                        {t.t}
                      </span>
                    ),
                  )}
            </span>
          </span>
        ))}
      </code>
    </pre>
  );
}

type Row = { t: 'add' | 'del' | 'ctx' | 'gap'; text: string; order: number };

function Diff({ before, after }: { before: string; after: string }) {
  const rows = useMemo(() => {
    const parts = diffLines(before, after);
    const out: Row[] = [];
    let del = 0;
    let add = 0;
    parts.forEach((p, idx) => {
      const ls = p.value.replace(/\n$/, '').split('\n');
      if (p.removed) {
        ls.forEach((text) => out.push({ t: 'del', text, order: del++ }));
        return;
      }
      if (p.added) {
        ls.forEach((text) => out.push({ t: 'add', text, order: add++ }));
        return;
      }
      // 只顯示變動附近 3 行 context
      const first = idx === 0;
      const last = idx === parts.length - 1;
      if (ls.length <= 6) ls.forEach((text) => out.push({ t: 'ctx', text, order: 0 }));
      else {
        if (!first) ls.slice(0, 3).forEach((text) => out.push({ t: 'ctx', text, order: 0 }));
        out.push({ t: 'gap', text: `${ls.length - (first || last ? 3 : 6)} unchanged lines`, order: 0 });
        if (!last) ls.slice(-3).forEach((text) => out.push({ t: 'ctx', text, order: 0 }));
      }
    });
    return out;
  }, [before, after]);

  if (!rows.some((r) => r.t === 'add' || r.t === 'del'))
    return <p className="block-msg">{t('design.v is the same as the previous attempt.')}</p>;
  return (
    <pre className="code diff">
      <code>
        {rows.map((r, i) => (
          <span key={i} className={`diff-row d-${r.t}`} style={{ ['--i' as string]: r.order }}>
            <span className="diff-sign" aria-hidden="true">
              {r.t === 'add' ? '+' : r.t === 'del' ? '−' : ''}
            </span>
            {r.t === 'gap' ? <em>{message(r.text)}</em> : <span className="diff-text">{r.text || ' '}</span>}
          </span>
        ))}
      </code>
    </pre>
  );
}

function Log({ a }: { a: AttemptEvent }) {
  const text = [a.compile_log && `$ iverilog -g2012 design.v tb.v\n${a.compile_log}`, a.sim_log && `$ vvp a.out\n${a.sim_log}`]
    .filter(Boolean)
    .join('\n\n');
  return (
    <pre className="code log">
      <code>
        {(text || t('No output.')).split('\n').map((l, i) => (
          <span
            key={i}
            className={
              /FAIL|error|syntax|give up/i.test(l) ? 'log-bad' : /PASS/.test(l) ? 'log-good' : l.startsWith('$') ? 'log-cmd' : undefined
            }
          >
            {l || ' '}
            {'\n'}
          </span>
        ))}
      </code>
    </pre>
  );
}

interface CardProps {
  a: AttemptEvent;
  prev?: AttemptEvent;
  open: boolean;
  fresh: boolean;
  onToggle: () => void;
}

function AttemptRow({ a, prev, open, fresh, onToggle }: CardProps) {
  const [tab, setTab] = useState<Tab>(prev ? 'diff' : a.passed ? 'code' : 'log');
  const h = attemptHeadline(a);
  const bodyId = `attempt-body-${a.attempt}`;
  const tabs: { k: Tab; label: string }[] = [
    ...(prev ? [{ k: 'diff' as Tab, label: 'What changed' }] : []),
    { k: 'log', label: 'Compiler and sim output' },
    { k: 'code', label: 'design.v' },
    { k: 'testbench', label: 'tb.v' },
  ];
  return (
    <li className={`attempt ${a.passed ? 'pass' : 'fail'}${open ? ' open' : ''}${fresh ? ' fresh' : ''}`}>
      <span className="attempt-node" aria-hidden="true">
        {a.passed ? <IconCheck size={14} /> : <IconX size={14} />}
      </span>
      <div className="attempt-card">
        <button className="attempt-head" onClick={onToggle} aria-expanded={open} aria-controls={bodyId}>
          <span className="attempt-no">
            {t('Attempt')} {a.attempt}
          </span>
          <span className={`pill ${a.passed ? 'pill-pos' : 'pill-neg'}`}>{message(KIND_LABEL[h.kind])}</span>
          <span className="attempt-headline">{attemptSummary(a)}</span>
          {a.duration_s !== undefined && <span className="attempt-time num">{a.duration_s.toFixed(1)} s</span>}
          <span className="chev" aria-hidden="true" />
        </button>
        {open && (
          <div className="attempt-body" id={bodyId}>
            <div className="tabs" role="tablist" aria-label={t('Attempt {0} details', [a.attempt])}>
              {tabs.map((t) => (
                <button
                  key={t.k}
                  role="tab"
                  aria-selected={tab === t.k}
                  className={tab === t.k ? 'tab on' : 'tab'}
                  onClick={() => setTab(t.k)}
                >
                  {message(t.label)}
                </button>
              ))}
            </div>
            <div className="tab-panel" role="tabpanel">
              {tab === 'diff' && prev && <Diff before={prev.verilog} after={a.verilog} />}
              {tab === 'code' && <Code code={a.verilog} />}
              {tab === 'testbench' && <Code code={a.testbench} />}
              {tab === 'log' && <Log a={a} />}
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

interface Props {
  attempts: AttemptEvent[];
  running: boolean;
  maxAttempts?: number;
  /** 手寫範例：交接那一行不能寫成模型真的收到了錯誤 */
  scripted?: boolean;
}

export function RepairTimeline({ attempts, running, maxAttempts = 4, scripted = false }: Props) {
  const sorted = useMemo(() => [...attempts].sort((x, y) => x.attempt - y.attempt), [attempts]);
  const [openSet, setOpenSet] = useState<Set<number>>(new Set());
  const last = sorted[sorted.length - 1];
  // 第一次掛載時已經存在的嘗試（例如重開舊 run）不播放動畫
  const seen = useRef<Set<number> | null>(null);
  if (seen.current === null) seen.current = running ? new Set() : new Set(sorted.map((a) => a.attempt));
  const [freshNo, setFreshNo] = useState<number>();

  useEffect(() => {
    if (!last) return;
    setOpenSet(new Set([last.attempt]));
    if (!seen.current?.has(last.attempt)) {
      seen.current?.add(last.attempt);
      setFreshNo(last.attempt);
    }
  }, [last?.attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (n: number) =>
    setOpenSet((s) => {
      const c = new Set(s);
      if (c.has(n)) c.delete(n);
      else c.add(n);
      return c;
    });

  const showPending = running && (!last || !last.passed) && sorted.length < maxAttempts;

  return (
    <ol className="timeline">
      {sorted.map((a, i) => (
        <AttemptFragment
          key={a.attempt}
          a={a}
          prev={sorted[i - 1]}
          open={openSet.has(a.attempt)}
          fresh={freshNo === a.attempt}
          onToggle={() => toggle(a.attempt)}
          handoff={!a.passed && (i < sorted.length - 1 || showPending)}
          scripted={scripted}
        />
      ))}
      {showPending && (
        <li className="attempt pending" aria-live="polite">
          <span className="attempt-node" aria-hidden="true" />
          <div className="attempt-card">
            <div className="attempt-head static">
              <span className="attempt-no">
                {t('Attempt')} {sorted.length + 1}
              </span>
              <span className="pill pill-neutral">{sorted.length === 0 ? t('Writing') : t('Repairing')}</span>
              <span className="attempt-headline muted">
                {sorted.length === 0 ? t('Writing design.v and tb.v') : t('Rewriting design.v from the error above')}
              </span>
            </div>
            <span className="working-bar" aria-hidden="true" />
          </div>
        </li>
      )}
    </ol>
  );
}

function AttemptFragment({ handoff, scripted, ...p }: CardProps & { handoff: boolean; scripted: boolean }) {
  return (
    <>
      <AttemptRow {...p} />
      {handoff && (
        <li
          className={`handoff${p.fresh ? ' fresh' : ''}`}
          aria-label={t('Error from attempt {0} sent back to the code model', [p.a.attempt])}
        >
          <IconReturn size={14} />
          <span>
            {scripted
              ? t('In this sample, the error goes back to the code model for attempt {0}', [p.a.attempt + 1])
              : t('Error sent back to the code model for attempt {0}', [p.a.attempt + 1])}
          </span>
        </li>
      )}
    </>
  );
}
