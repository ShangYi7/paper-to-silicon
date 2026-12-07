"""整條 pipeline：vision -> spec -> rtl -> top.v -> sim -> repair loop。

API 與 eval 共用同一個 `run_pipeline()`；事件透過 `emit(dict)` callback 往外送。
"""
from __future__ import annotations

import difflib
import json
import time
import traceback
from pathlib import Path
from typing import Callable

from . import config
from .llm import LLMError
from .schema import DesignSpec
from .sim import check_top_compiles, run_testbench, trim_sim_log
from .stages import VisionError, generate_rtl, repair_rtl, vision_to_spec
from .tbgen import generate_testbench
from .wrapper import generate_top

Emit = Callable[[dict], None]


def run_pipeline(
    workdir: Path,
    image_bytes: bytes | None,
    mode: str = "repair",
    emit: Emit = lambda e: None,
    spec_override: DesignSpec | None = None,
    max_attempts: int | None = None,
) -> dict:
    """回傳 summary dict（也會寫到 workdir/summary.json）。"""
    workdir.mkdir(parents=True, exist_ok=True)
    max_attempts = 1 if mode == "baseline" else (max_attempts or config.MAX_ATTEMPTS)
    t0 = time.perf_counter()
    summary: dict = {
        "mode": mode,
        "passed": False,
        "attempts": 0,
        "failure_stage": None,
        "failure_reason": "",
        "attempt_log": [],
        "vision_seconds": 0.0,
        "llm_seconds": 0.0,
    }

    def finish() -> dict:
        summary["total_seconds"] = round(time.perf_counter() - t0, 2)
        (workdir / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
        return summary

    # ---------- 1. vision ----------
    emit({"type": "stage", "stage": "vision", "attempt": 0})
    try:
        if spec_override is not None:
            spec, info = spec_override, {"vision_seconds": 0.0, "retried": False}
        else:
            spec, info = vision_to_spec(image_bytes or b"")
    except (VisionError, LLMError, Exception) as e:  # noqa: BLE001
        summary["failure_stage"] = "vision"
        summary["failure_reason"] = str(e)[:500]
        if isinstance(e, VisionError):
            (workdir / "vision_raw.txt").write_text(e.raw, encoding="utf-8")
        elif not isinstance(e, LLMError):
            summary["traceback"] = traceback.format_exc()
        emit({"type": "error", "stage": "vision", "message": str(e)[:1000]})
        emit({"type": "done", "passed": False, "attempts": 0})
        return finish()
    summary["vision_seconds"] = round(info.get("vision_seconds", 0.0), 2)
    summary["vision_retried"] = info.get("retried", False)

    tb, warnings = generate_testbench(spec)
    top, mapping = generate_top(spec)
    spec.board_map = mapping
    (workdir / "spec.json").write_text(json.dumps(spec.to_public(), indent=2), encoding="utf-8")
    (workdir / "tb.v").write_text(tb, encoding="utf-8")
    (workdir / "top.v").write_text(top, encoding="utf-8")
    summary["spec"] = spec.to_public()
    summary["spec_warnings"] = warnings
    emit({"type": "spec", "spec": spec.to_public(), "warnings": warnings})

    # ---------- 2-5. rtl + sim + repair loop ----------
    prev_code = ""
    seen_codes: set[str] = set()
    failure_kind, error_log = "", ""
    for attempt in range(1, max_attempts + 1):
        emit({"type": "stage", "stage": "rtl" if attempt == 1 else "repair", "attempt": attempt})
        t_att = time.perf_counter()
        try:
            if attempt == 1:
                code, raw, secs = generate_rtl(spec)
            else:
                code, raw, secs = repair_rtl(spec, prev_code, failure_kind, error_log)
                if _norm(code) in seen_codes:
                    # 模型回傳了跟之前一模一樣的 code：同一個 attempt 內再問一次（明講 + 提高 temperature）
                    code, raw, secs2 = repair_rtl(spec, prev_code, failure_kind, error_log, repeated=True)
                    secs += secs2
                    summary["repeat_retries"] = summary.get("repeat_retries", 0) + 1
        except LLMError as e:
            summary["failure_stage"] = "llm"
            summary["failure_reason"] = str(e)[:500]
            emit({"type": "error", "stage": "rtl", "message": str(e)})
            break
        summary["llm_seconds"] += secs
        att_dir = workdir / f"attempt{attempt}"
        att_dir.mkdir(exist_ok=True)
        (att_dir / "design.v").write_text(code, encoding="utf-8")
        (att_dir / "raw_reply.txt").write_text(raw, encoding="utf-8")
        (workdir / "design.v").write_text(code, encoding="utf-8")

        emit({"type": "stage", "stage": "sim", "attempt": attempt})
        (workdir / "wave.vcd").unlink(missing_ok=True)  # 避免 compile 失敗時留下上一輪的舊波形
        res = run_testbench(workdir)
        compile_log = res.compile_log
        # testbench 過了之後，再確認 board wrapper 也接得起來（port 名稱對不上會在這裡抓到）
        if res.passed:
            top_res = check_top_compiles(workdir)
            if not top_res.compiled:
                res.passed = False
                res.compiled = False
                compile_log = "board wrapper top.v failed to compile:\n" + top_res.compile_log
        stage = res.failure_stage if res.compiled else "compile"
        sim_log = trim_sim_log(res.sim_log)
        diff = "".join(difflib.unified_diff(
            prev_code.splitlines(True), code.splitlines(True), "previous/design.v", "design.v")) if prev_code else ""
        for name in ("wave.vcd",):
            src = workdir / name
            if src.exists():
                (att_dir / name).write_bytes(src.read_bytes())
        record = {
            "type": "attempt",
            "attempt": attempt,
            "verilog": code,
            "testbench": tb,
            "compile_log": compile_log,
            "sim_log": sim_log,
            "passed": res.passed,
            "failure_stage": None if res.passed else stage,
            "diff": diff,
            "duration_s": round(time.perf_counter() - t_att, 2),
        }
        emit(record)
        summary["attempt_log"].append({
            "attempt": attempt,
            "passed": res.passed,
            "failure_stage": record["failure_stage"],
            "first_error": "" if res.passed else _first_error(compile_log if stage == "compile" else sim_log),
            "llm_seconds": round(secs, 2),
        })
        summary["attempts"] = attempt
        if res.passed:
            summary["passed"] = True
            summary["failure_stage"] = None
            summary["failure_reason"] = ""
            break
        failure_kind = stage or "sim"
        error_log = compile_log if failure_kind == "compile" else sim_log
        summary["failure_stage"] = failure_kind
        summary["failure_reason"] = _first_error(error_log)
        prev_code = code
        seen_codes.add(_norm(code))

    summary["llm_seconds"] = round(summary["llm_seconds"], 2)
    emit({"type": "stage", "stage": "done", "attempt": summary["attempts"]})
    emit({"type": "done", "passed": summary["passed"], "attempts": summary["attempts"]})
    return finish()


def _norm(code: str) -> str:
    """比較 code 是否「一樣」時忽略空白差異。"""
    return " ".join(code.split())


def _first_error(log: str) -> str:
    for line in log.splitlines():
        l = line.strip()
        if not l or l.startswith("VCD info") or "$finish" in l:
            continue
        if "error" in l.lower() or l.startswith("FAIL") or "timeout" in l.lower():
            return l[:300]
    for line in log.splitlines():
        if line.strip():
            return line.strip()[:300]
    return ""
