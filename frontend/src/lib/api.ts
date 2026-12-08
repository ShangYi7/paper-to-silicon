// API client：live（打 FastAPI 後端）與 mock（重播 fixtures）共用同一個介面
import type { BoardRequest, BoardResponse, DesignSpec, RunEvent, WaveJson } from '../types';
import { EXAMPLES, type Example, type ExampleId } from '../examples';
import { simulateSpec } from './specSim';
import { sameBehaviour } from './specEdit';

/** POST /spec 被拒：spec 有錯（422），errors 帶欄位路徑 */
export class SpecRejected extends Error {
  constructor(public errors: { path: string; message: string }[]) {
    super(errors.map((e) => e.message).join('; ') || 'The spec has problems.');
  }
}
/** run 已經不在等確認（409 已確認／已取消，410 已逾時） */
export class RunClosed extends Error {
  constructor(message: string, public status?: string) {
    super(message);
  }
}

export interface ConfirmResult {
  warnings: string[];
}

export interface RunClient {
  readonly mode: 'live' | 'mock';
  startRun(input: { file?: Blob; exampleId?: ExampleId; repair?: boolean }): Promise<string>;
  /** 訂閱 SSE；回傳 unsubscribe function */
  subscribe(runId: string, onEvent: (e: RunEvent) => void): () => void;
  board(runId: string, req: BoardRequest): Promise<BoardResponse>;
  vcd(runId: string): Promise<WaveJson>;
  /** 讓後端先 compile 板子模擬（POST /board/warmup），第一次按鍵就不用等；失敗不影響使用 */
  warmup(runId: string): Promise<void>;
  /** 確認（可能改過的）spec，run 接著寫 Verilog。edits = 使用者改了幾次（只記錄） */
  confirmSpec(runId: string, spec: DesignSpec, edits: number): Promise<ConfirmResult>;
  /** 取消 run（等確認中的會立刻結束） */
  cancel(runId: string): Promise<void>;
}

/** ?autoconfirm=1：跳過確認步驟（跟舊流程一樣），eval 與錄影備用 */
export function autoConfirm(): boolean {
  return new URLSearchParams(window.location.search).get('autoconfirm') === '1';
}

export function isMockMode(): boolean {
  // NOTE: 公開示範建置不得讓網址參數啟用後端連線；本機開發仍可切換資料來源。
  if (import.meta.env.VITE_MOCK === '1') return true;
  const q = new URLSearchParams(window.location.search);
  if (q.has('mock')) return q.get('mock') !== '0';
  return false;
}

