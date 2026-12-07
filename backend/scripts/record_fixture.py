"""錄一次「真的」pipeline run（vision + coder + iverilog）存成 shared/fixtures/。

python -m backend.scripts.record_fixture eval/sketches/synthetic/03_seq_101.png --tries 4 --prefer-repair

--prefer-repair：最多跑 --tries 次，優先挑「有修過才通過」的那次（給前端展示 repair timeline）；
每次都是真實輸出，沒有手改。原本手寫的 traffic light fixture 會搬到 shared/fixtures/traffic_light_scripted/。
"""
from __future__ import annotations

import argparse
import json
import shutil
import tempfile
from pathlib import Path

from backend import board as board_sim
from backend import config
from backend.gpulock import gpu_lock
from backend.pipeline import run_pipeline
from backend.schema import DesignSpec
from backend.vcd import vcd_to_wavedrom

FIX = config.REPO_DIR / "shared" / "fixtures"
SCRIPTED = FIX / "traffic_light_scripted"
FILES = ["events.json", "events.sse", "spec.json", "vcd.json", "board_request.json", "board_response.json", "top.v"]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("--tries", type=int, default=1)
    ap.add_argument("--prefer-repair", action="store_true")
    ap.add_argument("--run-id", default="fixture-seq-101")
    args = ap.parse_args()
    img = Path(args.image).read_bytes()

    best = None
    for i in range(args.tries):
        work = Path(tempfile.mkdtemp(prefix="p2s_rec_"))
        events: list[dict] = []
        with gpu_lock():
            summary = run_pipeline(work, img, "repair", events.append)
        print(f"try {i + 1}: passed={summary['passed']} attempts={summary['attempts']} "
              f"stage={summary['failure_stage']} {summary['failure_reason'][:100]}")
        cand = (work, events, summary)
        if summary["passed"] and (summary["attempts"] >= 2 or not args.prefer_repair):
            best = cand
            break
        if best is None or (summary["passed"] and not best[2]["passed"]):
            best = cand
    assert best is not None
    work, events, summary = best
    for e in events:
        if e["type"] == "done":
            e["run_id"] = args.run_id

    # 舊的手寫 fixture 搬到子資料夾（只搬一次）
    if not SCRIPTED.exists():
        SCRIPTED.mkdir(parents=True)
        for f in FILES:
            if (FIX / f).exists():
                shutil.copy(FIX / f, SCRIPTED / f)

    (FIX / "events.json").write_text(json.dumps(events, indent=2), encoding="utf-8")
    (FIX / "events.sse").write_text("".join(f"event: message\ndata: {json.dumps(e)}\n\n" for e in events),
                                    encoding="utf-8")
    if (work / "spec.json").exists():
        spec = DesignSpec.model_validate(json.loads((work / "spec.json").read_text(encoding="utf-8")))
        (FIX / "spec.json").write_text(json.dumps(spec.to_public(), indent=2), encoding="utf-8")
        shutil.copy(work / "top.v", FIX / "top.v")
        waves = sorted(work.glob("attempt*/wave.vcd"), key=lambda p: int(p.parent.name[7:]))
        if waves:
            wave = vcd_to_wavedrom(waves[-1], state_names=spec.states,
                                   order=["rst_n"] + [p.name for p in spec.inputs + spec.outputs] + ["exp_state"])
            (FIX / "vcd.json").write_text(json.dumps(wave, indent=2), encoding="utf-8")
        # board：x 依序輸入 1,0,1 (偵測到 101) 再 1,0,1,1,0,1
        btn = next((v for k, v in spec.board_map.items() if v.startswith("btn")), "btn[0]")
        b = int(btn[4]) if len(btn) > 4 and btn[4].isdigit() else 0
        presses = [3, 7, 11, 15, 16, 20]
        req = {"cycles": 32, "btn_events": [{"cycle": c, "btn": b} for c in presses]}
        res = board_sim.simulate(work, req["cycles"], req["btn_events"])
        res.pop("compiled", None)
        res.pop("sim_ms", None)
        (FIX / "board_request.json").write_text(json.dumps(req, indent=2), encoding="utf-8")
        (FIX / "board_response.json").write_text(json.dumps(res), encoding="utf-8")
    (FIX / "README.md").write_text(
        "# Fixtures\n\n"
        f"Top level = a **real recorded run** of `{Path(args.image).as_posix().split('eval/')[-1]}` "
        f"(vision `{config.VISION_MODEL}`, coder `{config.CODER_MODEL}`, iverilog), recorded with "
        "`python -m backend.scripts.record_fixture`. "
        f"Result: passed={summary['passed']}, attempts={summary['attempts']}.\n\n"
        "`traffic_light_scripted/` = the earlier scripted demo (hand-written Verilog, attempt 1 fails / "
        "attempt 2 passes, logs from real iverilog), regenerate with `python -m backend.scripts.make_fixtures`.\n",
        encoding="utf-8")
    print("recorded:", summary["passed"], summary["attempts"], "->", FIX)


if __name__ == "__main__":
    main()
