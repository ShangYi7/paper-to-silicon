// Mock fixture（手寫，非真實錄製）：「101」序列偵測器，三次嘗試（compile error → overlap 錯誤 → PASS）
import type { DesignSpec, RunEvent, WaveJson } from '../types';

export const seqSpec: DesignSpec = {
  name: 'seq_101',
  kind: 'moore',
  inputs: [{ name: 'din', width: 1 }],
  outputs: [
    { name: 'hit', width: 1 },
    { name: 'phase', width: 4 },
  ],
  states: ['IDLE', 'GOT1', 'GOT10', 'FOUND'],
  reset_state: 'IDLE',
  transitions: [
    { from: 'IDLE', to: 'GOT1', cond: 'din' },
    { from: 'IDLE', to: 'IDLE', cond: '!din' },
    { from: 'GOT1', to: 'GOT10', cond: '!din' },
    { from: 'GOT1', to: 'GOT1', cond: 'din' },
    { from: 'GOT10', to: 'FOUND', cond: 'din' },
    { from: 'GOT10', to: 'IDLE', cond: '!din' },
    { from: 'FOUND', to: 'GOT1', cond: 'din' },
    { from: 'FOUND', to: 'GOT10', cond: '!din' },
  ],
  state_outputs: {
    IDLE: { hit: "1'b0", phase: "4'd0" },
    GOT1: { hit: "1'b0", phase: "4'd1" },
    GOT10: { hit: "1'b0", phase: "4'd2" },
    FOUND: { hit: "1'b1", phase: "4'd3" },
  },
  board_map: { din: 'btn[0]', hit: 'led[7]', phase: 'hex0' },
  notes: 'FOUND→GOT10 arrow was faint; read as "0".',
};

const testbench = `\`timescale 1ns/1ps
module tb;
  reg clk = 0, rst_n = 0, din = 0;
  wire hit;
  wire [3:0] phase;
  reg [9:0] pattern = 10'b1010110100;
  reg [9:0] expect  = 10'b0001010001;
  integer i, errors = 0;

  fsm_core dut(.clk(clk), .rst_n(rst_n), .din(din), .hit(hit), .phase(phase));
  always #5 clk = ~clk;

  initial begin
    $dumpfile("wave.vcd"); $dumpvars(0, tb);
    #12 rst_n = 1;
    for (i = 9; i >= 0; i = i - 1) begin
      din = pattern[i];
      @(negedge clk);
      if (hit !== expect[i]) begin
        $display("FAIL bit %0d: hit=%b expected=%b", 9 - i, hit, expect[i]);
        errors = errors + 1;
      end
    end
    // 與後端產生的 testbench 同一種總結行，畫面的檢查數才會一致
    if (errors == 0) $display("PASS all 10 checks");
    else $display("FAIL %0d of 10 checks mismatched", errors);
    $finish;
  end
endmodule
`;

const base = `module fsm_core(
  input  wire       clk,
  input  wire       rst_n,
  input  wire       din,
  output wire       hit,
  output reg  [3:0] phase
);
  localparam IDLE = 2'd0, GOT1 = 2'd1, GOT10 = 2'd2, FOUND = 2'd3;
  reg [1:0] state, next;

  always @(posedge clk or negedge rst_n)
    if (!rst_n) state <= IDLE;
    else        state <= next;

  always @(*) begin
    case (state)
      IDLE:  next = din ? GOT1  : IDLE;
      GOT1:  next = din ? GOT1  : GOT10;
      GOT10: next = din ? FOUND : IDLE;
      FOUND: next = din ? GOT1  : IDLE;
    endcase
  end

  assign hit = (state == FOUND);
  always @(*) phase = {2'b00, state};
endmodule
`;

// attempt 1：把 hit 宣告成 reg 又用 assign 驅動 → compile error
const broken = base.replace('output wire       hit,', 'output reg        hit,');

const fixed = base.replace('FOUND: next = din ? GOT1  : IDLE;', 'FOUND: next = din ? GOT1  : GOT10;');

export const seqEvents: RunEvent[] = [
  { type: 'stage', stage: 'vision', attempt: 0 },
  { type: 'spec', spec: seqSpec },
  { type: 'stage', stage: 'rtl', attempt: 1 },
  { type: 'stage', stage: 'sim', attempt: 1 },
  {
    type: 'attempt',
    attempt: 1,
    verilog: broken,
    testbench,
    compile_log:
      'design.v:23: error: reg hit; cannot be driven by primitives or continuous assignment.\ndesign.v:23: error: Output port expression must support continuous assignment.\n2 error(s) during elaboration.',
    sim_log: '',
    passed: false,
    failure_stage: 'compile',
    diff: '',
    duration_s: 5.2,
  },
  { type: 'stage', stage: 'repair', attempt: 2 },
  { type: 'stage', stage: 'sim', attempt: 2 },
  {
    type: 'attempt',
    attempt: 2,
    verilog: base,
    testbench,
    compile_log: '',
    sim_log: 'VCD info: dumpfile wave.vcd opened for output.\nFAIL bit 7: hit=0 expected=1\nFAIL 1 of 10 checks mismatched\ntb.v:28: $finish called at 112000 (1ps)',
    passed: false,
    failure_stage: 'sim',
    duration_s: 4.6,
  },
  { type: 'stage', stage: 'repair', attempt: 3 },
  { type: 'stage', stage: 'sim', attempt: 3 },
  {
    type: 'attempt',
    attempt: 3,
    verilog: fixed,
    testbench,
    compile_log: '',
    sim_log: 'VCD info: dumpfile wave.vcd opened for output.\nPASS all 10 checks\ntb.v:28: $finish called at 112000 (1ps)',
    passed: true,
    failure_stage: null,
    duration_s: 3.9,
  },
  { type: 'stage', stage: 'done', attempt: 3 },
  { type: 'done', passed: true, attempts: 3 },
];

export const seqWave: WaveJson = {
  signal: [
    { name: 'clk', wave: 'p..........' },
    { name: 'rst_n', wave: '01.........' },
    { name: 'din', wave: '0101.01.010' },
    { name: 'state', wave: '=.=====.===', data: ['IDLE', 'GOT1', 'GOT10', 'FOUND', 'GOT10', 'FOUND', 'GOT1', 'GOT10', 'FOUND', 'GOT10'] },
    { name: 'hit', wave: '0...10..10.' },
  ],
  head: { text: 'tb — seq_101' },
};
