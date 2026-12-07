"""決定性的 (NOT AI) 板子 wrapper：把 fsm_core 的 port 接到虛擬開發板的腳位。

Board pin contract (docs/SPEC.md):
  top(input clk, input rst_n, input [3:0] btn, output [7:0] led, output [6:0] hex0, output [6:0] hex1)

7-segment 編碼：active-high，bit0=a, bit1=b, ... bit6=g。
寬度 <= 4 的 output 接到 hex 時會經過 hex decoder（顯示 0-F）；寬度 >= 5 的直接當 segment 用。
"""
from __future__ import annotations

import re

from .schema import DesignSpec

PIN_WIDTH = {"btn": 4, "led": 8, "hex0": 7, "hex1": 7}
_PIN_RE = re.compile(r"^\s*(btn|led|hex0|hex1)\s*(?:\[\s*(\d+)\s*(?::\s*(\d+)\s*)?\])?\s*$", re.I)


def parse_pin(text: str) -> tuple[str, int, int] | None:
    """'led[2:0]' -> ('led', 2, 0)；'hex0' -> ('hex0', 6, 0)。"""
    m = _PIN_RE.match(text or "")
    if not m:
        return None
    pin = m.group(1).lower()
    full = PIN_WIDTH[pin]
    if m.group(2) is None:
        return pin, full - 1, 0
    hi = int(m.group(2))
    lo = int(m.group(3)) if m.group(3) is not None else hi
    if hi < lo:
        hi, lo = lo, hi
    if hi >= full:
        return None
    return pin, hi, lo


def resolve_board_map(spec: DesignSpec) -> dict[str, str]:
    """驗證 spec.board_map；不合法 / 重疊 / 缺漏的就自動分配。回傳最終 mapping。"""
    used: dict[str, set[int]] = {k: set() for k in PIN_WIDTH}
    result: dict[str, str] = {}

    def claim(name: str, pin: str, hi: int, lo: int) -> bool:
        bits = set(range(lo, hi + 1))
        if bits & used[pin]:
            return False
        used[pin] |= bits
        result[name] = pin if (pin.startswith("hex") and hi == 6 and lo == 0) else (
            f"{pin}[{hi}]" if hi == lo else f"{pin}[{hi}:{lo}]"
        )
        return True

    pending_in, pending_out = [], []
    for p in spec.inputs:
        parsed = parse_pin(spec.board_map.get(p.name, ""))
        if not (parsed and parsed[0] == "btn" and claim(p.name, *parsed)):
            pending_in.append(p)
    for p in spec.outputs:
        parsed = parse_pin(spec.board_map.get(p.name, ""))
        if not (parsed and parsed[0] != "btn" and claim(p.name, *parsed)):
            pending_out.append(p)

    for p in pending_in:
        free = [b for b in range(4) if b not in used["btn"]]
        need = min(p.width, len(free))
        if need == 0:
            continue
        # 找連續的空位
        for start in free:
            if all((start + k) in free for k in range(need)):
                claim(p.name, "btn", start + need - 1, start)
                break
    for p in pending_out:
        free = [b for b in range(8) if b not in used["led"]]
        placed = False
        for start in free:
            if start + p.width <= 8 and all((start + k) in free for k in range(p.width)):
                placed = claim(p.name, "led", start + p.width - 1, start)
                break
        if not placed:
            for hx in ("hex0", "hex1"):
                if not used[hx]:
                    claim(p.name, hx, 6, 0)
                    break
    return result


