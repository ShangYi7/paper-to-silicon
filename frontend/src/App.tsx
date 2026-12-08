// App shell（framed sheet）：左側 sidebar + 上方 48px bar 共用一層淡綠灰底，工作區是一張白色 sheet。
// 900px 以下外框收成 48px 頂欄，sidebar 改成全螢幕選單。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchHealth, getClient, type Health } from './lib/api';
import { useRun, type RunState } from './lib/useRun';
import { EXAMPLES, type ExampleId } from './examples';
import { HomeScreen } from './screens/HomeScreen';
import { RunScreen } from './screens/RunScreen';
import { ThemeToggle } from './components/ThemeToggle';
import { BrandMark, IconClose, IconMenu, IconPlus } from './components/Icons';

interface SessionRun {
  key: string;
  label: string;
  passed?: boolean;
  phase: RunState['phase'];
  snapshot: RunState;
}

function modeHref(mock: boolean) {
  const u = new URL(window.location.href);
  u.searchParams.set('mock', mock ? '1' : '0');
  u.searchParams.delete('run');
  u.searchParams.delete('example');
  return u.pathname + u.search;
}

function HealthLine({ mode, health }: { mode: 'live' | 'mock'; health: Health | null | undefined }) {
  if (mode === 'mock') return <p className="health"><span>Recorded demo and sample data. The <a href="https://github.com/ShangYi7/paper-to-silicon#readme">full version uses local models</a>.</span></p>;
  if (health === undefined) return <p className="health">Checking the backend</p>;
  if (health === null)
    return (
      <p className="health bad">
        <span className="dot" aria-hidden="true" />
        Backend not reachable
      </p>
    );
  const missing = [!health.vision_model_ready && health.vision_model, !health.coder_model_ready && health.coder_model].filter(Boolean);
  if (!health.iverilog) return <p className="health bad"><span className="dot" aria-hidden="true" />Icarus Verilog not found</p>;
  if (!health.ollama) return <p className="health bad"><span className="dot" aria-hidden="true" />Ollama not running</p>;
  if (missing.length) return <p className="health warn"><span className="dot" aria-hidden="true" />Model not pulled: {missing.join(', ')}</p>;
  return (
    <p className="health ok">
      <span className="dot" aria-hidden="true" />
      Backend ready
    </p>
  );
}

