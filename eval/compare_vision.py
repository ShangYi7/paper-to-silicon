"""只比較 vision 模型（速度 vs 正確率），不跑 coder。

python eval/compare_vision.py qwen2.5vl:3b qwen2.5vl:7b
-> eval/results/vision_compare.md（並把每個模型的結果存成 vision_<model>.json 快取，run_eval 可直接重用）
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


def main() -> None:
    models = sys.argv[1:] or ["qwen2.5vl:3b", "qwen2.5vl:7b"]
    lines = ["# Vision model comparison", "", f"Run at {time.strftime('%Y-%m-%d %H:%M')} on the synthetic sketches. "
             "Time = wall time of the whole vision step (describe + JSON, incl. model load, since the model is "
             "unloaded after each image to leave VRAM for the coder).", "",
             "| model | valid spec | states match | behaviour equivalent | mean transition F1 | avg s/image |",
             "|---|---|---|---|---|---|"]
    per_image: dict[str, dict[str, str]] = {}
    for model in models:
        os.environ["VISION_MODEL"] = model
        import importlib

        from backend import config
        importlib.reload(config)
        from backend import llm, stages
        importlib.reload(llm)
        importlib.reload(stages)
        from backend.gpulock import gpu_lock
        from backend.schema import DesignSpec
        from eval.run_eval import SKETCH_DIR, WORK, load_gt, spec_equivalent, transition_f1

        images = sorted(p for p in SKETCH_DIR.rglob("*.png"))
        ok = sm = eq = 0
        f1s, secs, vram = [], [], 0.0
        for img in images:
            key = f"{img.parent.name}_{img.stem}"
            gt = load_gt(img)
            t0 = time.perf_counter()
            try:
                with gpu_lock():
                    spec, info = stages.vision_to_spec(img.read_bytes())
                    vram = max(vram, max((m["vram_gb"] for m in llm.loaded_models()), default=0.0))
                dt = time.perf_counter() - t0
                rec = {"ok": True, "spec": spec.to_public(), "retried": info.get("retried", False),
                       "autofixes": info.get("autofixes", []), "description": info.get("description", ""),
                       "seconds": round(dt, 1), "error": ""}
                ok += 1
                s_ok = sorted(spec.states) == sorted(gt.states)
                e_ok = spec_equivalent(spec, gt)
                f1 = transition_f1(spec, gt)
                sm += s_ok
                eq += e_ok
                f1s.append(f1)
                cell = f"{'EQ' if e_ok else 'f1=' + str(f1)} {dt:.0f}s"
            except Exception as e:  # noqa: BLE001
                dt = time.perf_counter() - t0
                rec = {"ok": False, "spec": None, "retried": True, "seconds": round(dt, 1), "error": str(e)[:300]}
                f1s.append(0.0)
                cell = f"invalid {dt:.0f}s"
            secs.append(dt)
            (WORK / key).mkdir(parents=True, exist_ok=True)
            (WORK / key / f"vision_{model.replace(':', '_')}.json").write_text(json.dumps(rec, indent=2), encoding="utf-8")
            per_image.setdefault(key, {})[model] = cell
            print(model, key, cell, flush=True)
        n = len(images)
        lines.append(f"| `{model}` | {ok}/{n} | {sm}/{n} | {eq}/{n} | {sum(f1s) / n:.2f} | {sum(secs) / n:.1f} |")
        _ = DesignSpec
    lines += ["", "| image | " + " | ".join(models) + " |", "|---|" + "---|" * len(models)]
    for key, cells in per_image.items():
        lines.append(f"| {key} | " + " | ".join(cells.get(m, "") for m in models) + " |")
    out = ROOT / "eval" / "results" / "vision_compare.md"
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
