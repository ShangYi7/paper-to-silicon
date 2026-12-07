// 內建範例 sketch（public/examples）以及 mock mode 用的對應 fixture
import { trafficEvents, trafficSpec, trafficWave } from './mock/trafficLight';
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
    blurb: 'Three states, one button. Press go to advance.',
    image: '/examples/traffic_light.png',
    spec: trafficSpec,
    events: trafficEvents,
    wave: trafficWave,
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
