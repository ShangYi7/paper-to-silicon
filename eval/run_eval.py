"""Eval：每張草圖跑 baseline（1 次）與 repair（最多 4 次），輸出 results.csv + summary.md。

用法（repo 根目錄，backend venv）：
  python eval/run_eval.py                     # 全部圖片、modes = baseline,repair,baseline_gtspec,repair_gtspec
  python eval/run_eval.py --only 01,03        # 只跑名稱含這些字串的圖
  python eval/run_eval.py --modes repair      # 只跑某些 mode
  python eval/run_eval.py --fresh-vision      # 不用快取的 vision 結果

Modes：
  baseline       vision spec -> 1 次 RTL 生成，不修
  repair         vision spec -> RTL + 最多 MAX_ATTEMPTS 次 repair
  repair_gtspec  直接用 ground-truth spec（跳過 vision）-> repair；用來把「看錯圖」與「寫錯 code」分開
  baseline_gtspec 同上但只生成 1 次（coder 單獨的 baseline）

指標：
  sim_pass   RTL 通過「由 vision spec 產生的」testbench（= UI 上看到的 PASS）
  e2e_pass   最終 RTL 也通過「由 ground-truth spec 產生的」testbench（= 真的做對了）
  spec_equiv vision spec 與 ground truth 行為等價（隨機模擬比對 output trace，不管 state 名稱）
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

from backend import config  # noqa: E402
from backend.expr import compile_expr, evaluate  # noqa: E402
from backend.gpulock import gpu_lock  # noqa: E402
from backend.llm import unload  # noqa: E402
from backend.pipeline import run_pipeline  # noqa: E402
from backend.schema import DesignSpec  # noqa: E402
from backend.sim import run_testbench  # noqa: E402
from backend.stages import VisionError, vision_to_spec  # noqa: E402
from backend.tbgen import all_vectors, generate_testbench  # noqa: E402

SKETCH_DIR = ROOT / "eval" / "sketches"
RESULTS = ROOT / "eval" / "results"
WORK = RESULTS / "work"
IMG_EXT = (".png", ".jpg", ".jpeg", ".webp")


# ---------------- spec comparison ----------------
def load_gt(img: Path) -> DesignSpec | None:
    f = img.with_suffix(".json")
    if not f.exists():
        return None
    d = json.loads(f.read_text(encoding="utf-8"))
    return DesignSpec.model_validate({k: v for k, v in d.items() if not k.startswith("_")})


def difficulty(img: Path) -> str:
    f = img.with_suffix(".json")
    if f.exists():
        return json.loads(f.read_text(encoding="utf-8")).get("_difficulty", "real" if "real" in img.parts else "?")
    return "real" if "real" in img.parts else "?"


def interfaces_match(a: DesignSpec, b: DesignSpec) -> bool:
    return a.input_widths() == b.input_widths() and {p.name: p.width for p in a.outputs} == {
        p.name: p.width for p in b.outputs}


def spec_equivalent(a: DesignSpec, gt: DesignSpec, seqs: int = 30, length: int = 40) -> bool:
    """行為等價：同樣的隨機輸入序列，兩個 golden model 的 output trace 必須一樣。"""
    if not interfaces_match(a, gt):
        return False
    vecs = all_vectors(gt)
    outs = [p.name for p in gt.outputs]
    rng = random.Random(7)
    for _ in range(seqs):
        sa, sg = a.reset_state, gt.reset_state
        for step in range(length + 1):
            if [a.output_value(sa, o) for o in outs] != [gt.output_value(sg, o) for o in outs]:
                return False
            v = rng.choice(vecs)
            sa, sg = a.next_state(sa, v), gt.next_state(sg, v)
    return True


def transition_f1(a: DesignSpec, gt: DesignSpec) -> float:
    """以 (from, to, 條件真值表) 比對 transitions（state 名稱需相同）。"""
    def keyset(s: DesignSpec) -> set:
        widths = gt.input_widths()
        vecs = all_vectors(gt)
        keys = set()
        for t in s.transitions:
            try:
                node = compile_expr(t.cond, widths)
                truth = tuple(evaluate(node, v) != 0 for v in vecs)
            except Exception:  # noqa: BLE001
                truth = ("?", t.cond)
            keys.add((t.from_, t.to, truth))
        return keys
    ka, kg = keyset(a), keyset(gt)
    if not ka or not kg:
        return 0.0
    tp = len(ka & kg)
    if tp == 0:
        return 0.0
    p, r = tp / len(ka), tp / len(kg)
    return round(2 * p * r / (p + r), 3)


def gt_check(design: Path, gt: DesignSpec, work: Path) -> bool:
    d = work / "gtcheck"
    if d.exists():
        shutil.rmtree(d)
    d.mkdir(parents=True)
    tb, _ = generate_testbench(gt, seed=99)
    (d / "tb.v").write_text(tb, encoding="utf-8")
    shutil.copy(design, d / "design.v")
    return run_testbench(d).passed


# ---------------- main ----------------
def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--modes", default="baseline,repair,baseline_gtspec,repair_gtspec")
    ap.add_argument("--only", default="")
    ap.add_argument("--fresh-vision", action="store_true")
    ap.add_argument("--gt-repeat", type=int, default=3, help="repeat *_gtspec modes N times (coder is sampled)")
    args = ap.parse_args()
    modes = [m.strip() for m in args.modes.split(",") if m.strip()]

    images = sorted(p for p in SKETCH_DIR.rglob("*") if p.suffix.lower() in IMG_EXT)
    if args.only:
        keys = args.only.split(",")
        images = [p for p in images if any(k in p.stem for k in keys)]
    WORK.mkdir(parents=True, exist_ok=True)
    print(f"{len(images)} images, modes={modes}, vision={config.VISION_MODEL}, coder={config.CODER_MODEL}")

    # ---- phase 1: vision（全部圖片一次做完，避免 vision/coder 模型來回載入 VRAM）----
    vision: dict[str, dict] = {}
    need_vision = any(not m.endswith("_gtspec") for m in modes)
    for img in images:
        key = f"{img.parent.name}_{img.stem}"
        cache = WORK / key / f"vision_{config.VISION_MODEL.replace(':', '_').replace('/', '_')}.json"
        cache.parent.mkdir(parents=True, exist_ok=True)
        if not need_vision:
            break
        if cache.exists() and not args.fresh_vision:
            vision[key] = json.loads(cache.read_text(encoding="utf-8"))
            print(f"[vision] {key}: cached ok={vision[key]['ok']}")
            continue
        t0 = time.perf_counter()
        try:
            with gpu_lock():
                spec, info = vision_to_spec(img.read_bytes())
            rec = {"ok": True, "spec": spec.to_public(), "retried": info.get("retried", False),
                   "autofixes": info.get("autofixes", []), "description": info.get("description", ""),
                   "seconds": round(time.perf_counter() - t0, 1), "error": ""}
        except VisionError as e:
            rec = {"ok": False, "spec": None, "retried": True, "seconds": round(time.perf_counter() - t0, 1),
                   "error": str(e)[:300], "raw": e.raw[:4000]}
        except Exception as e:  # noqa: BLE001
            rec = {"ok": False, "spec": None, "retried": False, "seconds": round(time.perf_counter() - t0, 1),
                   "error": f"{type(e).__name__}: {e}"[:300]}
        cache.write_text(json.dumps(rec, indent=2), encoding="utf-8")
        vision[key] = rec
        print(f"[vision] {key}: ok={rec['ok']} {rec['seconds']}s {rec['error'][:120]}")
    unload(config.VISION_MODEL)

    # ---- phase 2: RTL + sim (+ repair) ----
    rows: list[dict] = []
    for img in images:
        key = f"{img.parent.name}_{img.stem}"
        gt = load_gt(img)
        v = vision.get(key)
        vspec = DesignSpec.model_validate(v["spec"]) if v and v["ok"] else None
        plan = [(m, r) for m in modes for r in range(args.gt_repeat if m.endswith("_gtspec") else 1)]
        for mode, rep in plan:
            row = {
                "image": key, "difficulty": difficulty(img), "mode": mode, "rep": rep,
                "vision_ok": "", "vision_retried": "", "states_match": "", "transitions_f1": "", "spec_equiv": "",
                "sim_pass": False, "e2e_pass": "", "attempts": 0, "failure_stage": "", "failure_reason": "",
                "vision_s": "", "rtl_llm_s": 0.0, "total_s": 0.0,
            }
            if mode.endswith("_gtspec"):
                if gt is None:
                    continue
                spec = gt
                row["vision_ok"] = "n/a"
            else:
                row["vision_ok"] = bool(v and v["ok"])
                row["vision_retried"] = bool(v and v.get("retried"))
                row["vision_s"] = v["seconds"] if v else ""
                spec = vspec
                if gt is not None and vspec is not None:
                    row["states_match"] = sorted(vspec.states) == sorted(gt.states)
                    row["transitions_f1"] = transition_f1(vspec, gt)
                    row["spec_equiv"] = spec_equivalent(vspec, gt)
            work = WORK / key / (mode if rep == 0 else f"{mode}_{rep}")
            if work.exists():
                shutil.rmtree(work)
            if spec is None:
                row["failure_stage"] = "vision"
                row["failure_reason"] = (v or {}).get("error", "no vision result")[:200]
                row["e2e_pass"] = False if gt else ""
                row["total_s"] = row["vision_s"] or 0
                rows.append(row)
                print(f"[{mode}] {key}: vision failed")
                continue
            t0 = time.perf_counter()
            with gpu_lock():
                summary = run_pipeline(work, None, "baseline" if mode.startswith("baseline") else "repair",
                                       spec_override=DesignSpec.model_validate(spec.to_public()))
            row["sim_pass"] = summary["passed"]
            row["attempts"] = summary["attempts"]
            row["rtl_llm_s"] = summary["llm_seconds"]
            row["total_s"] = round(time.perf_counter() - t0 + (row["vision_s"] or 0), 1)
            row["failure_stage"] = summary["failure_stage"] or ""
            row["failure_reason"] = summary["failure_reason"][:200]
            if gt is not None:
                row["e2e_pass"] = bool(summary["passed"] and gt_check(work / "design.v", gt, work))
                if summary["passed"] and not row["e2e_pass"]:
                    row["failure_stage"] = "spec_mismatch"
                    row["failure_reason"] = "design matches the vision spec but not the ground truth"
            rows.append(row)
            print(f"[{mode}] {key}: sim_pass={row['sim_pass']} e2e={row['e2e_pass']} attempts={row['attempts']} "
                  f"{row['failure_stage']} {row['failure_reason'][:100]}")

    write_outputs(rows, modes)
    return 0


def _rate(rows: list[dict], key: str) -> str:
    vals = [r[key] for r in rows if r[key] != ""]
    if not vals:
        return "n/a"
    k = sum(1 for x in vals if x is True)
    return f"{k}/{len(vals)} ({100 * k / len(vals):.0f}%)"


def write_outputs(rows: list[dict], modes: list[str]) -> None:
    RESULTS.mkdir(parents=True, exist_ok=True)
    if rows:
        with (RESULTS / "results.csv").open("w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)
    L = ["# Eval summary", "",
         f"- Run at: {time.strftime('%Y-%m-%d %H:%M')}",
         f"- Vision model: `{config.VISION_MODEL}` · Coder model: `{config.CODER_MODEL}` · max attempts: {config.MAX_ATTEMPTS}",
         f"- Images: {len({r['image'] for r in rows})}", "",
         "`sim_pass` = Verilog passes the testbench generated from the *vision* spec (what the UI shows as PASS).  ",
         "`e2e_pass` = final Verilog also passes the testbench generated from the *ground-truth* spec (actually correct).  ",
         "`*_gtspec` modes skip vision and feed the ground-truth spec, to separate *reading* errors from *coding* errors (coder-only baseline vs repair).", "",
         "| mode | sim_pass | e2e_pass | avg attempts (passed) | avg total time (s) |",
         "|---|---|---|---|---|"]
    for m in modes:
        rs = [r for r in rows if r["mode"] == m]
        if not rs:
            continue
        passed = [r for r in rs if r["sim_pass"]]
        avg_att = f"{sum(r['attempts'] for r in passed) / len(passed):.2f}" if passed else "n/a"
        avg_t = sum(float(r["total_s"] or 0) for r in rs) / len(rs)
        L.append(f"| {m} | {_rate(rs, 'sim_pass')} | {_rate(rs, 'e2e_pass')} | {avg_att} | {avg_t:.1f} |")
    vis = [r for r in rows if r["mode"] == "repair"] or [r for r in rows if r["mode"] == "baseline"]
    if vis:
        L += ["", "## Vision quality (per image)", "",
              f"- valid spec JSON: {_rate(vis, 'vision_ok')}  (retried once on invalid JSON: "
              f"{sum(1 for r in vis if r['vision_retried'] is True)})",
              f"- state set matches ground truth: {_rate(vis, 'states_match')}",
              f"- behaviourally equivalent to ground truth: {_rate(vis, 'spec_equiv')}"]
        f1 = [float(r["transitions_f1"]) for r in vis if r["transitions_f1"] != ""]
        if f1:
            L.append(f"- mean transition F1: {sum(f1) / len(f1):.2f}")
        by_diff: dict[str, list[dict]] = {}
        for r in vis:
            by_diff.setdefault(r["difficulty"], []).append(r)
        L += ["", "| difficulty | n | spec equivalent | e2e pass (repair) |", "|---|---|---|---|"]
        for dname, rs in sorted(by_diff.items()):
            L.append(f"| {dname} | {len(rs)} | {_rate(rs, 'spec_equiv')} | {_rate(rs, 'e2e_pass')} |")
    L += ["", "## Failure stages (final outcome per run)", "", "| mode | stage | count |", "|---|---|---|"]
    for m in modes:
        counts: dict[str, int] = {}
        for r in rows:
            if r["mode"] == m and not (r["e2e_pass"] is True or (r["e2e_pass"] == "" and r["sim_pass"])):
                counts[r["failure_stage"] or "unknown"] = counts.get(r["failure_stage"] or "unknown", 0) + 1
        for st, c in sorted(counts.items()):
            L.append(f"| {m} | {st} | {c} |")
    L += ["", "## Per image", "", "| image | diff | mode | vision ok | spec equiv | sim pass | e2e | attempts | failure |",
          "|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        L.append(f"| {r['image']} | {r['difficulty']} | {r['mode']} | {r['vision_ok']} | {r['spec_equiv']} | "
                 f"{r['sim_pass']} | {r['e2e_pass']} | {r['attempts']} | {r['failure_stage']}: "
                 f"{str(r['failure_reason'])[:80].replace('|', '/')} |")
    (RESULTS / "summary.md").write_text("\n".join(L) + "\n", encoding="utf-8")
    print("\n".join(L[:20]))


if __name__ == "__main__":
    sys.exit(main())