const API_BASE: string = import.meta.env.VITE_API_BASE ?? '';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${res.status} ${res.statusText}${body ? `: ${body.slice(0, 200)}` : ''}`);
  }
  return res.json() as Promise<T>;
}

// ---------------- live ----------------
export const liveClient: RunClient = {
  mode: 'live',
  async startRun({ file, exampleId, repair = true }) {
    let blob = file;
    if (!blob && exampleId) blob = await (await fetch(EXAMPLES[exampleId].image)).blob();
    if (!blob) throw new Error('No image to send.');
    const form = new FormData();
    form.append('image', blob, (file as File | undefined)?.name ?? `${exampleId ?? 'sketch'}.png`);
    form.append('mode', repair ? 'repair' : 'baseline');
    form.append('auto_confirm', autoConfirm() ? 'true' : 'false');
    const { run_id } = await json<{ run_id: string }>(
      await fetch(`${API_BASE}/api/runs`, { method: 'POST', body: form }),
    );
    return run_id;
  },
  subscribe(runId, onEvent) {
    // 自己管理重連：瀏覽器內建的重連在 dev proxy 後面不可靠（後端掛掉時連線可能卡住、或回 502 後永久放棄）。
    // 後端閒置時每 10 s 送一個 ping 事件；25 s 沒收到任何東西就重開連線，並用 ?last_id= 只補送之後的事件。
    const STALE_MS = 25000;
    const GIVE_UP_MS = 180000;
    let es: EventSource | null = null;
    let lastId = '';
    let lastSeen = Date.now();
    let downSince: number | null = null;
    let finished = false;
    let stopped = false;
    let retryTimer: number | undefined;

    const markDown = () => {
      if (downSince === null) {
        downSince = Date.now();
        onEvent({ type: 'connection', status: 'reconnecting' });
      }
    };
    const handle = (msg: MessageEvent) => {
      lastSeen = Date.now();
      if (msg.lastEventId) lastId = msg.lastEventId;
      try {
        const e = JSON.parse(msg.data) as RunEvent;
        onEvent(e);
        if (e.type === 'done' || e.type === 'error') {
          finished = true;
          es?.close();
        }
      } catch {
        /* 忽略非 JSON 的資料 */
      }
    };
    const open = () => {
      if (stopped || finished) return;
      const q = lastId ? `?last_id=${encodeURIComponent(lastId)}` : '';
      const src = new EventSource(`${API_BASE}/api/runs/${runId}/events${q}`);
      es = src;
      lastSeen = Date.now();
      src.onopen = () => {
        lastSeen = Date.now();
        if (downSince !== null) {
          downSince = null;
          onEvent({ type: 'connection', status: 'ok' });
        }
      };
      src.onmessage = handle;
      // 後端若使用具名事件（event: stage）也能接
      for (const t of ['stage', 'spec', 'awaiting_confirm', 'confirmed', 'attempt', 'done', 'error'])
        src.addEventListener(t, handle as EventListener);
      src.addEventListener('ping', () => (lastSeen = Date.now()));
      src.onerror = () => {
        if (finished || stopped) return;
        markDown();
        if (src.readyState === EventSource.CLOSED) reopenSoon();
      };
    };
    const reopenSoon = () => {
      es?.close();
      window.clearTimeout(retryTimer);
      if (downSince !== null && Date.now() - downSince > GIVE_UP_MS) {
        finished = true;
        onEvent({ type: 'error', message: 'Lost connection to the backend event stream.' });
        return;
      }
      retryTimer = window.setTimeout(open, 2000);
    };
    const watchdog = window.setInterval(() => {
      if (finished || stopped) return;
      if (Date.now() - lastSeen > STALE_MS) {
        markDown();
        reopenSoon();
      }
    }, 5000);
    open();
    return () => {
      stopped = true;
      window.clearInterval(watchdog);
      window.clearTimeout(retryTimer);
      es?.close();
    };
  },
  async board(runId, req) {
    return json<BoardResponse>(
      await fetch(`${API_BASE}/api/runs/${runId}/board`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
      }),
    );
  },
  async vcd(runId) {
    return json<WaveJson>(await fetch(`${API_BASE}/api/runs/${runId}/vcd`));
  },
  async warmup(runId) {
    await json<{ ready: boolean }>(await fetch(`${API_BASE}/api/runs/${runId}/board/warmup`, { method: 'POST' }));
  },
  async confirmSpec(runId, spec, edits) {
    const res = await fetch(`${API_BASE}/api/runs/${runId}/spec`, {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spec, edits }),
    });
    if (res.ok) {
      const body = (await res.json()) as { warnings?: string[] };
      return { warnings: body.warnings ?? [] };
    }
    const body = (await res.json().catch(() => ({}))) as {
      detail?: { message?: string; status?: string; errors?: { path: string; message: string }[] } | string;
    };
    const detail = typeof body.detail === 'object' ? body.detail : { message: body.detail };
    if (res.status === 422) throw new SpecRejected(detail.errors ?? [{ path: '', message: detail.message ?? 'The spec has problems.' }]);
    if (res.status === 409 || res.status === 410) throw new RunClosed(detail.message ?? 'This run is no longer waiting for a spec.', detail.status);
    throw new Error(`${res.status} ${res.statusText}${detail.message ? `: ${detail.message}` : ''}`);
  },
  async cancel(runId) {
    await fetch(`${API_BASE}/api/runs/${runId}/cancel`, { method: 'POST' }).catch(() => undefined);
  },
};

// ---------------- mock ----------------
// runId 直接帶 example id，讓 board / vcd 找得到對應 fixture
const STAGE_DELAY: Record<string, number> = { vision: 1700, confirm: 0, rtl: 1500, sim: 900, repair: 1400, done: 200 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function mockExample(runId: string): Example {
  const id = runId.split(':')[1] as ExampleId;
  return EXAMPLES[id] ?? EXAMPLES.traffic_light;
}

interface MockRun {
  confirm?: (spec: DesignSpec) => void;
  confirmed?: DesignSpec;
  closed?: boolean;
}
const mockRuns = new Map<string, MockRun>();

/** 使用者改過 port 時，板子接線照後端的規則重配：input 依序接 btn，output 依序接 LED */
export function autoBoardMap(spec: DesignSpec, prefer: Record<string, string> = {}): Record<string, string> {
  const map: Record<string, string> = {};
  spec.inputs.forEach((p, i) => (map[p.name] = prefer[p.name] ?? `btn[${Math.min(i, 3)}]`));
  let lo = 0;
  for (const p of spec.outputs) {
    const hi = Math.min(7, lo + p.width - 1);
    map[p.name] = prefer[p.name] ?? (p.width === 1 ? `led[${lo}]` : `led[${hi}:${lo}]`);
    lo = hi + 1;
  }
  return map;
}

export const mockClient: RunClient = {
  mode: 'mock',
  async startRun({ exampleId }) {
    await sleep(250);
    const id = `mock:${exampleId ?? 'traffic_light'}:${Date.now()}`;
    mockRuns.set(id, {});
    return id;
  },
  subscribe(runId, onEvent) {
    let cancelled = false;
    const speed = Number(new URLSearchParams(window.location.search).get('speed') ?? '1') || 1;
    const ex = mockExample(runId);
    const state = mockRuns.get(runId) ?? {};
    mockRuns.set(runId, state);
    (async () => {
      for (const e of ex.events) {
        if (cancelled) return;
        if (e.type === 'spec') {
          // 錄好的 run 沒有確認步驟：在這裡插入 awaiting_confirm，送出「模型讀到的」spec，等使用者確認
          let spec = ex.spec;
          if (!autoConfirm()) {
            const vision = ex.visionSpec ?? ex.spec;
            onEvent({ type: 'awaiting_confirm', spec: vision, warnings: [], timeout_s: 1800, note: ex.confirmNote });
            spec = state.confirmed ?? (await new Promise<DesignSpec>((resolve) => (state.confirm = resolve)));
            if (cancelled || state.closed) return;
            onEvent({ type: 'confirmed', edited: JSON.stringify(spec) !== JSON.stringify(vision), edits: null });
            await sleep(300 / speed);
          }
          onEvent({ type: 'spec', spec: { ...spec, board_map: autoBoardMap(spec, ex.spec.board_map) }, warnings: e.warnings });
          await sleep(300 / speed);
          continue;
        }
        onEvent(e);
        const wait = e.type === 'stage' ? STAGE_DELAY[e.stage] ?? 600 : e.type === 'attempt' ? 900 : 300;
        await sleep(wait / speed);
      }
    })();
    return () => {
      cancelled = true;
    };
  },
  async board(runId, req) {
    await sleep(120);
    const ex = mockExample(runId);
    return simulateSpec(mockRuns.get(runId)?.confirmed ?? ex.spec, req);
  },
  async vcd(runId) {
    await sleep(150);
    return mockExample(runId).wave;
  },
  async warmup() {},
  async confirmSpec(runId, spec) {
    await sleep(200);
    const st = mockRuns.get(runId);
    if (!st || st.closed || st.confirmed) throw new RunClosed('This run is no longer waiting for a spec.');
    st.confirmed = spec;
    st.confirm?.(spec);
    return { warnings: [] };
  },
  async cancel(runId) {
    const st = mockRuns.get(runId);
    if (st) st.closed = true;
  },
};

/** mock：使用者確認的 spec 跟錄好的 build 是不是同一個電路（不是的話，畫面要說 code 不是照修改寫的） */
export function mockMatchesRecording(runId: string, spec: DesignSpec): boolean {
  return sameBehaviour(spec, mockExample(runId).spec);
}

export function getClient(): RunClient {
  return isMockMode() ? mockClient : liveClient;
}

// ---------------- backend health ----------------
export interface Health {
  ollama: boolean;
  iverilog: boolean;
  vision_model: string;
  coder_model: string;
  vision_model_ready: boolean;
  coder_model_ready: boolean;
  max_attempts: number;
}

/** GET /api/health（後端額外端點，見 SPEC Backend notes）；失敗回傳 null 讓 UI 顯示「連不到」 */
export async function fetchHealth(): Promise<Health | null> {
  try {
    const res = await fetch(`${API_BASE}/api/health`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return (await res.json()) as Health;
  } catch {
    return null;
  }
}
