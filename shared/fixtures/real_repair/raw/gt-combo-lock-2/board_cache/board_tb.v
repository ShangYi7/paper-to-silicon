`timescale 1ns/1ps
module board_tb;
  reg clk = 1'b0; reg rst_n = 1'b0; reg [3:0] btn = 4'b0;
  wire [7:0] led; wire [6:0] hex0; wire [6:0] hex1;
  reg [3:0] stim [0:4999];
  reg [8*1024-1:0] stim_file;
  integer c, cycles;
  top u_top(.clk(clk), .rst_n(rst_n), .btn(btn), .led(led), .hex0(hex0), .hex1(hex1));
  always #5 clk = ~clk;
  initial begin
    for (c = 0; c < 5000; c = c + 1) stim[c] = 4'b0;
    if (!$value$plusargs("cycles=%d", cycles)) cycles = 200;
    if ($value$plusargs("stim=%s", stim_file)) $readmemh(stim_file, stim);
    // reset 在 negedge 釋放；cycle 0 = reset 後的狀態
    @(negedge clk); @(negedge clk); rst_n = 1'b1; #1;
    $display("C 0 %b %b %b", led, hex0, hex1);
    // cycle k 的輸出 = cycle k-1 的 btn 被 posedge 取樣之後
    for (c = 1; c < cycles; c = c + 1) begin
      if (c > 1) @(negedge clk);
      btn = stim[c - 1];
      @(posedge clk); #1;
      $display("C %0d %b %b %b", c, led, hex0, hex1);
    end
    $finish;
  end
endmodule
