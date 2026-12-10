"""針對 Gemini Nano Banana 3 生成的 6 張手繪風格狀態機測試圖執行獨立本機評測。

不覆寫既有的 12 張基準 eval 檔案（eval/sketches/ 與 eval/results/results.csv, summary.md）。
用法（於 repo 根目錄執行）：
  backend\\.venv\\Scripts\\python.exe eval\\run_handdrawn_style_eval.py
  backend\\.venv\\Scripts\\python.exe eval\\run_handdrawn_style_eval.py --fresh-vision
"""
from __future__ import annotations

import argparse
import csv
import json
import random
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "eval"))

from backend import config  # noqa: E402
from backend.gpulock import gpu_lock  # noqa: E402
from backend.llm import unload  # noqa: E402
from backend.pipeline import run_pipeline  # noqa: E402
from backend.schema import DesignSpec  # noqa: E402
from backend.sim import run_testbench, trim_sim_log  # noqa: E402
from backend.stages import VisionError, vision_to_spec  # noqa: E402
from backend.tbgen import all_vectors, generate_testbench  # noqa: E402
from run_eval import IMG_EXT, difficulty, interfaces_match, load_gt, spec_equivalent, transition_f1  # noqa: E402
from spec_diff import min_edits  # noqa: E402

CASES_DIR = ROOT / "eval" / "cases_handdrawn_style"
RESULTS_DIR = ROOT / "eval" / "results"
WORK_DIR = RESULTS_DIR / "work" / "handdrawn_style"


def spec_equivalent_single_active(a: DesignSpec, gt: DesignSpec, seqs: int = 30, length: int = 40) -> bool:
    """只測試最多單一輸入同時為 1 的向量（用於檢視未定義多鍵同時按下時的語意差異）。"""
    if not interfaces_match(a, gt):
        return False
    vecs = [v for v in all_vectors(gt) if sum(1 for val in v.values() if val != 0) <= 1]
    if not vecs:
        return False
    outs = [p.name for p in gt.outputs]
    rng = random.Random(7)
    for _ in range(seqs):
        sa, sg = a.reset_state, gt.reset_state
        for _ in range(length + 1):
            if [a.output_value(sa, o) for o in outs] != [gt.output_value(sg, o) for o in outs]:
                return False
            v = rng.choice(vecs)
            sa, sg = a.next_state(sa, v), gt.next_state(sg, v)
    return True


