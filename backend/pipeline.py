"""整條 pipeline：vision -> (人工確認 spec) -> rtl -> top.v -> sim -> repair loop。

拆成兩段，讓 API 可以在中間暫停等使用者確認 spec（暫停時不佔 GPU 鎖）：
- `vision_phase()`：圖片 -> DesignSpec
- `build_phase()`：DesignSpec -> Verilog + 模擬 + repair loop
`run_pipeline()` = 兩段直接接起來（auto-confirm），eval 與 baseline 都走這條，數字可重現。
事件透過 `emit(dict)` callback 往外送。
"""
from __future__ import annotations

import difflib
import json
import logging
import time
from pathlib import Path
from typing import Callable

from . import config
from .llm import LLMError
from .rtl_guard import rejected_rtl_reason
from .schema import DesignSpec
from .sim import SimResult, check_top_compiles, run_testbench, trim_sim_log
from .stages import VisionError, generate_rtl, repair_rtl, vision_to_spec
from .tbgen import build_steps, generate_testbench
from .wrapper import generate_top

Emit = Callable[[dict], None]
logger = logging.getLogger(__name__)
INTERNAL_ERROR = "Internal processing error. Please try again."


def new_summary(mode: str) -> dict:
    return {
        "mode": mode,
        "passed": False,
        "attempts": 0,
        "failure_stage": None,
        "failure_reason": "",
        "attempt_log": [],
        "vision_seconds": 0.0,
        "llm_seconds": 0.0,
        "build_seconds": 0.0,
    }


def write_summary(workdir: Path, summary: dict) -> dict:
    """total_seconds = 機器實際花的時間（vision + build），不含等使用者確認的時間。"""
    summary["total_seconds"] = round(summary.get("vision_seconds", 0.0) + summary.get("build_seconds", 0.0), 2)
    (workdir / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def spec_warnings(spec: DesignSpec) -> list[str]:
    """跟 testbench 產生器同一套檢查（unreachable state、被遮蔽的 transition），但不產生 tb.v。"""
    return build_steps(spec)[1]


def vision_phase(
    workdir: Path,
    image_bytes: bytes | None,
    summary: dict,
    emit: Emit = lambda e: None,
    spec_override: DesignSpec | None = None,
) -> DesignSpec | None:
    """回傳讀到的 spec；讀不出來時送出 error + done 事件、寫好 summary，回傳 None。"""
    workdir.mkdir(parents=True, exist_ok=True)
    emit({"type": "stage", "stage": "vision", "attempt": 0})
    t0 = time.perf_counter()
    try:
        if spec_override is not None:
            spec, info = spec_override, {"vision_seconds": 0.0, "retried": False}
        else:
            spec, info = vision_to_spec(image_bytes or b"")
    except Exception as e:
        summary["failure_stage"] = "vision"
        logger.exception("Vision processing failed")
        summary["failure_reason"] = INTERNAL_ERROR
        summary["vision_seconds"] = round(time.perf_counter() - t0, 2)
        if isinstance(e, VisionError):
            (workdir / "vision_raw.txt").write_text(e.raw, encoding="utf-8")
        emit({"type": "error", "stage": "vision", "message": INTERNAL_ERROR})
        emit({"type": "done", "passed": False, "attempts": 0})
        write_summary(workdir, summary)
        return None
    summary["vision_seconds"] = round(info.get("vision_seconds", 0.0), 2)
    summary["vision_retried"] = info.get("retried", False)
    summary["vision_spec"] = spec.to_public()
    (workdir / "vision_spec.json").write_text(json.dumps(spec.to_public(), indent=2), encoding="utf-8")
    return spec


def build_phase(
    workdir: Path,
    spec: DesignSpec,
    summary: dict,
    emit: Emit = lambda e: None,
    max_attempts: int | None = None,
    should_stop: Callable[[], bool] = lambda: False,
) -> dict:
    """spec -> tb.v / top.v -> RTL + sim + repair loop。回傳 summary（也寫到 workdir/summary.json）。"""
    t0 = time.perf_counter()
    mode = summary.get("mode", "repair")
    max_attempts = 1 if mode == "baseline" else max(1, min(4, max_attempts or config.MAX_ATTEMPTS))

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
        if should_stop():
            summary["failure_stage"] = "cancelled"
            summary["failure_reason"] = "run cancelled"
            emit({"type": "error", "stage": "repair" if attempt > 1 else "rtl", "message": "Run cancelled."})
            break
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
        except LLMError:
            logger.exception("RTL model call failed")
            summary["failure_stage"] = "llm"
            summary["failure_reason"] = INTERNAL_ERROR
            emit({"type": "error", "stage": "rtl", "message": INTERNAL_ERROR})
            break
        summary["llm_seconds"] += secs
        att_dir = workdir / f"attempt{attempt}"
        att_dir.mkdir(exist_ok=True)
        (att_dir / "raw_reply.txt").write_text(raw, encoding="utf-8")

        emit({"type": "stage", "stage": "sim", "attempt": attempt})
        (workdir / "wave.vcd").unlink(missing_ok=True)  # 避免 compile 失敗時留下上一輪的舊波形
        rejected = rejected_rtl_reason(code)
        if rejected:
            # NOTE: 禁止內容只留在原始回覆與事件，不寫入任何可編譯的 design.v。
            (workdir / "design.v").unlink(missing_ok=True)
            res = SimResult(False, False, rejected, "")
        else:
            (att_dir / "design.v").write_text(code, encoding="utf-8")
            (workdir / "design.v").write_text(code, encoding="utf-8")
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
    summary["build_seconds"] = round(time.perf_counter() - t0, 2)
    return write_summary(workdir, summary)


def run_pipeline(
    workdir: Path,
    image_bytes: bytes | None,
    mode: str = "repair",
    emit: Emit = lambda e: None,
    spec_override: DesignSpec | None = None,
    max_attempts: int | None = None,
) -> dict:
    """auto-confirm：vision 讀到的 spec 直接拿去寫 code（eval、baseline、腳本都用這個）。"""
    summary = new_summary(mode)
    spec = vision_phase(workdir, image_bytes, summary, emit, spec_override)
    if spec is None:
        return summary
    return build_phase(workdir, spec, summary, emit, max_attempts)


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
