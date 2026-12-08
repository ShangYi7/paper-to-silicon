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
  events: RunEvent[];
  wave: WaveJson;
}

export const EXAMPLES = {
  traffic_light: {
    id: 'traffic_light',
    title: 'Traffic light',
    blurb: 'Three states and two inputs. The first attempt fails 13 of 31 checks and the model fixes one line.',
    source: 'Recorded run',
    image: `${import.meta.env.BASE_URL}examples/traffic_light.png`,
    spec: sharedSpec as DesignSpec,
    events: sharedEvents as RunEvent[],
    wave: sharedWave as WaveJson,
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