def gt_check_detail(design: Path, gt: DesignSpec, work: Path) -> tuple[bool, str]:
    """用 ground-truth testbench 驗證 design.v，回傳 (是否通過, 精簡日誌)。"""
    d = work / "gtcheck"
    if d.exists():
        shutil.rmtree(d)
    d.mkdir(parents=True)
    tb, _ = generate_testbench(gt, seed=99)
    (d / "tb.v").write_text(tb, encoding="utf-8")
    shutil.copy(design, d / "design.v")
    res = run_testbench(d)
    log = res.compile_log if not res.compiled else trim_sim_log(res.sim_log)
    return res.passed, log[:800]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="", help="僅執行檔名包含指定字串的案例（以逗號分隔）")
    ap.add_argument("--fresh-vision", action="store_true", help="忽略快取重新執行 vision 階段")
    args = ap.parse_args()

    images = sorted(p for p in CASES_DIR.iterdir() if p.is_file() and p.suffix.lower() in IMG_EXT)
    if args.only:
        keys = [k.strip() for k in args.only.split(",") if k.strip()]
        images = [p for p in images if any(k in p.stem for k in keys)]
    if not images:
        print(f"No images found in {CASES_DIR.relative_to(ROOT).as_posix()}", file=sys.stderr)
        return 1

    WORK_DIR.mkdir(parents=True, exist_ok=True)
    print(
        f"[handdrawn-style eval] {len(images)} images | "
        f"vision={config.VISION_MODEL} | coder={config.CODER_MODEL} | max_attempts={config.MAX_ATTEMPTS}",
        flush=True,
    )

    # Phase 1：先集中跑完所有 vision 階段，避免 8 GB VRAM 來回切換模型
    vision_records: dict[str, dict] = {}
    model_tag = config.VISION_MODEL.replace(":", "_").replace("/", "_")
    for img in images:
        key = img.stem
        cache = WORK_DIR / key / f"vision_{model_tag}.json"
        cache.parent.mkdir(parents=True, exist_ok=True)
        if cache.exists() and not args.fresh_vision:
            rec = json.loads(cache.read_text(encoding="utf-8"))
            vision_records[key] = rec
            print(f"[vision] {key}: cached ok={rec['ok']} {rec['seconds']}s", flush=True)
            continue

        t0 = time.perf_counter()
        try:
            with gpu_lock():
                spec, info = vision_to_spec(img.read_bytes())
            rec = {
                "ok": True,
                "spec": spec.to_public(),
                "retried": bool(info.get("retried", False)),
                "autofixes": info.get("autofixes", []),
                "description": info.get("description", ""),
                "seconds": round(time.perf_counter() - t0, 2),
                "error": "",
            }
        except VisionError as e:
            rec = {
                "ok": False,
                "spec": None,
                "retried": True,
                "autofixes": [],
                "description": "",
                "seconds": round(time.perf_counter() - t0, 2),
                "error": str(e)[:400],
                "raw": e.raw[:4000],
            }
        except Exception as e:  # noqa: BLE001
            rec = {
                "ok": False,
                "spec": None,
                "retried": False,
                "autofixes": [],
                "description": "",
                "seconds": round(time.perf_counter() - t0, 2),
                "error": f"{type(e).__name__}: {e}"[:400],
            }
        cache.write_text(json.dumps(rec, indent=2, ensure_ascii=False), encoding="utf-8")
        vision_records[key] = rec
        print(f"[vision] {key}: ok={rec['ok']} {rec['seconds']}s {rec['error'][:120]}", flush=True)

    unload(config.VISION_MODEL)

    # Phase 2：逐張跑 RTL 生成 + 模擬 + 自我修正，再以 ground-truth testbench 驗證
    rows: list[dict] = []
    details: list[dict] = []
    for img in images:
        key = img.stem
        rel_img = img.relative_to(ROOT).as_posix()
        rel_gt = img.with_suffix(".json").relative_to(ROOT).as_posix()
        gt = load_gt(img)
        if gt is None:
            raise RuntimeError(f"Missing ground truth JSON for {rel_img}")
        v = vision_records[key]
        vspec = DesignSpec.model_validate(v["spec"]) if v["ok"] and v["spec"] else None

        row: dict = {
            "case": key,
            "image": rel_img,
            "difficulty": difficulty(img),
            "vision_ok": bool(v["ok"]),
            "vision_retried": bool(v.get("retried", False)),
            "states_match": False,
            "transitions_f1": 0.0,
            "spec_equiv": False,
            "spec_equiv_single_active": False,
            "min_edits": "",
            "sim_pass": False,
            "e2e_pass": False,
            "attempts": 0,
            "failure_stage": "",
            "failure_reason": "",
            "vision_s": v["seconds"],
            "rtl_llm_s": 0.0,
            "build_s": 0.0,
            "total_s": v["seconds"],
        }
        detail: dict = {
            "case": key,
            "image": rel_img,
            "ground_truth": rel_gt,
            "difficulty": row["difficulty"],
            "vision_ok": row["vision_ok"],
            "vision_retried": row["vision_retried"],
            "vision_autofixes": v.get("autofixes", []),
            "vision_error": v.get("error", ""),
            "vision_description": v.get("description", ""),
            "vision_spec": v.get("spec"),
            "gt_spec": gt.to_public(),
            "edits": [],
            "edit_kinds": {},
            "attempt_log": [],
            "gt_sim_log": "",
        }

        if vspec is not None:
            row["states_match"] = sorted(vspec.states) == sorted(gt.states)
            row["transitions_f1"] = transition_f1(vspec, gt)
            row["spec_equiv"] = spec_equivalent(vspec, gt)
            row["spec_equiv_single_active"] = spec_equivalent_single_active(vspec, gt)
            script = min_edits(vspec, gt)
            row["min_edits"] = script.count
            detail["edits"] = [{"kind": k, "desc": d} for k, d in script.edits]
            detail["edit_kinds"] = script.by_kind()
            detail["state_map"] = script.state_map

        work = WORK_DIR / key / "repair"
        if work.exists():
            shutil.rmtree(work)

        if vspec is None:
            row["failure_stage"] = "vision"
            row["failure_reason"] = v.get("error", "vision failed")[:200]
            rows.append(row)
            detail["metrics"] = dict(row)
            details.append(detail)
            print(f"[repair] {key}: vision failed ({row['failure_reason'][:100]})", flush=True)
            continue

        t0 = time.perf_counter()
        with gpu_lock():
            summary = run_pipeline(
                work,
                None,
                "repair",
                spec_override=DesignSpec.model_validate(vspec.to_public()),
            )
        build_s = round(time.perf_counter() - t0, 2)
        row["sim_pass"] = bool(summary["passed"])
        row["attempts"] = int(summary["attempts"])
        row["rtl_llm_s"] = round(float(summary["llm_seconds"]), 2)
        row["build_s"] = build_s
        row["total_s"] = round(float(v["seconds"]) + build_s, 2)
        row["failure_stage"] = summary["failure_stage"] or ""
        row["failure_reason"] = str(summary["failure_reason"] or "")[:200]
        detail["attempt_log"] = summary.get("attempt_log", [])
        detail["spec_warnings"] = summary.get("spec_warnings", [])

        if summary["passed"] and (work / "design.v").exists():
            gt_ok, gt_log = gt_check_detail(work / "design.v", gt, work)
            row["e2e_pass"] = gt_ok
            detail["gt_sim_log"] = gt_log
            if not gt_ok:
                row["failure_stage"] = "spec_mismatch"
                row["failure_reason"] = "design matches vision spec but fails ground-truth testbench"
        else:
            row["e2e_pass"] = False

        detail["metrics"] = dict(row)
        rows.append(row)
        details.append(detail)
        print(
            f"[repair] {key}: vision_equiv={row['spec_equiv']} (edits={row['min_edits']}) "
            f"sim_pass={row['sim_pass']} e2e_pass={row['e2e_pass']} "
            f"attempts={row['attempts']} total={row['total_s']}s {row['failure_stage']}",
            flush=True,
        )

    unload(config.CODER_MODEL)

    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    csv_path = RESULTS_DIR / "handdrawn_style_results.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    payload = {
        "run_at": time.strftime("%Y-%m-%d %H:%M"),
        "dataset": "eval/cases_handdrawn_style",
        "source_note": "Gemini Nano Banana 3 synthetic hand-drawn-style photos (not real phone captures)",
        "vision_model": config.VISION_MODEL,
        "coder_model": config.CODER_MODEL,
        "max_attempts": config.MAX_ATTEMPTS,
        "cases": details,
    }
    json_path = RESULTS_DIR / "handdrawn_style_results.json"
    json_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[done] wrote {csv_path.relative_to(ROOT).as_posix()} and {json_path.relative_to(ROOT).as_posix()}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
