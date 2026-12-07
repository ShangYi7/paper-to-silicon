// Repair timeline：每次嘗試一張卡片 — code / diff / log / testbench + PASS/FAIL
import { useEffect, useMemo, useState } from 'react';
import hljs from 'highlight.js/lib/core';
import verilog from 'highlight.js/lib/languages/verilog';
import { diffLines } from 'diff';
import type { AttemptEvent } from '../types';

hljs.registerLanguage('verilog', verilog);

type Tab = 'diff' | 'code' | 'log' | 'testbench';

/** 從 log 中抓出最重要的一行，當作卡片摘要 */
function headline(a: AttemptEvent): { kind: 'compile' | 'sim' | 'timeout' | 'pass'; text: string } {
  if (a.passed) {
    const pass = a.sim_log.split('\n').find((l) => /PASS/.test(l));
    return { kind: 'pass', text: pass ? `Testbench printed “${pass.trim()}”.` : 'Testbench printed PASS.' };
  }
  if (a.failure_stage === 'timeout') return { kind: 'timeout', text: 'Simulation ran past the time limit.' };
  const compileLines = a.compile_log.split('\n').filter((l) => /error|syntax/i.test(l));
  if (compileLines.length || a.failure_stage === 'compile')
    return { kind: 'compile', text: (compileLines[0] ?? a.compile_log.split('\n')[0] ?? 'Compile failed').trim() };
  const simLines = a.sim_log.split('\n');
  // 後端會印「FAIL 13 of 31 checks mismatched」這種總結行，優先用它
  const fail = simLines.find((l) => /FAIL \d+ of \d+/.test(l)) ?? simLines.find((l) => /FAIL/.test(l));
  return { kind: 'sim', text: (fail ?? a.sim_log.split('\n').filter(Boolean).pop() ?? 'Testbench did not print PASS.').trim() };
}

function Code({ code }: { code: string }) {
  const html = useMemo(() => hljs.highlight(code, { language: 'verilog' }).value, [code]);
  const lines = html.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return (
    <pre className="code">
      <code>
        {lines.map((l, i) => (
          <span className="code-line" key={i}>
            <span className="ln" aria-hidden>
              {i + 1}
            </span>
            <span dangerouslySetInnerHTML={{ __html: l || ' ' }} />
          </span>
        ))}
      </code>
    </pre>
  );
}

function Diff({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => diffLines(before, after), [before, after]);
  const changed = parts.some((p) => p.added || p.removed);
  if (!changed) return <p className="muted pad">No code changes from the previous attempt.</p>;
  // 只顯示變動附近 3 行 context
  const rows: { t: ' ' | '+' | '-' | '…'; text: string }[] = [];
  parts.forEach((p, idx) => {
    const ls = p.value.replace(/\n$/, '').split('\n');
    if (p.added || p.removed) {
      ls.forEach((text) => rows.push({ t: p.added ? '+' : '-', text }));
      return;
    }
    const first = idx === 0;
    const last = idx === parts.length - 1;
    if (ls.length <= 6) ls.forEach((text) => rows.push({ t: ' ', text }));
    else {
      if (!first) ls.slice(0, 3).forEach((text) => rows.push({ t: ' ', text }));
      rows.push({ t: '…', text: `${ls.length - (first || last ? 3 : 6)} unchanged lines` });
      if (!last) ls.slice(-3).forEach((text) => rows.push({ t: ' ', text }));
    }
  });
  return (
    <pre className="code diff">
      <code>
        {rows.map((r, i) => (
          <span key={i} className={`diff-row d-${r.t === '+' ? 'add' : r.t === '-' ? 'del' : r.t === '…' ? 'gap' : 'ctx'}`}>
            <span className="diff-sign" aria-hidden>
              {r.t === '…' ? '' : r.t}
            </span>
            {r.t === '…' ? <em>{r.text}</em> : r.text || ' '}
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
        {(text || 'No output.').split('\n').map((l, i) => (
          <span key={i} className={/FAIL|error|syntax|give up/i.test(l) ? 'log-bad' : /PASS/.test(l) ? 'log-good' : l.startsWith('$') ? 'log-cmd' : ''}>
            {l || ' '}
            {'\n'}
          </span>
        ))}
      </code>
    </pre>
  );
}

function AttemptCard({ a, prev, open, onToggle, isFinal }: { a: AttemptEvent; prev?: AttemptEvent; open: boolean; onToggle: () => void; isFinal: boolean }) {
  const [tab, setTab] = useState<Tab>(prev ? 'diff' : a.passed ? 'code' : 'log');
  const h = headline(a);
  const tabs: { k: Tab; label: string }[] = [
    ...(prev ? [{ k: 'diff' as Tab, label: `What changed` }] : []),
    { k: 'log', label: 'Compiler & sim output' },
    { k: 'code', label: 'design.v' },
    { k: 'testbench', label: 'tb.v' },
  ];
  return (
    <li className={`attempt ${a.passed ? 'pass' : 'fail'}${open ? ' open' : ''}`}>
      <span className="attempt-node" aria-hidden>
        {a.passed ? '✓' : '✗'}
      </span>
      <div className="attempt-card">
        <button className="attempt-head" onClick={onToggle} aria-expanded={open}>
          <span className="attempt-no">Attempt {a.attempt}</span>
          <span className={`badge ${a.passed ? 'badge-pass' : 'badge-fail'}`}>
            {a.passed ? 'Pass' : h.kind === 'compile' ? "Didn't compile" : h.kind === 'timeout' ? 'Timed out' : 'Test failed'}
          </span>
          <span className="attempt-headline">{h.text}</span>
          {a.duration_s !== undefined && <span className="attempt-time">{a.duration_s.toFixed(1)} s</span>}
          <span className="chev" aria-hidden />
        </button>
        {!a.passed && !isFinal && <p className="margin-note">sent this error back to the model…</p>}
        {open && (
          <div className="attempt-body">
            <div className="tabs" role="tablist">
              {tabs.map((t) => (
                <button key={t.k} role="tab" aria-selected={tab === t.k} className={tab === t.k ? 'tab on' : 'tab'} onClick={() => setTab(t.k)}>
                  {t.label}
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

export function RepairTimeline({ attempts, running, maxAttempts = 4 }: { attempts: AttemptEvent[]; running: boolean; maxAttempts?: number }) {
  const sorted = [...attempts].sort((x, y) => x.attempt - y.attempt);
  const [openSet, setOpenSet] = useState<Set<number>>(new Set());
  const last = sorted[sorted.length - 1];

  // 新的 attempt 進來時自動展開最新一張
  useEffect(() => {
    if (last) setOpenSet(new Set([last.attempt]));
  }, [last?.attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (n: number) =>
    setOpenSet((s) => {
      const c = new Set(s);
      if (c.has(n)) c.delete(n);
      else c.add(n);
      return c;
    });

  return (
    <ol className="timeline">
      {sorted.map((a, i) => (
        <AttemptCard key={a.attempt} a={a} prev={sorted[i - 1]} open={openSet.has(a.attempt)} onToggle={() => toggle(a.attempt)} isFinal={i === sorted.length - 1 && !running} />
      ))}
      {running && (!last || !last.passed) && sorted.length < maxAttempts && (
        <li className="attempt pending">
          <span className="attempt-node" aria-hidden />
          <div className="attempt-card ghost">
            <span className="attempt-no">Attempt {sorted.length + 1}</span>
            <span className="muted">{sorted.length === 0 ? 'Writing Verilog and a testbench…' : 'Rewriting the code using the error above…'}</span>
          </div>
        </li>
      )}
    </ol>
  );
}
