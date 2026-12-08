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

export type StageName = 'vision' | 'confirm' | 'rtl' | 'sim' | 'repair' | 'done';

export type RunEvent =
  | { type: 'stage'; stage: StageName; attempt?: number }
  | { type: 'spec'; spec: DesignSpec; warnings?: string[] }
  // vision 之後暫停，等使用者確認 spec（POST /api/runs/{id}/spec）；deadline 是 epoch 秒
  // note：只有 demo 資料會帶，說明這份資料的來源
  | { type: 'awaiting_confirm'; spec: DesignSpec; warnings?: string[]; deadline?: number; timeout_s?: number; note?: string }
  | { type: 'confirmed'; edited: boolean; edits?: number | null }
  // 前端自己產生（不是後端事件）：SSE 斷線重連中 / 已恢復
  | { type: 'connection'; status: 'reconnecting' | 'ok' }
  | {
      type: 'attempt';
      attempt: number;
      verilog: string;
      testbench: string;
      compile_log: string;
      sim_log: string;
      passed: boolean;
      // 後端額外欄位（additive，見 SPEC「Backend notes」）
      failure_stage?: 'compile' | 'sim' | 'timeout' | null;
      diff?: string;
      duration_s?: number;
    }
  | { type: 'done'; passed: boolean; attempts: number; run_id?: string }
  | { type: 'error'; message: string; stage?: StageName };

export type AttemptEvent = Extract<RunEvent, { type: 'attempt' }>;

export interface BtnEvent {
  cycle: number;
  btn: number;
  /** 按住幾個 cycle，預設 1 */
  duration?: number;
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
