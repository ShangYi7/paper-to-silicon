"""「人工修正」欄位：vision spec 要改幾次才會等於 ground truth，改完之後 end-to-end 會不會過。

做法（不需要真人）：
1. 讀 run_eval.py 快取的 vision spec（eval/results/work/<image>/vision_<model>.json；沒有就現場跑 vision）。
2. eval/spec_diff.py 算最少編輯次數，並照那份編輯清單做出修正後的 spec。
3. 檢查修正後的 spec 與 ground truth 行為等價（防止編輯清單算錯）。
4. 用修正後的 spec 跑跟 UI 一樣的 build（coder + repair，最多 MAX_ATTEMPTS 次），再用 ground-truth testbench 驗證。

用法（repo 根目錄，backend venv）：
  python eval/human_corrected.py              # 全部
  python eval/human_corrected.py --no-build   # 只算編輯次數，不用 GPU
輸出：eval/results/human_corrected.{md,csv,json}
"""
from __future__ import annotations

import argparse
import csv
import json
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "eval"))

from backend import config  # noqa: E402
from backend.gpulock import gpu_lock  # noqa: E402
from backend.pipeline import run_pipeline  # noqa: E402
from backend.schema import DesignSpec  # noqa: E402
from backend.stages import vision_to_spec  # noqa: E402
from run_eval import IMG_EXT, RESULTS, SKETCH_DIR, WORK, difficulty, gt_check, load_gt, spec_equivalent  # noqa: E402
from spec_diff import apply_script, min_edits  # noqa: E402


def cached_vision(img: Path, key: str) -> dict:
    cache = WORK / key / f"vision_{config.VISION_MODEL.replace(':', '_').replace('/', '_')}.json"
    if cache.exists():
        return json.loads(cache.read_text(encoding="utf-8"))
    cache.parent.mkdir(parents=True, exist_ok=True)
    t0 = time.perf_counter()
    try:
        with gpu_lock():
            spec, info = vision_to_spec(img.read_bytes())
        rec = {"ok": True, "spec": spec.to_public(), "seconds": round(time.perf_counter() - t0, 1), "error": ""}
    except Exception as e:  # noqa: BLE001
        rec = {"ok": False, "spec": None, "seconds": round(time.perf_counter() - t0, 1), "error": str(e)[:300]}
    cache.write_text(json.dumps(rec, indent=2), encoding="utf-8")
    return rec


def previous_repair_e2e() -> dict[str, str]:
    """run_eval.py 上次的 repair-mode e2e 結果（沒有人工確認），放在旁邊對照。"""
    f = RESULTS / "results.csv"
    if not f.exists():
        return {}
    with f.open(encoding="utf-8") as fh:
        return {r["image"]: r["e2e_pass"] for r in csv.DictReader(fh) if r["mode"] == "repair"}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    ap.add_argument("--no-build", action="store_true")
    args = ap.parse_args()
    images = sorted(p for p in SKETCH_DIR.rglob("*") if p.suffix.lower() in IMG_EXT and p.with_suffix(".json").exists())
    if args.only:
        images = [p for p in images if any(k in p.stem for k in args.only.split(","))]
    before = previous_repair_e2e()
    rows, details = [], []
    for img in images:
        key = f"{img.parent.name}_{img.stem}"
        gt = load_gt(img)
        v = cached_vision(img, key)
        row = {"image": key, "difficulty": difficulty(img), "vision_ok": v["ok"], "min_edits": "",
               "edit_kinds": "", "corrected_equiv": "", "e2e_before": before.get(key, ""),
               "sim_pass_after": "", "e2e_after": "", "attempts_after": "", "failure_after": ""}
        if not v["ok"]:
            row["failure_after"] = "vision returned no spec (nothing to correct; user would redraw)"
            rows.append(row)
            continue
        vspec = DesignSpec.model_validate(v["spec"])
        script = min_edits(vspec, gt)
        corrected = apply_script(vspec, gt, script)
        row["min_edits"] = script.count
        row["edit_kinds"] = " ".join(f"{k}:{n}" for k, n in sorted(script.by_kind().items()))
        row["corrected_equiv"] = spec_equivalent(corrected, gt)
        details.append({"image": key, "edits": [d for _, d in script.edits], "vision_spec": vspec.to_public(),
                        "corrected_spec": corrected.to_public()})
        print(f"[edits] {key}: {script.count} {row['edit_kinds']} equiv={row['corrected_equiv']}")
        if not args.no_build:
            work = WORK / key / "human_corrected"
            if work.exists():
                shutil.rmtree(work)
            with gpu_lock():
                summary = run_pipeline(work, None, "repair", spec_override=DesignSpec.model_validate(corrected.to_public()))
            row["sim_pass_after"] = summary["passed"]
            row["attempts_after"] = summary["attempts"]
            row["e2e_after"] = bool(summary["passed"] and gt_check(work / "design.v", gt, work))
            row["failure_after"] = "" if row["e2e_after"] else (summary["failure_stage"] or "spec_mismatch")
            print(f"[build] {key}: sim={row['sim_pass_after']} e2e={row['e2e_after']} attempts={row['attempts_after']}")
        rows.append(row)
    write(rows, details, args.no_build)
    return 0


