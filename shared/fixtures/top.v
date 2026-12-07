// Auto-generated board wrapper (deterministic template, not AI).
// Mapping: go -> btn[0], ped -> btn[1], light -> led[2:0]
`timescale 1ns/1ps
module top(
    input  wire       clk,
    input  wire       rst_n,
    input  wire [3:0] btn,
    output wire [7:0] led,
    output wire [6:0] hex0,
    output wire [6:0] hex1
);
  function [6:0] hex7seg(input [3:0] v);
    case (v)
      4'h0: hex7seg = 7'b0111111;
      4'h1: hex7seg = 7'b0000110;
      4'h2: hex7seg = 7'b1011011;
      4'h3: hex7seg = 7'b1001111;
      4'h4: hex7seg = 7'b1100110;
      4'h5: hex7seg = 7'b1101101;
      4'h6: hex7seg = 7'b1111101;
      4'h7: hex7seg = 7'b0000111;
      4'h8: hex7seg = 7'b1111111;
      4'h9: hex7seg = 7'b1101111;
      4'hA: hex7seg = 7'b1110111;
      4'hB: hex7seg = 7'b1111100;
      4'hC: hex7seg = 7'b0111001;
      4'hD: hex7seg = 7'b1011110;
      4'hE: hex7seg = 7'b1111001;
      4'hF: hex7seg = 7'b1110001;
      default: hex7seg = 7'b0000000;
    endcase
  endfunction
  wire in_go = btn[0];
  wire in_ped = btn[1];
  wire [2:0] out_light;
  fsm_core u_core (.clk(clk), .rst_n(rst_n), .go(in_go), .ped(in_ped), .light(out_light));
  assign led = {1'b0, 1'b0, 1'b0, 1'b0, 1'b0, out_light[2], out_light[1], out_light[0]};
  assign hex0 = {1'b0, 1'b0, 1'b0, 1'b0, 1'b0, 1'b0, 1'b0};
  assign hex1 = {1'b0, 1'b0, 1'b0, 1'b0, 1'b0, 1'b0, 1'b0};
endmodule
