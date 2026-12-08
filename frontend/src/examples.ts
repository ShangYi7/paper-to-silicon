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

export interface Example {
  id: string;
  title: string;
  blurb: string;
  /** Recorded run = 模型真實跑出來的事件；Scripted demo = 腳本化的示範；Sample run = 手寫的範例事件 */
  source: 'Recorded run' | 'Scripted demo' | 'Sample run';
  image: string;
  spec: DesignSpec;
  /** mock 的確認步驟顯示的「模型讀到的」spec；沒有就等於 spec（讀對了） */
  visionSpec?: DesignSpec;
  /** 確認步驟上方的說明（這份資料從哪裡來），demo 要誠實標示 */
  confirmNote?: string;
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
  transitions: tlSpec.transitions.map((t) => (t.from === "GREEN" && t.to === "YELLOW" ? { ...t, from: "YELLOW", to: "GREEN" } : t)),
  notes: "Read 3 states and 3 arrows. Arrow from YELLOW back to RED has no label; assumed unconditional.",
};

export const EXAMPLES = {
  traffic_light: {
    id: 'traffic_light',
    title: 'Traffic light',
    blurb: 'Shows the confirm step: one arrow is read backwards and you flip it. The build after it is scripted.',
    source: 'Scripted demo',
    image: `${import.meta.env.BASE_URL}examples/traffic_light.png`,
    spec: tlSpec,
    visionSpec: trafficLightMisread,
    confirmNote:
      'Scripted demo. The misread arrow is staged to show the most common vision mistake from the eval, and the repair below uses hand-written Verilog.',
    events: sharedEvents as RunEvent[],
    wave: sharedWave as WaveJson,
  },
  combo_lock: {
    id: 'combo_lock',
    title: 'Combo lock',
    blurb: 'Real recording. Attempt 1 fails 13 of 58 checks because two states share an encoding; the model repairs it.',
    source: 'Recorded run',
    image: `${import.meta.env.BASE_URL}examples/combo_lock.png`,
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
    image: `${import.meta.env.BASE_URL}examples/seq_101.png`,
    spec: seqSpec,
    events: seqEvents,
    wave: seqWave,
  },
} satisfies Record<string, Example>;

export type ExampleId = keyof typeof EXAMPLES;
