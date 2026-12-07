// Mock fixture：紅綠燈 FSM，三次嘗試（compile error → sim FAIL → PASS）
// 格式完全依照 docs/SPEC.md 的 SSE 事件定義
import type { DesignSpec, RunEvent, WaveJson } from '../types';

export const trafficSpec: DesignSpec = {
  name: 'traffic_light',
  kind: 'moore',
  inputs: [{ name: 'go', width: 1 }],
  outputs: [
    { name: 'light', width: 3 },
    { name: 'phase', width: 4 },
  ],
  states: ['RED', 'GREEN', 'YELLOW'],
  reset_state: 'RED',
  transitions: [
    { from: 'RED', to: 'GREEN', cond: 'go' },
    { from: 'RED', to: 'RED', cond: '!go' },
    { from: 'GREEN', to: 'YELLOW', cond: 'go' },
    { from: 'GREEN', to: 'GREEN', cond: '!go' },
    { from: 'YELLOW', to: 'RED', cond: '1' },
  ],
  state_outputs: {
    RED: { light: "3'b100", phase: "4'd0" },
    GREEN: { light: "3'b001", phase: "4'd1" },
    YELLOW: { light: "3'b010", phase: "4'd2" },
  },
  board_map: { go: 'btn[0]', light: 'led[2:0]', phase: 'hex0' },
  notes: 'Arrow from YELLOW back to RED had no label; assumed unconditional.',
};

const testbench = `\`timescale 1ns/1ps
module tb;
  reg clk = 0, rst_n = 0, go = 0;
  wire [2:0] light;
  wire [3:0] phase;
  integer errors = 0;

  fsm_core dut(.clk(clk), .rst_n(rst_n), .go(go), .light(light), .phase(phase));
  always #5 clk = ~clk;

  task expect_light(input [2:0] want, input [8*8-1:0] tag);
    if (light !== want) begin
      $display("FAIL %0s: light=%b expected=%b", tag, light, want);
      errors = errors + 1;
    end
  endtask

  initial begin
    $dumpfile("wave.vcd"); $dumpvars(0, tb);
    #12 rst_n = 1;
    @(negedge clk) expect_light(3'b100, "RESET");
    go = 1; @(negedge clk) expect_light(3'b001, "R->G");
    @(negedge clk) expect_light(3'b010, "G->Y");
    go = 0; @(negedge clk) expect_light(3'b100, "Y->R");
    @(negedge clk) expect_light(3'b100, "R hold");
    if (errors == 0) $display("PASS");
    $finish;
  end
endmodule
`;

const v1 = `module fsm_core(
  input  wire       clk,
  input  wire       rst_n,
  input  wire       go,
  output reg  [2:0] light,
  output reg  [3:0] phase
);
  localparam RED = 2'd0, GREEN = 2'd1, YELLOW = 2'd2;
  reg [1:0] state, next;

  always @(posedge clk or negedge rst_n)
    if (!rst_n) state <= RED;
    else        state <= next;

  always @(*) begin
    next = state;
    case (state)
      RED:    if (go) next = GREEN;
      GREEN:  if (go) next = YELLOW;
      YELLOW: next = RED
    endcase
  end

  always @(*) begin
    case (state)
      RED:    begin light = 3'b100; phase = 4'd0; end
      GREEN:  begin light = 3'b001; phase = 4'd1; end
      YELLOW: begin light = 3'b010; phase = 4'd2; end
      default: begin light = 3'b000; phase = 4'd0; end
    endcase
  end
endmodule
`;

const v2 = `module fsm_core(
  input  wire       clk,
  input  wire       rst_n,
  input  wire       go,
  output reg  [2:0] light,
  output reg  [3:0] phase
);
  localparam RED = 2'd0, GREEN = 2'd1, YELLOW = 2'd2;
  reg [1:0] state, next;

  always @(posedge clk or negedge rst_n)
    if (!rst_n) state <= RED;
    else        state <= next;

  always @(*) begin
    next = state;
    case (state)
      RED:    if (go) next = GREEN;
      GREEN:  if (go) next = YELLOW;
      YELLOW: next = GREEN;
    endcase
  end

  always @(*) begin
    case (state)
      RED:    begin light = 3'b100; phase = 4'd0; end
      GREEN:  begin light = 3'b001; phase = 4'd1; end
      YELLOW: begin light = 3'b010; phase = 4'd2; end
      default: begin light = 3'b000; phase = 4'd0; end
    endcase
  end
endmodule
`;

const v3 = v2.replace('YELLOW: next = GREEN;', 'YELLOW: next = RED;');

export const trafficEvents: RunEvent[] = [
  { type: 'stage', stage: 'vision', attempt: 1 },
  { type: 'spec', spec: trafficSpec },
  { type: 'stage', stage: 'rtl', attempt: 1 },
  { type: 'stage', stage: 'sim', attempt: 1 },
  {
    type: 'attempt',
    attempt: 1,
    verilog: v1,
    testbench,
    compile_log:
      "design.v:21: syntax error\ndesign.v:21: error: Incomprehensible case expression.\ndesign.v:22: syntax error\nI give up.",
    sim_log: '',
    passed: false,
  },
  { type: 'stage', stage: 'repair', attempt: 2 },
  { type: 'stage', stage: 'sim', attempt: 2 },
  {
    type: 'attempt',
    attempt: 2,
    verilog: v2,
    testbench,
    compile_log: '',
    sim_log:
      'VCD info: dumpfile wave.vcd opened for output.\nFAIL Y->R: light=001 expected=100\nFAIL R hold: light=010 expected=100\ntb.v:37: $finish called at 52000 (1ps)',
    passed: false,
  },
  { type: 'stage', stage: 'repair', attempt: 3 },
  { type: 'stage', stage: 'sim', attempt: 3 },
  {
    type: 'attempt',
    attempt: 3,
    verilog: v3,
    testbench,
    compile_log: '',
    sim_log: 'VCD info: dumpfile wave.vcd opened for output.\nPASS\ntb.v:37: $finish called at 52000 (1ps)',
    passed: true,
  },
  { type: 'stage', stage: 'done', attempt: 3 },
  { type: 'done', passed: true, attempts: 3 },
];

export const trafficWave: WaveJson = {
  signal: [
    { name: 'clk', wave: 'p.......' },
    { name: 'rst_n', wave: '01......' },
    { name: 'go', wave: '0.1..0..' },
    ['fsm', { name: 'state', wave: '=..===..', data: ['RED', 'GREEN', 'YELLOW', 'RED'] }, { name: 'light', wave: '=..===..', data: ['100', '001', '010', '100'] }],
  ],
  head: { text: 'tb — traffic_light' },
};
