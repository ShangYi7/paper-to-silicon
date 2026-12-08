import { displaySource } from './i18n/source';
import { t, message, useLocale, setLocale } from './i18n';
// App shell（framed sheet）：左側 sidebar + 上方 48px bar 共用一層淡綠灰底，工作區是一張白色 sheet。
// 900px 以下外框收成 48px 頂欄，sidebar 改成全螢幕選單。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchHealth, getClient, type Health } from './lib/api';
import { useRun, type RunState } from './lib/useRun';
import { EXAMPLES, isExampleId, type ExampleId } from './examples';
import { paramNotices } from './lib/urlParams';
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

/**
 * 推一筆瀏覽紀錄（history entry）：每個 run 一筆，重新整理或按上一頁都回到對的畫面。
 * force：網址沒變也要推（上傳檔案的 run 網址跟首頁一樣，不推的話上一頁會直接離開網站）
 */
function pushUrl(mut: (q: URLSearchParams) => void, force = false) {
  try {
    const u = new URL(window.location.href);
    mut(u.searchParams);
    const next = u.pathname + u.search;
    if (force || next !== window.location.pathname + window.location.search) window.history.pushState(null, '', next);
  } catch {
    /* 沙箱環境可能不允許改網址，不影響功能 */
  }
}

function HealthLine({ mode, health }: { mode: 'live' | 'mock'; health: Health | null | undefined }) {
  if (mode === 'mock')
    return (
      <p className="health">
        <span>
          {t('Recorded demo and sample data. The')}{' '}
          <a href="https://github.com/ShangYi7/paper-to-silicon#readme">{t('full version uses local models')}</a>.
        </span>
      </p>
    );
  if (health === undefined) return <p className="health">{t('Checking the backend')}</p>;
  if (health === null)
    return (
      <p className="health bad">
        <span className="dot" aria-hidden="true" />
        {t('Backend not reachable')}{' '}
      </p>
    );
  const missing = [!health.vision_model_ready && health.vision_model, !health.coder_model_ready && health.coder_model].filter(Boolean);
  if (!health.iverilog)
    return (
      <p className="health bad">
        <span className="dot" aria-hidden="true" />
        {t('Icarus Verilog not found')}
      </p>
    );
  if (!health.ollama)
    return (
      <p className="health bad">
        <span className="dot" aria-hidden="true" />
        {t('Ollama not running')}
      </p>
    );
  if (missing.length)
    return (
      <p className="health warn">
        <span className="dot" aria-hidden="true" />
        {t('Model not pulled:')} {missing.join(', ')}
      </p>
    );
  return (
    <p className="health ok">
      <span className="dot" aria-hidden="true" />
      {t('Backend ready')}{' '}
    </p>
  );
}