def _rate(vals: list) -> str:
    vals = [x for x in vals if x != ""]
    if not vals:
        return "n/a"
    k = sum(1 for x in vals if x is True or x == "True")
    return f"{k}/{len(vals)} ({100 * k / len(vals):.0f}%)"


def write(rows: list[dict], details: list[dict], no_build: bool) -> None:
    RESULTS.mkdir(parents=True, exist_ok=True)
    with (RESULTS / "human_corrected.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    (RESULTS / "human_corrected.json").write_text(json.dumps(details, indent=2), encoding="utf-8")
    edits = [r["min_edits"] for r in rows if r["min_edits"] != ""]
    L = ["# Human-corrected eval", "",
         f"- Run at: {time.strftime('%Y-%m-%d %H:%M')}",
         f"- Vision model: `{config.VISION_MODEL}` · Coder model: `{config.CODER_MODEL}` · max attempts: {config.MAX_ATTEMPTS}",
         "- `min edits` = fewest clicks on the confirm screen that turn the vision spec into the ground truth "
         "(flip an arrow, edit a condition, add/delete an arrow, rename/add/delete a state, set reset, change a port "
         "or an output value). Compared by behaviour, not by text (`x == 1'b0` and `!x` are the same condition).",
         "- `after` = the corrected spec goes through the same build as the UI (coder + repair loop), then the final "
         "Verilog is checked against the ground-truth testbench.", "",
         "| | no confirm step (repair) | after human correction |", "|---|---|---|",
         f"| end-to-end correct | {_rate([r['e2e_before'] for r in rows])} | "
         f"{'not run (--no-build)' if no_build else _rate([r['e2e_after'] for r in rows])} |",
         f"| specs needing no edit | | {sum(1 for e in edits if e == 0)}/{len(edits)} |",
         f"| total edits / mean per sketch | | {sum(edits)} / {sum(edits) / max(1, len(edits)):.1f} |",
         f"| corrected spec equivalent to ground truth | | {_rate([r['corrected_equiv'] for r in rows])} |", "",
         "| image | difficulty | min edits | kinds | e2e before | e2e after | attempts after |",
         "|---|---|---|---|---|---|---|"]
    for r in rows:
        L.append(f"| {r['image']} | {r['difficulty']} | {r['min_edits']} | {r['edit_kinds']} | {r['e2e_before']} | "
                 f"{r['e2e_after']} | {r['attempts_after']} |")
    L += ["", "## Edit lists", ""]
    for d in details:
        L.append(f"- **{d['image']}**: " + ("; ".join(d["edits"]) if d["edits"] else "no edits"))
    (RESULTS / "human_corrected.md").write_text("\n".join(L) + "\n", encoding="utf-8")
    print("\n".join(L[:14]))


if __name__ == "__main__":
    sys.exit(main())