def generate_top(spec: DesignSpec) -> tuple[str, dict[str, str]]:
    mapping = resolve_board_map(spec)
    widths = {p.name: p.width for p in spec.inputs + spec.outputs}
    bits: dict[str, list[str]] = {pin: ["1'b0"] * w for pin, w in PIN_WIDTH.items() if pin != "btn"}
    lines: list[str] = []
    w = lines.append
    w("// Auto-generated board wrapper (deterministic template, not AI).")
    w("// Mapping: " + (", ".join(f"{k} -> {v}" for k, v in mapping.items()) or "(none)"))
    w("`timescale 1ns/1ps")
    w("module top(")
    w("    input  wire       clk,")
    w("    input  wire       rst_n,")
    w("    input  wire [3:0] btn,")
    w("    output wire [7:0] led,")
    w("    output wire [6:0] hex0,")
    w("    output wire [6:0] hex1")
    w(");")
    w("  function [6:0] hex7seg(input [3:0] v);")
    w("    case (v)")
    segs = [0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F, 0x77, 0x7C, 0x39, 0x5E, 0x79, 0x71]
    for i, s in enumerate(segs):
        w(f"      4'h{i:X}: hex7seg = 7'b{s:07b};")
    w("      default: hex7seg = 7'b0000000;")
    w("    endcase")
    w("  endfunction")

    conns = [".clk(clk)", ".rst_n(rst_n)"]
    for p in spec.inputs:
        sig = f"in_{p.name}"
        rng = f"[{p.width - 1}:0] " if p.width > 1 else ""
        pin = parse_pin(mapping[p.name]) if p.name in mapping else None
        if pin:
            _, hi, lo = pin
            n = hi - lo + 1
            src = f"btn[{hi}:{lo}]" if n > 1 else f"btn[{lo}]"
            if n < p.width:
                src = f"{{{p.width - n}'b0, {src}}}"
            w(f"  wire {rng}{sig} = {src};")
        else:
            w(f"  wire {rng}{sig} = 0;  // no free button")
        conns.append(f".{p.name}({sig})")
    for p in spec.outputs:
        sig = f"out_{p.name}"
        rng = f"[{p.width - 1}:0] " if p.width > 1 else ""
        w(f"  wire {rng}{sig};")
        conns.append(f".{p.name}({sig})")
        pin = parse_pin(mapping.get(p.name, ""))
        if not pin:
            continue
        pname, hi, lo = pin
        if pname.startswith("hex") and hi - lo == 6:
            if p.width <= 4:
                w(f"  wire [6:0] seg_{p.name} = hex7seg({sig});")
                for k in range(7):
                    bits[pname][k] = f"seg_{p.name}[{k}]"
            else:
                for k in range(min(7, p.width)):
                    bits[pname][k] = f"{sig}[{k}]"
            continue
        for k, b in enumerate(range(lo, hi + 1)):
            if k < p.width:
                bits[pname][b] = f"{sig}[{k}]" if p.width > 1 else sig
    w(f"  fsm_core u_core ({', '.join(conns)});")
    for pin in ("led", "hex0", "hex1"):
        w(f"  assign {pin} = {{{', '.join(reversed(bits[pin]))}}};")
    w("endmodule")
    _ = widths
    return "\n".join(lines) + "\n", mapping


def board_testbench(cycles: int, btn_events: list[dict]) -> str:
    """產生 board 模擬用 testbench：每個 cycle 印一行 led/hex0/hex1。

    btn_event: {"cycle": int, "btn": int(0-3), "duration": int(預設 1)} -> 該按鈕在這些 cycle 被按住 (=1)。
    """
    cycles = max(1, min(int(cycles), 5000))
    pressed: dict[int, int] = {}
    for ev in btn_events:
        c = int(ev.get("cycle", 0))
        b = int(ev.get("btn", 0)) & 3
        d = max(1, int(ev.get("duration", 1)))
        for k in range(c, min(c + d, cycles)):
            pressed[k] = pressed.get(k, 0) | (1 << b)
    L = [
        "`timescale 1ns/1ps",
        "module board_tb;",
        "  reg clk = 1'b0; reg rst_n = 1'b0; reg [3:0] btn = 4'b0;",
        "  wire [7:0] led; wire [6:0] hex0; wire [6:0] hex1;",
        "  top u_top(.clk(clk), .rst_n(rst_n), .btn(btn), .led(led), .hex0(hex0), .hex1(hex1));",
        "  always #5 clk = ~clk;",
        "  integer c;",
        "  initial begin",
        "    @(negedge clk); @(negedge clk); rst_n = 1'b1; #1;",
        '    $display("C 0 %b %b %b", led, hex0, hex1);',
    ]
    # cycle 0 = 剛 reset 完的狀態；cycle k 的輸出 = 在 cycle k-1 套用 btn 後的那個 posedge 之後
    for c in range(1, cycles):
        val = pressed.get(c - 1, 0)
        wait_neg = "@(negedge clk); " if c > 1 else ""  # reset 剛在 negedge 釋放，第一步不要多等一個 posedge
        L.append(f"    {wait_neg}btn = 4'b{val:04b}; @(posedge clk); #1; $display(\"C {c} %b %b %b\", led, hex0, hex1);")
    L += ["    $finish;", "  end", "endmodule"]
    return "\n".join(L) + "\n"


def parse_board_output(text: str, cycles: int) -> dict:
    led, h0, h1 = [], [], []
    for line in text.splitlines():
        parts = line.split()
        if len(parts) == 5 and parts[0] == "C":
            def v(s: str) -> int:
                return int(s, 2) if set(s) <= {"0", "1"} else 0
            led.append(v(parts[2]))
            h0.append(v(parts[3]))
            h1.append(v(parts[4]))
    return {"cycles": cycles, "led": led, "hex0": h0, "hex1": h1}
