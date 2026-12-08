// API client：live（打 FastAPI 後端）與 mock（重播 fixtures）共用同一個介面
import type { BoardRequest, BoardResponse, DesignSpec, RunEvent, WaveJson } from '../types';
import { EXAMPLES, type ExampleId } from '../examples';
import { simulateSpec } from './specSim';

export interface RunClient {
  readonly mode: 'live' | 'mock';
  startRun(input: { file?: Blob; exampleId?: ExampleId; repair?: boolean }): Promise<string>;
  /** 訂閱 SSE；回傳 unsubscribe function */
  subscribe(runId: string, onEvent: (e: RunEvent) => void): () => void;
  board(runId: string, req: BoardRequest): Promise<BoardResponse>;
  vcd(runId: string): Promise<WaveJson>;
  /** 讓後端先 compile 板子模擬（POST /board/warmup），第一次按鍵就不用等；失敗不影響使用 */
  warmup(runId: string): Promise<void>;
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
    const { run_id } = await json<{ run_id: string }>(
      await fetch(`${API_BASE}/api/runs`, { method: 'POST', body: form }),
    );
    return run_id;
  },
  subscribe(runId, onEvent) {
    const es = new EventSource(`${API_BASE}/api/runs/${runId}/events`);
    let finished = false;
    const handle = (msg: MessageEvent) => {
      try {
        const e = JSON.parse(msg.data) as RunEvent;
        onEvent(e);
        if (e.type === 'done' || e.type === 'error') {
          finished = true;
          es.close();
        }
      } catch {
        /* 忽略非 JSON 的 keep-alive */
      }
    };
    es.onmessage = handle;
    // 後端若使用具名事件（event: stage）也能接
    for (const t of ['stage', 'spec', 'attempt', 'done', 'error']) es.addEventListener(t, handle as EventListener);
    es.onerror = () => {
      if (finished) return;
      if (es.readyState === EventSource.CLOSED) {
        onEvent({ type: 'error', message: 'Lost connection to the backend event stream.' });
      }
    };
    return () => es.close();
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
};

// ---------------- mock ----------------
// runId 直接帶 example id，讓 board / vcd 找得到對應 fixture
const STAGE_DELAY: Record<string, number> = { vision: 1700, rtl: 1500, sim: 900, repair: 1400, done: 200 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function mockExample(runId: string) {
  const id = runId.split(':')[1] as ExampleId;
  return EXAMPLES[id] ?? EXAMPLES.traffic_light;
}

export const mockClient: RunClient = {
  mode: 'mock',
  async startRun({ exampleId }) {
    await sleep(250);
    return `mock:${exampleId ?? 'traffic_light'}:${Date.now()}`;
  },
  subscribe(runId, onEvent) {
    let cancelled = false;
    const speed = Number(new URLSearchParams(window.location.search).get('speed') ?? '1') || 1;
    (async () => {
      for (const e of mockExample(runId).events) {
        if (cancelled) return;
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
    return simulateSpec(mockExample(runId).spec as DesignSpec, req);
  },
  async vcd(runId) {
    await sleep(150);
    return mockExample(runId).wave;
  },
  async warmup() {},
};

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
