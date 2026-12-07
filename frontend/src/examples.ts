// 內建範例 sketch（public/examples）以及 mock mode 用的對應 fixture
// 紅綠燈範例用後端以真實 iverilog 錄下的 fixtures（shared/fixtures，由 backend/scripts/make_fixtures.py 產生）
import sharedEvents from '../../shared/fixtures/events.json';
import sharedSpec from '../../shared/fixtures/spec.json';
import sharedWave from '../../shared/fixtures/vcd.json';
import { seqEvents, seqSpec, seqWave } from './mock/seqDetector';
import type { DesignSpec, RunEvent, WaveJson } from './types';

export interface Example {
  id: string;
  title: string;
  blurb: string;
  image: string;
  spec: DesignSpec;
  events: RunEvent[];
  wave: WaveJson;
}

export const EXAMPLES = {
  traffic_light: {
    id: 'traffic_light',
    title: 'Traffic light',
    blurb: 'Three states, two buttons: go, then a pedestrian request.',
    image: '/examples/traffic_light.png',
    spec: sharedSpec as DesignSpec,
    events: sharedEvents as RunEvent[],
    wave: sharedWave as WaveJson,
  },
  seq_101: {
    id: 'seq_101',
    title: '“101” detector',
    blurb: 'Lights an LED whenever the input pattern 1-0-1 appears.',
    image: '/examples/seq_101.png',
    spec: seqSpec,
    events: seqEvents,
    wave: seqWave,
  },
} satisfies Record<string, Example>;

export type ExampleId = keyof typeof EXAMPLES;
