"""虛擬板子模擬（cached）：每個 run 只 compile 一次 board.vvp，之後每次按按鈕只跑 vvp。

stimulus 在 runtime 用 $readmemh 從檔案讀入（每行一個 hex digit = 該 cycle 的 btn[3:0]），
cycle 數用 plusarg 傳入，所以同一個 board.vvp 可以重複使用。
"""
from __future__ import annotations

import hashlib
import shutil
import subprocess
import tempfile
import threading
import time
from pathlib import Path

from . import config
from .sim import compile_and_run
from .wrapper import parse_board_output

MAX_CYCLES = 5000

BOARD_TB = f"""`timescale 1ns/1ps
module board_tb;
  reg clk = 1'b0; reg rst_n = 1'b0; reg [3:0] btn = 4'b0;
  wire [7:0] led; wire [6:0] hex0; wire [6:0] hex1;
  reg [3:0] stim [0:{MAX_CYCLES - 1}];
  reg [8*1024-1:0] stim_file;
  integer c, cycles;
  top u_top(.clk(clk), .rst_n(rst_n), .btn(btn), .led(led), .hex0(hex0), .hex1(hex1));
  always #5 clk = ~clk;
  initial begin
    for (c = 0; c < {MAX_CYCLES}; c = c + 1) stim[c] = 4'b0;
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
"""

_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


def _lock_for(run_dir: Path) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(str(run_dir), threading.Lock())


class BoardError(RuntimeError):
    pass


def events_to_trace(cycles: int, btn_events: list[dict]) -> list[int]:
    """btn_events -> 每個 cycle 的 btn bitmask。"""
    trace = [0] * cycles
    for ev in btn_events:
        c = int(ev.get("cycle", 0))
        b = int(ev.get("btn", 0)) & 3
        d = max(1, int(ev.get("duration", 1)))
        for k in range(max(0, c), min(c + d, cycles)):
            trace[k] |= 1 << b
    return trace


def ensure_compiled(run_dir: Path) -> tuple[Path, bool]:
    """回傳 (board.vvp 路徑, 是否剛重新 compile)。design.v / top.v 內容變了就重編。"""
    design, top = run_dir / "design.v", run_dir / "top.v"
    if not design.exists() or not top.exists():
        raise BoardError("no design yet for this run")
    key = hashlib.sha256(design.read_bytes() + b"\0" + top.read_bytes() + BOARD_TB.encode()).hexdigest()
    cache = run_dir / "board_cache"
    vvp = cache / "board.vvp"
    with _lock_for(run_dir):
        if vvp.exists() and (cache / "key.txt").exists() and (cache / "key.txt").read_text() == key:
            return vvp, False
        cache.mkdir(exist_ok=True)
        shutil.copy(design, cache / "design.v")
        shutil.copy(top, cache / "top.v")
        (cache / "board_tb.v").write_text(BOARD_TB, encoding="utf-8")
        res = compile_and_run(cache, ["design.v", "top.v", "board_tb.v"], "board_tb", out_name="board.vvp",
                              run=False)
        if not res.compiled:
            raise BoardError(f"board simulation failed to compile: {res.compile_log[:1000]}")
        (cache / "key.txt").write_text(key)
        return vvp, True


def simulate(run_dir: Path, cycles: int, btn_events: list[dict] | None = None,
             btn_trace: list[int] | None = None) -> dict:
    cycles = max(1, min(int(cycles), MAX_CYCLES))
    t0 = time.perf_counter()
    vvp, compiled = ensure_compiled(run_dir)
    if btn_trace is not None:
        trace = [int(v) & 0xF for v in btn_trace[:cycles]] + [0] * max(0, cycles - len(btn_trace))
    else:
        trace = events_to_trace(cycles, btn_events or [])
    tmp = Path(tempfile.mkdtemp(prefix="stim_", dir=run_dir / "board_cache"))
    try:
        stim = tmp / "stim.hex"
        stim.write_text("\n".join(f"{v:x}" for v in trace) + "\n", encoding="ascii")
        p = subprocess.run(
            [config.vvp_exe(), "-n", str(vvp), f"+cycles={cycles}", f"+stim={stim.as_posix()}"],
            cwd=tmp, capture_output=True, text=True, timeout=config.SIM_TIMEOUT_S,
        )
        out = parse_board_output(p.stdout, cycles)
        if len(out["led"]) != cycles:
            raise BoardError(f"board simulation produced {len(out['led'])}/{cycles} cycles: {p.stderr[:500]}")
    except subprocess.TimeoutExpired as e:
        raise BoardError("board simulation timed out") from e
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    out["compiled"] = compiled
    out["sim_ms"] = round((time.perf_counter() - t0) * 1000, 1)
    return out
