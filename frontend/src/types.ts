// 與 docs/SPEC.md 對應的共用型別（shared contract）

export interface Port {
  name: string;
  width: number;
}

export interface Transition {
  from: string;
  to: string;
  cond: string;
}

export interface DesignSpec {
  name: string;
  kind: 'moore' | 'mealy' | string;
  inputs: Port[];
  outputs: Port[];
  states: string[];
  reset_state: string;
  transitions: Transition[];
  state_outputs: Record<string, Record<string, string>>;
  board_map: Record<string, string>;
  notes?: string;
}

export type StageName = 'vision' | 'rtl' | 'sim' | 'repair' | 'done';

export type RunEvent =
  | { type: 'stage'; stage: StageName; attempt?: number }
  | { type: 'spec'; spec: DesignSpec }
  | {
      type: 'attempt';
      attempt: number;
      verilog: string;
      testbench: string;
      compile_log: string;
      sim_log: string;
      passed: boolean;
    }
  | { type: 'done'; passed: boolean; attempts: number }
  | { type: 'error'; message: string };

export type AttemptEvent = Extract<RunEvent, { type: 'attempt' }>;

export interface BtnEvent {
  cycle: number;
  btn: number;
}

export interface BoardRequest {
  cycles: number;
  btn_events: BtnEvent[];
}

export interface BoardResponse {
  cycles: number;
  led: number[];
  hex0: number[];
  hex1: number[];
}

/** WaveDrom WaveJSON */
export interface WaveJson {
  signal: unknown[];
  [k: string]: unknown;
}