export default function App() {
  const client = useMemo(() => getClient(), []);
  const { state: run, start, attach, reset, restore } = useRun(client);
  const [session, setSession] = useState<SessionRun[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [health, setHealth] = useState<Health | null>();
  const menuBtn = useRef<HTMLButtonElement>(null);

  const runExample = useCallback(
    (id: ExampleId) => {
      setMenuOpen(false);
      start({ exampleId: id, imageUrl: EXAMPLES[id].image, label: EXAMPLES[id].title });
    },
    [start],
  );
  const runFile = useCallback((file: File) => start({ file, imageUrl: URL.createObjectURL(file), label: file.name }), [start]);
  const goHome = useCallback(() => {
    setMenuOpen(false);
    reset();
  }, [reset]);

  // ?example=traffic_light 直接開跑；?run=<id> 接上後端已存在的 run（拍影片時方便）
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const id = q.get('example') as ExampleId | null;
    const existing = q.get('run');
    if (existing && client.mode === 'live') {
      const ex = id && id in EXAMPLES ? EXAMPLES[id] : undefined;
      attach(existing, ex?.image ?? EXAMPLES.traffic_light.image, ex?.title ?? `Run ${existing}`);
    } else if (id && id in EXAMPLES) runExample(id);
  }, [runExample, attach, client.mode]);

  useEffect(() => {
    if (client.mode !== 'live') return;
    // 每 20 秒重新檢查：後端載入模型時可能暫時回不了，之後會恢復
    let live = true;
    const check = () => fetchHealth().then((h) => live && setHealth(h));
    check();
    const id = window.setInterval(check, 20000);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [client.mode]);

  // 結束的 run 存進本次 session 清單，可以再打開（快照，不重跑）
  useEffect(() => {
    if ((run.phase !== 'done' && run.phase !== 'error') || !run.startedAt) return;
    const key = run.runId ?? `local-${run.startedAt}`;
    setSession((list) => {
      const item: SessionRun = { key, label: run.spec?.name ?? run.sourceLabel ?? 'Run', passed: run.passed, phase: run.phase, snapshot: run };
      const rest = list.filter((r) => r.key !== key);
      return [item, ...rest].slice(0, 12);
    });
  }, [run]);

  // 手機選單：Esc 關閉，關閉後焦點回到選單按鈕
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    const btn = menuBtn.current; // 選單按鈕常駐，cleanup 時仍是同一個節點
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      btn?.focus();
    };
  }, [menuOpen]);

  const currentKey = run.phase === 'idle' ? undefined : (run.runId ?? `local-${run.startedAt}`);
  const crumb = run.phase === 'idle' ? 'New run' : (run.spec?.name ?? run.sourceLabel ?? 'Run');

  const nav = (
    <nav className="side-nav" aria-label="Runs">
      <button className={`nav-item${run.phase === 'idle' ? ' on' : ''}`} onClick={goHome} aria-current={run.phase === 'idle' ? 'page' : undefined}>
        <IconPlus size={14} />
        New run
      </button>

      <p className="nav-label">Examples</p>
      {(Object.keys(EXAMPLES) as ExampleId[]).map((id) => (
        <button key={id} className="nav-item" onClick={() => runExample(id)}>
          <img src={EXAMPLES[id].image} alt="" className="nav-thumb" width={20} height={20} />
          {EXAMPLES[id].title}
        </button>
      ))}

      <p className="nav-label">This session</p>
      {session.length === 0 ? (
        <p className="nav-empty">Finished runs show up here.</p>
      ) : (
        session.map((r) => (
          <button
            key={r.key}
            className={`nav-item${currentKey === r.key ? ' on' : ''}`}
            aria-current={currentKey === r.key ? 'page' : undefined}
            onClick={() => {
              setMenuOpen(false);
              restore(r.snapshot);
            }}
          >
            <span className="nav-run">{r.label}</span>
            <span className={`pill ${r.phase === 'error' ? 'pill-neutral' : r.passed ? 'pill-pos' : 'pill-neg'}`}>{r.phase === 'error' ? 'Stopped' : r.passed ? 'Pass' : 'Fail'}</span>
          </button>
        ))
      )}
    </nav>
  );

  const sourceSwitch = (
    <div className="source" role="group" aria-label="Data source">
      <a className={client.mode === 'mock' ? 'on' : undefined} href={modeHref(true)} aria-current={client.mode === 'mock' ? 'true' : undefined}>
        Demo data
      </a>
      {import.meta.env.VITE_MOCK !== '1' && <a className={client.mode === 'live' ? 'on' : undefined} href={modeHref(false)} aria-current={client.mode === 'live' ? 'true' : undefined}>
        Live backend
      </a>}
    </div>
  );

  return (
    <div className="frame">
      <aside className="sidebar">
        <a className="brand" href={modeHref(client.mode === 'mock')} onClick={(e) => (e.preventDefault(), goHome())}>
          <BrandMark size={24} />
          <span>Paper to Silicon</span>
        </a>
        {sourceSwitch}
        {nav}
        <div className="side-foot">
          <HealthLine mode={client.mode} health={health} />
        </div>
      </aside>

      <header className="topbar">
        <button ref={menuBtn} className="btn icon menu-btn" onClick={() => setMenuOpen(true)} aria-label="Open menu" aria-expanded={menuOpen}>
          <IconMenu />
        </button>
        <a className="brand brand-phone" href={modeHref(client.mode === 'mock')} onClick={(e) => (e.preventDefault(), goHome())} aria-label="Paper to Silicon, new run">
          <BrandMark size={22} />
        </a>
        <p className="crumb">
          <span className="crumb-root">Runs</span>
          <span className="crumb-sep" aria-hidden="true">
            /
          </span>
          <span className="crumb-here">{crumb}</span>
        </p>
        <span className={`mode-tag ${client.mode}`}>{client.mode === 'mock' ? 'Demo data' : 'Live'}</span>
        <ThemeToggle />
      </header>

      <main className="sheet" id="main">
        {run.phase === 'idle' ? <HomeScreen mode={client.mode} onFile={runFile} onExample={runExample} /> : <RunScreen client={client} run={run} onNew={goHome} />}
      </main>

      {menuOpen && (
        <div className="menu-sheet" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="menu-head">
            <span className="brand">
              <BrandMark size={22} />
              <span>Paper to Silicon</span>
            </span>
            <button className="btn icon" onClick={() => setMenuOpen(false)} aria-label="Close menu" autoFocus>
              <IconClose />
            </button>
          </div>
          {sourceSwitch}
          {nav}
          <div className="side-foot">
            <HealthLine mode={client.mode} health={health} />
          </div>
        </div>
      )}
    </div>
  );
}
