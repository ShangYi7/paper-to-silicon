"""iverilog / vvp 執行器 (sim runner)：compile、跑 testbench、抓 log 與 VCD。"""
from __future__ import annotations

import logging
import subprocess
from dataclasses import dataclass
from pathlib import Path

from . import config


@dataclass
class SimResult:
    compiled: bool
    passed: bool
    compile_log: str
    sim_log: str
    timed_out: bool = False

    @property
    def failure_stage(self) -> str | None:
        if not self.compiled:
            return "compile"
        if self.timed_out:
            return "timeout"
        if not self.passed:
            return "sim"
        return None


def _run(cmd: list[str], cwd: Path, timeout: float) -> tuple[int, str, bool]:
    try:
        p = subprocess.run(
            cmd,
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=timeout,
            encoding="utf-8",
            errors="replace",
        )
        return p.returncode, (p.stdout or "") + (p.stderr or ""), False
    except subprocess.TimeoutExpired as e:
        out = e.stdout.decode("utf-8", "replace") if isinstance(e.stdout, bytes) else (e.stdout or "")
        return -1, out + "\n[timeout]", True
    except FileNotFoundError:
        logging.getLogger(__name__).exception("Simulation tool not found")
        return -2, "Simulator not found. Install iverilog and vvp on PATH or set IVERILOG_BIN.", False


def _clean(log: str, workdir: Path) -> str:
    """把絕對路徑拿掉，讓 log 短一點、也比較好給 LLM 看。"""
    return log.replace(str(workdir) + "\\", "").replace(str(workdir) + "/", "").strip()


def compile_and_run(
    workdir: Path,
    sources: list[str],
    top: str,
    out_name: str = "sim.vvp",
    timeout: float | None = None,
    run: bool = True,
) -> SimResult:
    timeout = timeout or config.SIM_TIMEOUT_S
    workdir.mkdir(parents=True, exist_ok=True)
    rc, clog, to = _run(
        [config.iverilog_exe(), "-g2012", "-Wall", "-Wno-timescale", "-s", top, "-o", out_name, *sources],
        workdir,
        timeout,
    )
    clog = _clean(clog, workdir)
    if rc != 0 or to:
        return SimResult(False, False, clog or "compile failed", "", timed_out=to)
    if not run:
        return SimResult(True, False, clog, "")
    rc, slog, to = _run([config.vvp_exe(), "-n", out_name], workdir, timeout)
    slog = _clean(slog, workdir)
    passed = (not to) and ("PASS" in slog) and ("FAIL" not in slog)
    return SimResult(True, passed, clog, slog, timed_out=to)


def run_testbench(workdir: Path) -> SimResult:
    """跑 design.v + tb.v（以 tb 為 top）。同時把 top.v 一起 compile 以確保 wrapper 也能接上。"""
    return compile_and_run(workdir, ["design.v", "tb.v"], "tb")


def check_top_compiles(workdir: Path) -> SimResult:
    return compile_and_run(workdir, ["design.v", "top.v"], "top", out_name="top.vvp")


def trim_sim_log(log: str, max_lines: int = 30) -> str:
    lines = [l for l in log.splitlines() if not l.startswith("VCD info")]
    if len(lines) > max_lines:
        lines = lines[:max_lines] + [f"... ({len(lines) - max_lines} more lines)"]
    return "\n".join(lines)
