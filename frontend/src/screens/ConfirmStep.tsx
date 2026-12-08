import { displaySource } from '../i18n/source';
import { t, message, errorMessage } from '../i18n';
// 確認步驟：照片旁邊放可編輯的狀態圖。使用者改到對了，按「Looks right, build it」才開始寫 Verilog。
// 草稿存在 sessionStorage（以 run id 為 key），重新整理或離開再回來都還在；送出失敗也保留。
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { RunClosed, SpecRejected, type RunClient } from '../lib/api';
import type { RunState } from '../lib/useRun';
import { runSource } from '../examples';
import type { DesignSpec, Port } from '../types';
import {
  addEdge,
  addPort,
  addState,
  deleteEdge,
  deleteState,
  flipEdge,
  hasErrors,
  issuesFor,
  LIMITS,
  pairCond,
  removePort,
  renameState,
  setEdgeCond,
  setOutputValue,
  setPortWidth,
  setReset,
  checkCond,
  validateSpec,
  type Issue,
} from '../lib/specEdit';
import { mergeTransitions } from '../lib/fsmLayout';
import { EditableDiagram, type Selection } from '../components/EditableDiagram';
import { IconAlert, IconCheck, IconPlus, IconReset, IconReturn, IconX } from '../components/Icons';

const TABLE_FROM = 13; // 狀態多到圖會擠時，預設用表格

interface Draft {
  base: string; // 模型讀到的 spec（JSON），用來判斷草稿是不是同一個 run 的
  history: DesignSpec[];
}

function loadDraft(runId: string | undefined, vision: DesignSpec): DesignSpec[] {
  if (!runId) return [vision];
  try {
    const raw = window.sessionStorage.getItem(`p2s:draft:${runId}`);
    if (raw) {
      const d = JSON.parse(raw) as Draft;
      if (d.base === JSON.stringify(vision) && Array.isArray(d.history) && d.history.length) return d.history;
    }
  } catch {
    /* 無痕模式或被封鎖：從模型讀到的版本開始 */
  }
  return [vision];
}

function saveDraft(runId: string | undefined, vision: DesignSpec, history: DesignSpec[]) {
  if (!runId) return;
  try {
    window.sessionStorage.setItem(`p2s:draft:${runId}`, JSON.stringify({ base: JSON.stringify(vision), history: history.slice(-60) }));
  } catch {
    /* 存不了就算了，畫面上的草稿還在 */
  }
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

function useMinutesLeft(deadline?: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!deadline) return;
    const id = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, [deadline]);
  return deadline ? Math.max(0, Math.ceil((deadline - now) / 60000)) : undefined;
}

// ---------- 浮動編輯框 ----------

function CondEditor({
  spec,
  from,
  to,
  onApply,
  onFlip,
  onDelete,
  onClose,
}: {
  spec: DesignSpec;
  from: string;
  to: string;
  onApply: (cond: string) => void;
  onFlip: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const initial = pairCond(spec, from, to);
  const [value, setValue] = useState(initial === '1' ? '1' : initial);
  const widths = Object.fromEntries(spec.inputs.map((p) => [p.name, p.width]));
  const problem = checkCond(value, widths);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim() !== initial) onApply(value);
    onClose();
  };
  return (
    <form className="ed-pop-body" onSubmit={submit}>
      <label className="ed-field">
        <span>
          {t('Condition for')} <b>{from}</b> {t('to')} <b>{to}</b>
        </span>
        <input
          className={`ed-input mono${problem ? ' invalid' : ''}`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onClose()}
          aria-invalid={!!problem}
          aria-describedby="cond-help"
          spellCheck={false}
          autoFocus
          maxLength={LIMITS.cond + 20}
        />
      </label>
      <p id="cond-help" className={problem ? 'ed-help bad' : 'ed-help'}>
        {problem ? (
          message(problem)
        ) : (
          <>
            {t('Use input names with')} <code>!</code> <code>&amp;&amp;</code> <code>||</code>
            {t(', or')} <code>1</code>
            {t('for always.')}{' '}
          </>
        )}
      </p>
      <div className="ed-pop-actions">
        <button type="submit" className="btn small primary">
          {t('Apply')}{' '}
        </button>
        <button type="button" className="btn small" onClick={onFlip}>
          <IconReturn size={12} />
          {t('Flip')}{' '}
        </button>
        <button type="button" className="btn small danger" onClick={onDelete}>
          {t('Delete arrow')}{' '}
        </button>
      </div>
    </form>
  );
}

