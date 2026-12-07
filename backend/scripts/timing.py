"""量測一次完整 run 的時間花在哪（vision / coder、model load、token 數、CPU offload）。

python -m backend.scripts.timing eval/sketches/synthetic/01_traffic_light.png [--max-side 768]
"""
from __future__ import annotations

import argparse
import json
import tempfile
import time
from pathlib import Path

from backend import config, llm
from backend.pipeline import run_pipeline


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("--mode", default="repair")
    args = ap.parse_args()
    llm.CALL_LOG.clear()
    t0 = time.perf_counter()
    events = []

    def emit(e):
        e = dict(e)
        e["t"] = round(time.perf_counter() - t0, 1)
        if e["type"] in ("stage", "done", "error"):
            print(json.dumps(e)[:200], "| loaded:", llm.loaded_models())
        events.append(e)

    s = run_pipeline(Path(tempfile.mkdtemp(prefix="timing_")), Path(args.image).read_bytes(), args.mode, emit)
    print(f"\nTOTAL {time.perf_counter() - t0:.1f}s passed={s['passed']} attempts={s['attempts']} "
          f"vision_max_side={config.VISION_MAX_SIDE} vision_ctx={config.VISION_NUM_CTX}")
    for c in llm.CALL_LOG:
        print(c)


if __name__ == "__main__":
    main()