export default function App() {
  const locale = useLocale();
  const client = useMemo(() => getClient(), []);
  const { state: run, start, attach, reset, restore } = useRun(client);
  const [session, setSession] = useState<SessionRun[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [health, setHealth] = useState<Health | null>();
  const menuBtn = useRef<HTMLButtonElement>(null);
  // 網址參數不合法（?example=nope、?theme=purple、?speed=-5）時顯示一次，不靜默忽略
  const [notices, setNotices] = useState<string[]>(() => paramNotices());

  // 在 app 裡離開一個還在等確認的 run（開新 run、回首頁）就取消它，不讓它佔著等到逾時。
  // 直接關掉分頁則不取消：網址上有 ?run=<id>，回來還能接著確認，否則後端逾時後自己關掉。
  // 用 ref 讀目前的 run，讓 leave / runExample 的 identity 不隨 run 狀態改變（否則 ?example= 的 effect 會重跑）
  const pendingRun = useRef<string | undefined>();
  pendingRun.current = run.phase === 'confirm' ? run.runId : undefined;
  const leave = useCallback(() => {
    if (pendingRun.current) void client.cancel(pendingRun.current);
  }, [client]);

  const startExample = useCallback(
    (id: ExampleId) => start({ exampleId: id, imageUrl: EXAMPLES[id].image, label: EXAMPLES[id].title }),
    [start],
  );

  const runExample = useCallback(
    (id: ExampleId) => {
      setMenuOpen(false);
      leave();
      pushUrl((q) => {
        q.set('example', id);
        q.delete('run');
      });
      startExample(id);
    },
    [startExample, leave],
  );
  const runFile = useCallback(
    (file: File) => {
      leave();
      pushUrl((q) => {
        q.delete('example');
        q.delete('run');
      }, true);
      start({ file, imageUrl: URL.createObjectURL(file), label: file.name });
    },
    [start, leave],
  );
  const goHome = useCallback(() => {
    setMenuOpen(false);
    leave();
    // New run 要清掉 ?example=，否則重新整理會重播舊的範例
    pushUrl((q) => {
      q.delete('example');
      q.delete('run');
    });
    reset();
  }, [reset, leave]);

  // 依目前網址打開畫面：?example=traffic_light 重播範例；?run=<id> 接上後端已存在的 run（只在 live）；
  // 都沒有就回首頁。初次載入與上一頁／下一頁（popstate）共用。示範建置強制 mock，所以 ?run= 不會生效。
  const openFromUrl = useCallback(() => {
    const q = new URLSearchParams(window.location.search);
    const id = q.get('example');
    const existing = q.get('run');
    if (existing && client.mode === 'live') {
      const ex = isExampleId(id) ? EXAMPLES[id] : undefined;
      attach(existing, ex?.image ?? EXAMPLES.traffic_light.image, ex?.title ?? `Run ${existing}`);
    } else if (isExampleId(id)) startExample(id);
    else reset();
  }, [attach, startExample, reset, client.mode]);

  // 延到下一個 tick 再做：React StrictMode（dev）會掛載兩次，第一次的 timer 會被 cleanup 取消，
  // 否則會對後端開兩個 run。
  useEffect(() => {
    const t = window.setTimeout(() => {
      const q = new URLSearchParams(window.location.search);
      if (q.has('run') || isExampleId(q.get('example'))) openFromUrl();
    }, 0);
    return () => window.clearTimeout(t);
  }, [openFromUrl]);

  useEffect(() => {
    const onPop = () => {
      setMenuOpen(false);
      leave();
      openFromUrl();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [openFromUrl, leave]);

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
      const item: SessionRun = {
        key,
        label: run.spec?.name ?? run.sourceLabel ?? 'Run',
        passed: run.passed,
        phase: run.phase,
        snapshot: run,
      };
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

  useEffect(() => {
    document.documentElement.lang = locale === 'en' ? 'en' : 'zh-Hant';
    document.title = t(
      run.phase === 'idle'
        ? 'New run | Paper to Silicon'
        : run.phase === 'confirm'
          ? 'Check spec | Paper to Silicon'
          : 'Run results | Paper to Silicon',
    );
  }, [locale, run.phase]);

  const currentKey = run.phase === 'idle' ? undefined : (run.runId ?? `local-${run.startedAt}`);
  const crumb = run.phase === 'idle' ? t('New run') : (run.spec?.name ?? displaySource(run) ?? t('Run'));

  const nav = (
    <nav className="side-nav" aria-label={t('Runs')}>
      <button
        className={`nav-item${run.phase === 'idle' ? ' on' : ''}`}
        onClick={goHome}
        aria-current={run.phase === 'idle' ? 'page' : undefined}
      >
        <IconPlus size={14} />
        {t('New run')}{' '}
      </button>

      <p className="nav-label">{t('Examples')}</p>
      {(Object.keys(EXAMPLES) as ExampleId[]).map((id) => (
        <button key={id} className="nav-item" onClick={() => runExample(id)}>
          <img src={EXAMPLES[id].image} alt="" className="nav-thumb" width={20} height={20} />
          {message(EXAMPLES[id].title)}
        </button>
      ))}

      <p className="nav-label">{t('This session')}</p>
      {session.length === 0 ? (
        <p className="nav-empty">{t('Finished runs show up here.')}</p>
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
            <span className={`pill ${r.phase === 'error' ? 'pill-neutral' : r.passed ? 'pill-pos' : 'pill-neg'}`}>
              {r.phase === 'error' ? t('Stopped') : r.passed ? t('Pass') : t('Fail')}
            </span>
          </button>
        ))
      )}
    </nav>
  );

  const sourceSwitch = (
    <div className="source" role="group" aria-label={t('Data source')}>
      <a
        className={client.mode === 'mock' ? 'on' : undefined}
        href={modeHref(true)}
        aria-current={client.mode === 'mock' ? 'true' : undefined}
      >
        {t('Demo data')}{' '}
      </a>
      {import.meta.env.VITE_MOCK !== '1' && (
        <a
          className={client.mode === 'live' ? 'on' : undefined}
          href={modeHref(false)}
          aria-current={client.mode === 'live' ? 'true' : undefined}
        >
          {t('Live backend')}{' '}
        </a>
      )}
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
        <button
          ref={menuBtn}
          className="btn icon menu-btn"
          onClick={() => setMenuOpen(true)}
          aria-label={t('Open menu')}
          aria-expanded={menuOpen}
        >
          <IconMenu />
        </button>
        <a
          className="brand brand-phone"
          href={modeHref(client.mode === 'mock')}
          onClick={(e) => (e.preventDefault(), goHome())}
          aria-label={t('Paper to Silicon, new run')}
        >
          <BrandMark size={22} />
        </a>
        <p className="crumb">
          <span className="crumb-root">{t('Runs')}</span>
          <span className="crumb-sep" aria-hidden="true">
            /
          </span>
          <span className="crumb-here">{crumb}</span>
        </p>
        <span className={`mode-tag ${client.mode}`}>{client.mode === 'mock' ? t('Demo data') : t('Live')}</span>
        <div className="language-toggle seg" role="group" aria-label={t('Language')}>
          <button lang="en" aria-pressed={locale === 'en'} className={locale === 'en' ? 'on' : undefined} onClick={() => setLocale('en')}>
            EN
          </button>
          <button
            lang="zh-Hant"
            aria-pressed={locale === 'zh-TW'}
            className={locale === 'zh-TW' ? 'on' : undefined}
            onClick={() => setLocale('zh-TW')}
          >
            繁中
          </button>
        </div>
        <ThemeToggle />
      </header>

      <main className="sheet" id="main">
        {notices.length > 0 && (
          <div className="param-notice" role="status">
            <ul>
              {notices.map((n) => (
                <li key={n}>{message(n)}</li>
              ))}
            </ul>
            <button className="btn icon small" onClick={() => setNotices([])} aria-label={t('Dismiss')}>
              <IconClose size={14} />
            </button>
          </div>
        )}
        {run.phase === 'idle' ? (
          <HomeScreen mode={client.mode} onFile={runFile} onExample={runExample} />
        ) : (
          <RunScreen client={client} run={run} onNew={goHome} />
        )}
      </main>

      {menuOpen && (
        <div className="menu-sheet" role="dialog" aria-modal="true" aria-label={t('Menu')}>
          <div className="menu-head">
            <span className="brand">
              <BrandMark size={22} />
              <span>Paper to Silicon</span>
            </span>
            <button className="btn icon" onClick={() => setMenuOpen(false)} aria-label={t('Close menu')} autoFocus>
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