function StateEditor({
  spec,
  name,
  onRename,
  onReset,
  onOutput,
  onDelete,
  onClose,
}: {
  spec: DesignSpec;
  name: string;
  onRename: (to: string) => void;
  onReset: () => void;
  onOutput: (output: string, value: string) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(name);
  const next = value.trim().toUpperCase();
  let problem: string | null = null;
  if (!next) problem = 'Give the state a name.';
  else if (!IDENT.test(next)) problem = 'Letters, digits and _ only, and not starting with a digit.';
  else if (next.length > LIMITS.name) problem = `At most ${LIMITS.name} characters.`;
  else if (next !== name && spec.states.some((s) => s.toUpperCase() === next)) problem = `${next} already exists.`;
  else if (spec.inputs.some((p) => p.name.toUpperCase() === next) || spec.outputs.some((p) => p.name.toUpperCase() === next))
    problem = `${next} is a signal name.`;
  const commit = () => {
    if (!problem && next !== name) onRename(next);
  };
  return (
    <form
      className="ed-pop-body"
      onSubmit={(e) => {
        e.preventDefault();
        commit();
        if (!problem) onClose();
      }}
    >
      <label className="ed-field">
        <span>{t('State name')}</span>
        <input
          className={`ed-input mono${problem ? ' invalid' : ''}`}
          value={value}
          onChange={(e) => setValue(e.target.value.toUpperCase())}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Escape' && onClose()}
          aria-invalid={!!problem}
          spellCheck={false}
          autoFocus
          maxLength={LIMITS.name + 4}
        />
      </label>
      {problem && <p className="ed-help bad">{message(problem)}</p>}
      {spec.outputs.length > 0 && (
        <div className="ed-outputs">
          {spec.outputs.map((o) => (
            <label key={o.name} className="ed-field inline">
              <span className="mono">{o.name}</span>
              <input
                className="ed-input mono small"
                defaultValue={spec.state_outputs[name]?.[o.name] ?? ''}
                placeholder="0"
                onBlur={(e) => {
                  if (e.target.value.trim() !== (spec.state_outputs[name]?.[o.name] ?? '')) onOutput(o.name, e.target.value);
                }}
                spellCheck={false}
              />
            </label>
          ))}
        </div>
      )}
      <div className="ed-pop-actions">
        <button type="submit" className="btn small primary" disabled={!!problem}>
          {t('Apply')}{' '}
        </button>
        <button type="button" className="btn small" onClick={onReset} disabled={spec.reset_state === name}>
          {spec.reset_state === name ? t('Reset state') : t('Make reset state')}
        </button>
        <button type="button" className="btn small danger" onClick={onDelete}>
          {t('Delete state')}{' '}
        </button>
      </div>
    </form>
  );
}

// ---------- 表格檢視（狀態很多時、或用鍵盤編輯） ----------

function SpecTable({ spec, issues, apply }: { spec: DesignSpec; issues: Issue[]; apply: (next: DesignSpec) => void }) {
  const edges = mergeTransitions(spec);
  return (
    <div className="ed-table-wrap">
      <table className="ed-table">
        <caption className="visually-hidden">{t('Transitions')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('From')}</th>
            <th scope="col" aria-label={t('Direction')} />
            <th scope="col">{t('To')}</th>
            <th scope="col">{t('Condition')}</th>
            <th scope="col" aria-label={t('Actions')} />
          </tr>
        </thead>
        <tbody>
          {edges.length === 0 && (
            <tr>
              <td colSpan={5} className="muted">
                {t('No arrows yet.')}{' '}
              </td>
            </tr>
          )}
          {edges.map((e) => {
            const own = issuesFor(issues, { kind: 'edge', from: e.from, to: e.to });
            return (
              <tr key={`${e.from}-${e.to}`} className={own.length ? 'bad' : undefined}>
                <td className="mono">{e.from}</td>
                <td aria-hidden="true" className="muted">
                  {t('to')}{' '}
                </td>
                <td className="mono">{e.to}</td>
                <td>
                  <input
                    className={`ed-input mono${own.length ? ' invalid' : ''}`}
                    defaultValue={pairCond(spec, e.from, e.to)}
                    aria-label={t('Condition {0} to {1}', [e.from, e.to])}
                    onBlur={(ev) => {
                      if (ev.target.value.trim() !== pairCond(spec, e.from, e.to)) apply(setEdgeCond(spec, e.from, e.to, ev.target.value));
                    }}
                    spellCheck={false}
                  />
                  {own.map((i) => (
                    <span key={i.message} className="ed-help bad">
                      {message(i.message)}
                    </span>
                  ))}
                </td>
                <td className="ed-row-actions">
                  {e.from !== e.to && (
                    <button
                      className="btn small"
                      onClick={() => apply(flipEdge(spec, e.from, e.to))}
                      aria-label={t('Flip {0} to {1}', [e.from, e.to])}
                    >
                      <IconReturn size={12} />
                      {t('Flip')}{' '}
                    </button>
                  )}
                  <button
                    className="btn small icon"
                    onClick={() => apply(deleteEdge(spec, e.from, e.to))}
                    aria-label={t('Delete {0} to {1}', [e.from, e.to])}
                  >
                    <IconX size={12} />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AddArrowRow({ spec, apply }: { spec: DesignSpec; apply: (next: DesignSpec) => void }) {
  const [from, setFrom] = useState(spec.states[0] ?? '');
  const [to, setTo] = useState(spec.states[1] ?? spec.states[0] ?? '');
  const exists = spec.transitions.some((t) => t.from === from && t.to === to);
  return (
    <div className="ed-add-row">
      <select className="ed-input" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={t('New arrow from')}>
        {spec.states.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      <span className="muted">{t('to')}</span>
      <select className="ed-input" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('New arrow to')}>
        {spec.states.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      <button className="btn small" disabled={!from || !to || from === to || exists} onClick={() => apply(addEdge(spec, from, to))}>
        <IconPlus size={12} />
        {t('Add arrow')}{' '}
      </button>
      {exists && <span className="ed-help">{t('That arrow exists; edit its condition instead.')}</span>}
    </div>
  );
}

// ---------- 訊號 ----------

function Ports({
  spec,
  kind,
  issues,
  apply,
}: {
  spec: DesignSpec;
  kind: 'inputs' | 'outputs';
  issues: Issue[];
  apply: (n: DesignSpec) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const taken = new Set([...spec.inputs, ...spec.outputs].map((p) => p.name));
  const problem = !name ? null : !IDENT.test(name) ? 'Letters, digits and _ only.' : taken.has(name) ? `${name} exists.` : null;
  return (
    <div className="ed-ports">
      <span className="ed-ports-label">{kind === 'inputs' ? t('Inputs') : t('Outputs')}</span>
      {spec[kind].map((p: Port) => {
        const bad = issuesFor(issues, { kind: 'port', port: kind, name: p.name }).length > 0;
        return (
          <span key={p.name} className={`ed-chip${bad ? ' bad' : ''}`}>
            <code>{p.name}</code>
            <select
              className="ed-width"
              value={p.width}
              onChange={(e) => apply(setPortWidth(spec, kind, p.name, Number(e.target.value)))}
              aria-label={t('{0} width in bits', [p.name])}
            >
              {Array.from({ length: 8 }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>
                  {w} {t('bit')}
                </option>
              ))}
            </select>
            <button className="ed-chip-x" onClick={() => apply(removePort(spec, kind, p.name))} aria-label={t('Remove {0}', [p.name])}>
              <IconX size={10} />
            </button>
          </span>
        );
      })}
      {adding ? (
        <form
          className="ed-chip-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name || problem) return;
            apply(addPort(spec, kind, name));
            setName('');
            setAdding(false);
          }}
        >
          <input
            className={`ed-input mono small${problem ? ' invalid' : ''}`}
            value={name}
            onChange={(e) => setName(e.target.value.trim())}
            onKeyDown={(e) => e.key === 'Escape' && setAdding(false)}
            placeholder={t('name')}
            aria-label={t('New {0} name', [kind === 'inputs' ? t('Input') : t('Output')])}
            aria-invalid={!!problem}
            autoFocus
          />
          <button className="btn small" type="submit" disabled={!name || !!problem}>
            {t('Add')}{' '}
          </button>
          {problem && <span className="ed-help bad">{message(problem)}</span>}
        </form>
      ) : (
        <button className="btn small ghost" onClick={() => setAdding(true)}>
          <IconPlus size={12} />
          {kind === 'inputs' ? t('Input') : t('Output')}
        </button>
      )}
    </div>
  );
}

// ---------- 主元件 ----------

interface Props {
  client: RunClient;
  run: RunState;
  onNew: () => void;
}

export function ConfirmStep({ client, run, onNew }: Props) {
  const vision = run.visionSpec!;
  // 真實錄製的 combo lock 沒經過 vision model，標題不能說「模型讀到的」
  const fromCorrectSpec = client.mode === 'mock' && !!runSource(run.runId)?.fromCorrectSpec;
  const [history, setHistory] = useState<DesignSpec[]>(() => loadDraft(run.runId, vision));
  const draft = history[history.length - 1];
  const edits = history.length - 1;
  const [selection, setSelection] = useState<Selection>(null);
  const [linking, setLinking] = useState(false);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [view, setView] = useState<'diagram' | 'table'>(vision.states.length >= TABLE_FROM ? 'table' : 'diagram');
  const [flashed, setFlashed] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [serverIssues, setServerIssues] = useState<{ path: string; message: string }[]>([]);
  const [closed, setClosed] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const flashTimer = useRef<number>();
  const minutes = useMinutesLeft(run.confirmDeadline);

  useEffect(() => saveDraft(run.runId, vision, history), [run.runId, vision, history]);
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  const issues = useMemo(() => validateSpec(draft), [draft]);
  const errors = issues.filter((i) => i.level === 'error');
  const warnings = issues.filter((i) => i.level === 'warning');

  const apply = useCallback((next: DesignSpec, say?: string) => {
    setHistory((h) => (JSON.stringify(next) === JSON.stringify(h[h.length - 1]) ? h : [...h, next]));
    setServerIssues([]);
    setSendError(null);
    if (say) setAnnounce(say);
  }, []);

  const flip = (from: string, to: string) => {
    apply(flipEdge(draft, from, to), `Arrow now goes from ${to} to ${from}.`);
    if (selection?.kind === 'edge') setSelection({ kind: 'edge', from: to, to: from });
    setFlashed(`${to}\u0000${from}`);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashed(null), 900);
  };

  const pickState = (name: string) => {
    if (!linking) {
      setSelection({ kind: 'state', name });
      return;
    }
    if (!linkFrom) {
      setLinkFrom(name);
      return;
    }
    if (name === linkFrom) {
      setAnnounce('Pick a different state for the arrow to point to.');
      return;
    }
    const exists = draft.transitions.some((t) => t.from === linkFrom && t.to === name);
    if (!exists) apply(addEdge(draft, linkFrom, name), `Added an arrow from ${linkFrom} to ${name}.`);
    setSelection({ kind: 'edge', from: linkFrom, to: name });
    setLinking(false);
    setLinkFrom(null);
  };

  const stopLinking = () => {
    setLinking(false);
    setLinkFrom(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
      if (e.key === 'Escape') {
        stopLinking();
        setSelection(null);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = async () => {
    if (!run.runId || hasErrors(issues) || sending) return;
    setSending(true);
    setSendError(null);
    setServerIssues([]);
    try {
      await client.confirmSpec(run.runId, draft, edits);
      try {
        window.sessionStorage.removeItem(`p2s:draft:${run.runId}`);
      } catch {
        /* ignore */
      }
      // 之後的畫面由 SSE 的 confirmed / spec 事件推進
    } catch (e) {
      if (e instanceof SpecRejected) setServerIssues(e.errors);
      // 上一次送出其實成功了（例如回應逾時後重送）：run 已經在 build，等 SSE 推進畫面就好
      else if (e instanceof RunClosed && e.status === 'building') return;
      else if (e instanceof RunClosed) setClosed(e.message);
      else setSendError(`Could not send the spec: ${e instanceof Error ? e.message : String(e)}. Your edits are kept; try again.`);
      setSending(false);
    }
  };

  const cancel = async () => {
    if (run.runId) await client.cancel(run.runId);
    onNew();
  };

  const selectedEdgeExists =
    selection?.kind === 'edge' && draft.transitions.some((t) => t.from === selection.from && t.to === selection.to);
  const selectedStateExists = selection?.kind === 'state' && draft.states.includes(selection.name);

  const popover = (pos: { x: number; y: number }) => {
    const side = pos.x > 62 ? 'right' : pos.x < 38 ? 'left' : 'center';
    const style = { left: `${pos.x}%`, top: `${pos.y}%` };
    if (selection?.kind === 'edge' && selectedEdgeExists) {
      const { from, to } = selection;
      return (
        <div className={`ed-pop ${side}`} style={style} role="dialog" aria-label={t('Edit arrow {0} to {1}', [from, to])}>
          <CondEditor
            key={`${from}-${to}-${history.length}`}
            spec={draft}
            from={from}
            to={to}
            onApply={(c) => apply(setEdgeCond(draft, from, to, c), `Condition on ${from} to ${to} is now ${c || '1'}.`)}
            onFlip={() => flip(from, to)}
            onDelete={() => {
              apply(deleteEdge(draft, from, to), `Deleted the arrow from ${from} to ${to}.`);
              setSelection(null);
            }}
            onClose={() => setSelection(null)}
          />
        </div>
      );
    }
    if (selection?.kind === 'state' && selectedStateExists) {
      const { name } = selection;
      return (
        <div className={`ed-pop ${side}`} style={style} role="dialog" aria-label={t('Edit state {0}', [name])}>
          <StateEditor
            key={`${name}-${history.length}`}
            spec={draft}
            name={name}
            onRename={(to) => {
              apply(renameState(draft, name, to), `Renamed ${name} to ${to}.`);
              setSelection({ kind: 'state', name: to });
            }}
            onReset={() => apply(setReset(draft, name), `${name} is now the reset state.`)}
            onOutput={(o, v) => apply(setOutputValue(draft, name, o, v))}
            onDelete={() => {
              apply(deleteState(draft, name), `Deleted state ${name}.`);
              setSelection(null);
            }}
            onClose={() => setSelection(null)}
          />
        </div>
      );
    }
    return null;
  };

  const blocked = hasErrors(issues);
  const issueTarget = (i: Issue) => {
    if (i.target.kind === 'edge') setSelection({ kind: 'edge', from: i.target.from, to: i.target.to });
    else if (i.target.kind === 'state') setSelection({ kind: 'state', name: i.target.name });
    if (view === 'table' && i.target.kind !== 'spec') setView('diagram');
  };

  return (
    <section className="panel span-12 confirm" aria-labelledby="confirm-h">
      <div className="panel-head">
        <h2 id="confirm-h" className="panel-title">
          {fromCorrectSpec ? t('Check the spec') : t('Check what the model read')}
        </h2>
        <span className="panel-meta num">
          {edits === 0 ? t('No changes') : t('{0} changes', [edits])}
          {minutes !== undefined && t(' · closes in {0} min', [minutes])}
        </span>
      </div>

      {run.confirmNote && <p className="note confirm-note">{message(run.confirmNote)}</p>}
      <div className="confirm-grid">
        <figure className="photo confirm-photo">
          <img src={run.imageUrl} alt={t('Uploaded sketch: {0}', [displaySource(run) ?? ''])} />
          <figcaption>{displaySource(run)}</figcaption>
        </figure>

        <div className="confirm-editor">
          <div className="ed-toolbar" role="toolbar" aria-label={t('Spec tools')}>
            <div className="seg" role="group" aria-label={t('View')}>
              <button
                className={view === 'diagram' ? 'on' : undefined}
                aria-pressed={view === 'diagram'}
                onClick={() => setView('diagram')}
              >
                {t('Diagram')}{' '}
              </button>
              <button className={view === 'table' ? 'on' : undefined} aria-pressed={view === 'table'} onClick={() => setView('table')}>
                {t('Table')}{' '}
              </button>
            </div>
            {view === 'diagram' && (
              <button
                className={`btn small${linking ? ' on' : ''}`}
                aria-pressed={linking}
                disabled={draft.states.length < 2}
                onClick={() => (linking ? stopLinking() : (setSelection(null), setLinking(true)))}
              >
                <IconPlus size={12} />
                {t('Arrow')}{' '}
              </button>
            )}
            <button
              className="btn small"
              disabled={draft.states.length >= LIMITS.states}
              onClick={() => {
                const next = addState(draft);
                const name = next.states[next.states.length - 1];
                apply(next, `Added state ${name}.`);
                setView('diagram');
                setSelection({ kind: 'state', name });
              }}
            >
              <IconPlus size={12} />
              {t('State')}{' '}
            </button>
            <span className="ed-toolbar-gap" />
            <button className="btn small" onClick={() => setHistory((h) => h.slice(0, -1))} disabled={edits === 0}>
              <IconReturn size={12} />
              {t('Undo')}{' '}
            </button>
            <button
              className="btn small"
              onClick={() => {
                setHistory([vision]);
                setSelection(null);
                setAnnounce('Back to what the model read.');
              }}
              disabled={edits === 0}
            >
              <IconReset size={12} />
              {t('Start over')}{' '}
            </button>
          </div>

          <p className="ed-hint" aria-live="polite">
            {linking
              ? linkFrom
                ? t('Arrow from {0}: click the state it points to. Esc cancels.', [linkFrom])
                : t('Click the state the new arrow starts from. Esc cancels.')
              : view === 'diagram'
                ? t('Click an arrow to flip it, a label to change its condition, a state to rename it.')
                : t('Edit conditions in place; flip or delete arrows from each row.')}
          </p>

          {draft.states.length === 0 ? (
            <div className="ed-empty">
              <p>{t('No states left. Add one to start, or start a new run with a clearer photo.')}</p>
              <button className="btn small" onClick={() => apply(addState(draft, 'IDLE'), 'Added state IDLE.')}>
                <IconPlus size={12} />
                {t('State')}{' '}
              </button>
            </div>
          ) : view === 'diagram' ? (
            <>
              {draft.states.length >= TABLE_FROM && (
                <p className="ed-help">
                  {t('With')} {draft.states.length}
                  {t('states the diagram gets crowded; the table is easier.')}
                </p>
              )}
              <EditableDiagram
                spec={draft}
                issues={issues}
                selection={selection}
                linking={linking}
                linkFrom={linkFrom}
                flashed={flashed}
                onFlip={(f, t) => {
                  if (linking) return;
                  flip(f, t);
                }}
                onSelectEdge={(from, to) => !linking && setSelection({ kind: 'edge', from, to })}
                onSelectState={pickState}
                onBackground={() => {
                  setSelection(null);
                }}
                renderPopover={popover}
              />
            </>
          ) : (
            <>
              <SpecTable spec={draft} issues={issues} apply={apply} />
              <AddArrowRow key={draft.states.join(',')} spec={draft} apply={apply} />
            </>
          )}

          <div className="ed-signals">
            <Ports spec={draft} kind="inputs" issues={issues} apply={apply} />
            <Ports spec={draft} kind="outputs" issues={issues} apply={apply} />
          </div>

          {(errors.length > 0 || warnings.length > 0 || serverIssues.length > 0) && (
            <ul className="ed-issues" aria-label={t('Problems in the spec')}>
              {errors.map((i) => (
                <li key={`e-${i.message}`} className="bad">
                  <IconAlert size={14} />
                  <button className="link" onClick={() => issueTarget(i)}>
                    {message(i.message)}
                  </button>
                  {i.fix && (
                    <button className="btn small" onClick={() => apply(i.fix!.apply(draft), i.fix!.label)}>
                      {message(i.fix.label)}
                    </button>
                  )}
                </li>
              ))}
              {serverIssues.map((i) => (
                <li key={`s-${i.path}-${i.message}`} className="bad">
                  <IconAlert size={14} />
                  <span>
                    {t('Backend:')} {t('The backend rejected this spec. Check the highlighted fields and try again.')}
                    {i.path && <code className="ed-path">{i.path}</code>}
                  </span>
                </li>
              ))}
              {warnings.map((i) => (
                <li key={`w-${i.message}`} className="warn">
                  <IconAlert size={14} />
                  <button className="link" onClick={() => issueTarget(i)}>
                    {message(i.message)}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {closed ? (
            <div className="alert" role="alert">
              <p>
                <b>{t('This run is closed.')}</b> {errorMessage(closed)}
              </p>
              <div className="alert-actions">
                <button className="btn" onClick={onNew}>
                  {t('Start a new run')}{' '}
                </button>
              </div>
            </div>
          ) : (
            <div className="ed-footer">
              <button
                className="btn primary build-btn"
                onClick={submit}
                disabled={blocked || sending || !run.runId}
                aria-describedby="build-why"
              >
                {sending ? (
                  t('Sending')
                ) : (
                  <>
                    <IconCheck size={14} />
                    {t('Looks right, build it')}{' '}
                  </>
                )}
              </button>
              <button className="btn ghost" onClick={cancel} disabled={sending}>
                {t('Cancel run')}{' '}
              </button>
              <p id="build-why" className={`ed-footer-note${sendError ? ' bad' : ''}`} role={sendError ? 'alert' : undefined}>
                {sendError
                  ? errorMessage(sendError)
                  : blocked
                    ? t('Fix {0} above to build.', [errors.length === 1 ? t('the problem') : t('{0} problems', [errors.length])])
                    : edits === 0
                      ? t('Nothing changed. The code model will build the spec as read.')
                      : t('The code model will build your edited spec.')}
              </p>
            </div>
          )}
          <p className="visually-hidden" aria-live="polite">
            {message(announce)}
          </p>
        </div>
      </div>
    </section>
  );
}
