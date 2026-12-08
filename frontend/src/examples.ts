// 內建範例 sketch（public/examples）以及 mock mode 用的對應 fixture
// 紅綠燈範例用後端以真實 iverilog 錄下的 fixtures（shared/fixtures/traffic_light_scripted，由 backend/scripts/make_fixtures.py 產生）
import sharedEvents from '../../shared/fixtures/traffic_light_scripted/events.json';
import sharedSpec from '../../shared/fixtures/traffic_light_scripted/spec.json';
import sharedWave from '../../shared/fixtures/traffic_light_scripted/vcd.json';
import { seqEvents, seqSpec, seqWave } from './mock/seqDetector';
import type { DesignSpec, RunEvent, WaveJson } from './types';

export interface Example {
  id: string;
  title: string;
  blurb: string;
  /** Recorded run = 後端真實錄下的事件；Sample run = 手寫的示範事件 */
  source: 'Recorded run' | 'Sample run';
  image: string;
  spec: DesignSpec;
  /** mock 的確認步驟顯示的「模型讀到的」spec；沒有就等於 spec（讀對了） */
  visionSpec?: DesignSpec;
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
    blurb: 'Three states and two inputs. The model reads one arrow backwards; flip it, then the code model fixes one line.',
    source: 'Recorded run',
    image: '/examples/traffic_light.png',
    spec: tlSpec,
    visionSpec: trafficLightMisread,
    events: sharedEvents as RunEvent[],
    wave: sharedWave as WaveJson,
  },
  seq_101: {
    id: 'seq_101',
    title: '101 detector',
    blurb: 'Lights an LED each time the input reads 1, 0, 1. Takes three attempts.',
    source: 'Sample run',
    image: '/examples/seq_101.png',
    spec: seqSpec,
    events: seqEvents,
    wave: seqWave,
  },
} satisfies Record<string, Example>;

export type ExampleId = keyof typeof EXAMPLES;
