// 內建範例 sketch（public/examples）以及 mock mode 用的對應 fixture
// - combo_lock：真實錄製（shared/fixtures/real_repair），從 ground-truth spec 開始，首輪失敗、模型自己修好
// - traffic_light：腳本示範（shared/fixtures/traffic_light_scripted，Verilog 是手寫的、log 來自真的 iverilog），
//   用來示範確認步驟：模型讀反一條箭頭，使用者點一下翻回來
// - seq_101：手寫的範例事件
import realEvents from '../../shared/fixtures/real_repair/events.json';
import realSpec from '../../shared/fixtures/real_repair/spec.json';
import realWave from '../../shared/fixtures/real_repair/vcd.json';
import sharedEvents from '../../shared/fixtures/traffic_light_scripted/events.json';
import sharedSpec from '../../shared/fixtures/traffic_light_scripted/spec.json';
import sharedWave from '../../shared/fixtures/traffic_light_scripted/vcd.json';
import { seqEvents, seqSpec, seqWave } from './mock/seqDetector';
import type { DesignSpec, RunEvent, WaveJson } from './types';
import type { MessageKey } from './i18n/messages';

export interface Example {
  id: string;
  title: MessageKey;
  blurb: MessageKey;
  /** Recorded run = 模型真實跑出來的事件；Scripted demo = 腳本化的示範；Sample run = 手寫的範例事件 */
  source: 'Recorded run' | 'Scripted demo' | 'Sample run';
  /** 畫面顯示用的壓縮圖（WebP，約 40 到 90 KB） */
  image: string;
  /** live 模式送給 vision model 的原始 PNG（eval 用的同一張，不重新壓縮以免影響辨識） */
  upload: string;
  spec: DesignSpec;
  /** mock 的確認步驟顯示的「模型讀到的」spec；沒有就等於 spec（讀對了） */
  visionSpec?: DesignSpec;
  /** 確認步驟上方的說明（這份資料從哪裡來），demo 要誠實標示 */
  confirmNote?: MessageKey;
  events: RunEvent[];
  wave: WaveJson;
}

const tlSpec = sharedSpec as DesignSpec;

/**
 * 影片的關鍵畫面：模型把 GREEN → YELLOW 那條箭頭讀反了（eval 裡最常見的錯，見 docs/BUILDLOG.md），
 * YELLOW 因此從 RED 走不到，確認畫面會標出來；使用者點一下箭頭把它翻回來，再按「Looks right, build it」。
 */
export const trafficLightMisread: DesignSpec = {
  ...tlSpec,
  transitions: tlSpec.transitions.map((t) => (t.from === 'GREEN' && t.to === 'YELLOW' ? { ...t, from: 'YELLOW', to: 'GREEN' } : t)),
  notes: 'Read 3 states and 3 arrows. Arrow from YELLOW back to RED has no label; assumed unconditional.',
};

export const EXAMPLES = {
  traffic_light: {
    id: 'traffic_light',
    title: 'Traffic light',
    blurb: 'Shows the confirm step: one arrow is read backwards and you flip it. The build after it is scripted.',
    source: 'Scripted demo',
    image: `${import.meta.env.BASE_URL}examples/traffic_light.webp`,
    upload: `${import.meta.env.BASE_URL}examples/traffic_light.png`,
    spec: tlSpec,
    visionSpec: trafficLightMisread,
    confirmNote:
      'Hand-written sample. The misread arrow is staged to show the most common vision mistake from the eval, and the repair below uses hand-written Verilog.',
    events: sharedEvents as RunEvent[],
    wave: sharedWave as WaveJson,
  },
  combo_lock: {
    id: 'combo_lock',
    title: 'Combo lock',
    blurb: 'Real recording. Attempt 1 fails 13 of 58 checks because two states share an encoding; the model repairs it.',
    source: 'Recorded run',
    image: `${import.meta.env.BASE_URL}examples/combo_lock.webp`,
    upload: `${import.meta.env.BASE_URL}examples/combo_lock.png`,
    spec: realSpec as DesignSpec,
    confirmNote:
      'Real recording from qwen2.5-coder:7b. It starts from the hand-checked spec for this sketch, not from the vision model, so there is nothing to fix here.',
    events: realEvents as RunEvent[],
    wave: realWave as WaveJson,
  },
  seq_101: {
    id: 'seq_101',
    title: '101 detector',
    blurb: 'Lights an LED each time the input reads 1, 0, 1. Takes three attempts.',
    source: 'Sample run',
    image: `${import.meta.env.BASE_URL}examples/seq_101.webp`,
    upload: `${import.meta.env.BASE_URL}examples/seq_101.png`,
    spec: seqSpec,
    events: seqEvents,
    wave: seqWave,
  },
} satisfies Record<string, Example>;

export type ExampleId = keyof typeof EXAMPLES;

/** 每個執行畫面都要講清楚資料來源（給測試者與看影片的人）：真實錄製 vs 手寫範例 */
export interface RunSource {
  /** 標題旁的短標籤 */
  label: MessageKey;
  /** true = 手寫／腳本資料，畫面不能說「模型讀到」「模型花了幾秒」 */
  scripted: boolean;
  /** true = 沒經過 vision model，直接從正確的 spec 開始 */
  fromCorrectSpec: boolean;
}

const SOURCES: Record<Example['source'], RunSource> = {
  'Recorded run': { label: 'Real recording (from the correct spec)', scripted: false, fromCorrectSpec: true },
  'Scripted demo': { label: 'Hand-written sample', scripted: true, fromCorrectSpec: false },
  'Sample run': { label: 'Hand-written sample', scripted: true, fromCorrectSpec: false },
};

/** 首頁卡片與執行畫面共用同一個來源標籤 */
export function sourceOf(ex: Example): RunSource {
  return SOURCES[ex.source];
}

/** mock run id 的格式是 `mock:<exampleId>:<timestamp>`；不認得就回傳 undefined */
export function exampleForRun(runId: string | undefined): Example | undefined {
  if (!runId?.startsWith('mock:')) return undefined;
  const id = runId.split(':')[1];
  return id in EXAMPLES ? EXAMPLES[id as ExampleId] : undefined;
}

/** live run 回傳 undefined（真的模型在跑，不需要額外標示） */
export function runSource(runId: string | undefined): RunSource | undefined {
  const ex = exampleForRun(runId);
  return ex ? sourceOf(ex) : undefined;
}

export function isExampleId(v: string | null): v is ExampleId {
  return v !== null && Object.prototype.hasOwnProperty.call(EXAMPLES, v);
}
