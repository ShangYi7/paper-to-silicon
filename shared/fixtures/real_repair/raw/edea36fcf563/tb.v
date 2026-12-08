// Auto-generated self-checking testbench (deterministic, derived from DesignSpec).
// Design: lock_fsm   reset state: LOCKED
// Transition priority: first listed matching transition wins; otherwise the FSM holds its state.
//   LOCKED -> ALARM  when (key == 2'b00)
//   LOCKED -> K1  when (key == 2'b10)
//   ALARM -> LOCKED  when (key == 2'b00)
//   ALARM -> K2  when (key == 2'b11)
//   K1 -> ALARM  when (key == 2'b11)
//   K1 -> K2  when (key == 2'b01)
//   K2 -> OPEN  when (key == 2'b11)
//   K2 -> ALARM  when (key == 2'b10)
//   OPEN -> K2  when (key == 2'b10)
// exp_state encoding (for the waveform viewer): 0=LOCKED, 1=ALARM, 2=OPEN, 3=K1, 4=K2
`timescale 1ns/1ps
module tb;
  reg clk = 1'b0;
  reg rst_n = 1'b0;
  reg [1:0] key = 0;
  wire unlock;
  wire err;
  integer errors = 0;
  integer exp_state = 0;
  fsm_core dut (.clk(clk), .rst_n(rst_n), .key(key), .unlock(unlock), .err(err));
  always #5 clk = ~clk;
  initial begin #2000000; $display("FAIL timeout: simulation did not finish"); $finish; end
  initial begin
    $dumpfile("wave.vcd");
    $dumpvars(0, tb);
    // step 0: reset
    key = 0;
    rst_n = 1'b0;
    @(negedge clk); @(negedge clk);
    rst_n = 1'b1;
    #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 0: after reset expected state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 1: LOCKED -> ALARM on (key == 2'b00)
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 1: in state LOCKED with inputs key=2'b00 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 2: walk to LOCKED
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 2: in state ALARM with inputs key=2'b00 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 3: LOCKED -> K1 on (key == 2'b10)
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 3;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 3: in state LOCKED with inputs key=2'b10 expected next state K1 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 4: walk to ALARM
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 4: in state K1 with inputs key=2'b11 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 5: ALARM -> LOCKED on (key == 2'b00)
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 5: in state ALARM with inputs key=2'b00 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 6: walk to ALARM
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 6: in state LOCKED with inputs key=2'b00 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 7: ALARM -> K2 on (key == 2'b11)
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 7: in state ALARM with inputs key=2'b11 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 8: walk to K1
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 8: in state K2 with inputs key=2'b10 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 9: walk to K1
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 9: in state ALARM with inputs key=2'b00 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 10: walk to K1
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 3;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 10: in state LOCKED with inputs key=2'b10 expected next state K1 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 11: K1 -> ALARM on (key == 2'b11)
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 11: in state K1 with inputs key=2'b11 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 12: walk to K1
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 12: in state ALARM with inputs key=2'b00 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 13: walk to K1
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 3;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 13: in state LOCKED with inputs key=2'b10 expected next state K1 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 14: K1 -> K2 on (key == 2'b01)
    @(negedge clk);
    key = 2'b01;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 14: in state K1 with inputs key=2'b01 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 15: K2 -> OPEN on (key == 2'b11)
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 2;
    if (unlock !== 1'b1 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 15: in state K2 with inputs key=2'b11 expected next state OPEN (unlock=1'b1, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 16: walk to K2
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 16: in state OPEN with inputs key=2'b10 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 17: K2 -> ALARM on (key == 2'b10)
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 17: in state K2 with inputs key=2'b10 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 18: walk to OPEN
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 18: in state ALARM with inputs key=2'b11 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 19: walk to OPEN
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 2;
    if (unlock !== 1'b1 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 19: in state K2 with inputs key=2'b11 expected next state OPEN (unlock=1'b1, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 20: OPEN -> K2 on (key == 2'b10)
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 20: in state OPEN with inputs key=2'b10 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 21: walk to LOCKED
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 21: in state K2 with inputs key=2'b10 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 22: walk to LOCKED
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 22: in state ALARM with inputs key=2'b00 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 23: LOCKED holds when no condition is true
    @(negedge clk);
    key = 2'b01;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 23: in state LOCKED with inputs key=2'b01 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 24: walk to ALARM
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 24: in state LOCKED with inputs key=2'b00 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 25: ALARM holds when no condition is true
    @(negedge clk);
    key = 2'b01;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 25: in state ALARM with inputs key=2'b01 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 26: walk to OPEN
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 26: in state ALARM with inputs key=2'b11 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 27: walk to OPEN
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 2;
    if (unlock !== 1'b1 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 27: in state K2 with inputs key=2'b11 expected next state OPEN (unlock=1'b1, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 28: OPEN holds when no condition is true
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 2;
    if (unlock !== 1'b1 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 28: in state OPEN with inputs key=2'b00 expected next state OPEN (unlock=1'b1, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 29: walk to K1
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 29: in state OPEN with inputs key=2'b10 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 30: walk to K1
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 30: in state K2 with inputs key=2'b10 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 31: walk to K1
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 31: in state ALARM with inputs key=2'b00 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 32: walk to K1
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 3;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 32: in state LOCKED with inputs key=2'b10 expected next state K1 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 33: K1 holds when no condition is true
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 3;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 33: in state K1 with inputs key=2'b00 expected next state K1 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 34: walk to K2
    @(negedge clk);
    key = 2'b01;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 34: in state K1 with inputs key=2'b01 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 35: K2 holds when no condition is true
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 35: in state K2 with inputs key=2'b00 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 36: random
    @(negedge clk);
    key = 2'b01;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 36: in state K2 with inputs key=2'b01 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 37: random
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 37: in state K2 with inputs key=2'b00 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 38: random
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 38: in state K2 with inputs key=2'b10 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 39: random
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 39: in state ALARM with inputs key=2'b00 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 40: random
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 40: in state LOCKED with inputs key=2'b11 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 41: random
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 41: in state LOCKED with inputs key=2'b11 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 42: random
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 42: in state LOCKED with inputs key=2'b11 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 43: random
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 43: in state LOCKED with inputs key=2'b11 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 44: random
    @(negedge clk);
    key = 2'b01;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 44: in state LOCKED with inputs key=2'b01 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 45: random
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 45: in state LOCKED with inputs key=2'b00 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 46: random
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 46: in state ALARM with inputs key=2'b11 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 47: random
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 47: in state K2 with inputs key=2'b00 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 48: random
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 2;
    if (unlock !== 1'b1 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 48: in state K2 with inputs key=2'b11 expected next state OPEN (unlock=1'b1, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 49: random
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 2;
    if (unlock !== 1'b1 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 49: in state OPEN with inputs key=2'b11 expected next state OPEN (unlock=1'b1, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 50: random
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 2;
    if (unlock !== 1'b1 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 50: in state OPEN with inputs key=2'b00 expected next state OPEN (unlock=1'b1, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 51: random
    @(negedge clk);
    key = 2'b11;
    @(posedge clk); #1;
    exp_state = 2;
    if (unlock !== 1'b1 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 51: in state OPEN with inputs key=2'b11 expected next state OPEN (unlock=1'b1, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 52: random
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 52: in state OPEN with inputs key=2'b10 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 53: random
    @(negedge clk);
    key = 2'b01;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 53: in state K2 with inputs key=2'b01 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 54: random
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 4;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 54: in state K2 with inputs key=2'b00 expected next state K2 (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 55: random
    @(negedge clk);
    key = 2'b10;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 55: in state K2 with inputs key=2'b10 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 56: random
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 56: in state ALARM with inputs key=2'b00 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 57: random
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 57: in state LOCKED with inputs key=2'b00 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    // step 58: random
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 0;
    if (unlock !== 1'b0 || err !== 1'b0) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 58: in state ALARM with inputs key=2'b00 expected next state LOCKED (unlock=1'b0, err=1'b0), got unlock=%b, err=%b", unlock, err);
    end
    // step 59: random
    @(negedge clk);
    key = 2'b00;
    @(posedge clk); #1;
    exp_state = 1;
    if (unlock !== 1'b0 || err !== 1'b1) begin
      errors = errors + 1;
      if (errors <= 6) $display("FAIL step 59: in state LOCKED with inputs key=2'b00 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=%b, err=%b", unlock, err);
    end
    @(negedge clk);
    if (errors == 0) $display("PASS all %0d checks", 60);
    else $display("FAIL %0d of %0d checks mismatched", errors, 60);
    $finish;
  end
endmodule
