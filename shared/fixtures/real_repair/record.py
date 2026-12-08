"""以既有 FastAPI 與 code/repair pipeline 錄製真實輸出，不修改模型程式碼。"""
from __future__ import annotations

import argparse
import json
import logging
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

from backend import app as api
from backend import config, gpulock, llm
from backend.pipeline import run_pipeline
from backend.schema import DesignSpec
from eval.run_eval import spec_equivalent

LOGGER = logging.getLogger(__name__)


def save_json(path: Path, value: object) -> None:
    """保留可供後續消費與核對的 JSON。"""
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main() -> None:
    """先錄完整辨識流程，辨識不等價時才改用明確的 ground-truth spec。"""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--gpu-lock", type=Path, required=True)
    parser.add_argument("--tries", type=int, default=6)
    args = parser.parse_args()
    output = args.output.resolve()
    # NOTE: 拒絕覆蓋既有錄製；重跑請指定新的空目錄。
    output.mkdir(parents=True, exist_ok=False)
    raw = output / "raw"
    raw.mkdir()
    config.RUNS_DIR = raw
    # NOTE: 多工作樹必須共用同一個實際鎖檔，不能各鎖各的而同時使用 GPU。
    gpulock.LOCK_PATH = args.gpu_lock.resolve()
    sketch = ROOT / "eval/sketches/synthetic/11_combo_lock.png"
    spec_path = sketch.with_suffix(".json")
    gt = DesignSpec.model_validate_json(spec_path.read_text(encoding="utf-8"))
    metadata = {
        "recorded_at": datetime.now().astimezone().isoformat(),
        "sketch": sketch.relative_to(ROOT).as_posix(),
        "ground_truth_spec": spec_path.relative_to(ROOT).as_posix(),
        "vision_model": config.VISION_MODEL,
        "coder_model": config.CODER_MODEL,
        "coder_temperature": config.CODER_TEMPERATURE,
        "coder_num_ctx": config.CODER_NUM_CTX,
        "vision_num_ctx": config.VISION_NUM_CTX,
        "max_attempts": config.MAX_ATTEMPTS,
        "gpu_lock": str(gpulock.LOCK_PATH),
        "transport": "FastAPI TestClient (ASGI in-process); Ollama HTTP; real iverilog/vvp",
        "source_commit": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
        "runs": [],
    }
    with TestClient(api.app) as client:
        health = client.get("/api/health")
        health.raise_for_status()
        save_json(output / "health.json", health.json())
        llm.CALL_LOG.clear()
        response = client.post("/api/runs", files={"image": (sketch.name, sketch.read_bytes(), "image/png")},
                               data={"mode": "repair"})
        response.raise_for_status()
        run_id = response.json()["run_id"]
        sse = client.get(f"/api/runs/{run_id}/events")
        sse.raise_for_status()
        work = raw / run_id
        (work / "events.sse").write_bytes(sse.content)
        save_json(work / "llm_calls.json", llm.CALL_LOG)
        full = json.loads((work / "summary.json").read_text(encoding="utf-8"))
        equivalent = bool(full.get("spec") and spec_equivalent(DesignSpec.model_validate(full["spec"]), gt))
        metadata["runs"].append({"run_id": run_id, "source": "sketch", "equivalent": equivalent,
                                 "passed": full["passed"], "attempts": full["attempts"]})
        LOGGER.info("完整草圖流程：passed=%s attempts=%s spec_equivalent=%s", full["passed"], full["attempts"], equivalent)
        chosen = run_id if full["passed"] and full["attempts"] > 1 and equivalent else None
        if not equivalent:
            # NOTE: 使用 pipeline 公開的 spec_override，明確記錄跳過 vision 的邊界。
            for index in range(1, args.tries + 1):
                run_id = f"gt-combo-lock-{index}"
                run = api.Run(run_id, "repair")
                run.dir.mkdir()
                api.RUNS[run_id] = run
                llm.CALL_LOG.clear()
                with gpulock.gpu_lock():
                    run.summary = run_pipeline(run.dir, None, "repair", run.emit,
                                               spec_override=DesignSpec.model_validate_json(spec_path.read_text(encoding="utf-8")))
                run.finished = True
                save_json(run.dir / "llm_calls.json", llm.CALL_LOG)
                metadata["runs"].append({"run_id": run_id, "source": "ground_truth",
                                         "passed": run.summary["passed"], "attempts": run.summary["attempts"]})
                LOGGER.info("真值規格流程 %s：passed=%s attempts=%s", index, run.summary["passed"], run.summary["attempts"])
                save_json(output / "provenance.json", metadata)
                if run.summary["passed"] and run.summary["attempts"] > 1:
                    chosen = run_id
                    break
        if chosen is None:
            save_json(output / "provenance.json", metadata)
            raise RuntimeError("未取得首輪失敗、後續成功且符合真值的錄製，原始證據已保留")
        work = raw / chosen
        sse = client.get(f"/api/runs/{chosen}/events")
        sse.raise_for_status()
        (output / "events.sse").write_bytes(sse.content)
        events = [json.loads(line) for line in (work / "events.jsonl").read_text(encoding="utf-8").splitlines()]
        save_json(output / "events.json", events)
        for filename in ("spec.json", "top.v"):
            shutil.copyfile(work / filename, output / filename)
        wave = client.get(f"/api/runs/{chosen}/vcd")
        wave.raise_for_status()
        save_json(output / "vcd.json", wave.json())
        # NOTE: 包含成功解鎖、兩條警報路徑及清除警報，逐拍輸入與真值比對。
        trace = [0, 2, 0, 1, 0, 3, 3, 0, 2, 3, 3, 0, 2, 1, 2, 2, 0, 2, 1, 3, 0, 0, 0, 0]
        request = {"cycles": len(trace), "btn_events": [
            {"cycle": cycle, "btn": bit} for cycle, value in enumerate(trace)
            for bit in range(4) if value & (1 << bit)
        ]}
        board = client.post(f"/api/runs/{chosen}/board", json=request)
        board.raise_for_status()
        save_json(work / "board_request.json", request)
        save_json(work / "board_response.json", board.json())
        save_json(output / "board_request.json", request)
        save_json(output / "board_response.json", board.json())
        metadata["selected_run"] = chosen
        metadata["actual_spec"] = metadata["ground_truth_spec"] if chosen.startswith("gt-") else f"raw/{chosen}/spec.json"
        save_json(output / "provenance.json", metadata)
        LOGGER.info("錄製完成：%s", chosen)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    main()
