"""離線重跑每輪 RTL、真值 testbench，以及既有 FastAPI fixture 消費路徑。"""
from __future__ import annotations

import json
import logging
import shutil
import sys
import tempfile
from collections import deque
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

from backend import app as api
from backend import config, llm
from backend.schema import DesignSpec
from backend.sim import run_testbench
from backend.tbgen import generate_testbench

LOGGER = logging.getLogger(__name__)
FIXTURE = Path(__file__).resolve().parent

# NOTE: 這份獨立列出的狀態表避免只用同一套 spec parser 自我比對。
NEXT = {
    "LOCKED": ["LOCKED", "LOCKED", "K1", "LOCKED"],
    "K1": ["K1", "K2", "K1", "ALARM"],
    "K2": ["K2", "K2", "ALARM", "OPEN"],
    "OPEN": ["LOCKED", "OPEN", "OPEN", "OPEN"],
    "ALARM": ["LOCKED", "ALARM", "ALARM", "ALARM"],
}


def load_json(path: Path) -> object:
    """讀取保留的原始資料。"""
    return json.loads(path.read_text(encoding="utf-8"))


def path_to(source: str, target: str) -> list[int]:
    """用獨立真值表尋找測試前置輸入，覆蓋每個狀態的所有輸入。"""
    queue = deque([(source, [])])
    seen = {source}
    while queue:
        state, path = queue.popleft()
        if state == target:
            return path
        for key, next_state in enumerate(NEXT[state]):
            if next_state not in seen:
                seen.add(next_state)
                queue.append((next_state, path + [key]))
    raise AssertionError(f"無法到達狀態：{target}")


def check_board(trace: list[int], response: dict) -> None:
    """逐拍核對解鎖、警報與未接線輸出，包括保持狀態與返回鎖定。"""
    state = "LOCKED"
    assert response["cycles"] == len(trace)
    for cycle, key in enumerate(trace):
        expected = int(state == "OPEN") | (int(state == "ALARM") << 1)
        assert response["led"][cycle] == expected, (cycle, state, key, response["led"][cycle], expected)
        assert response["hex0"][cycle] == response["hex1"][cycle] == 0
        state = NEXT[state][key]


def main() -> None:
    """驗證真實失敗可重現、最終行為符合真值且 API 能讀取保留資料。"""
    provenance = load_json(FIXTURE / "provenance.json")
    events = load_json(FIXTURE / "events.json")
    attempts = [event for event in events if event["type"] == "attempt"]
    assert len(attempts) >= 2 and not attempts[0]["passed"] and attempts[-1]["passed"]
    original = FIXTURE / "raw" / provenance["selected_run"]
    for filename in ("spec.json", "top.v"):
        assert (FIXTURE / filename).read_bytes() == (original / filename).read_bytes()
    for attempt in attempts:
        artifact = original / f"attempt{attempt['attempt']}"
        assert (artifact / "design.v").read_text(encoding="utf-8") == attempt["verilog"]
        assert llm.extract_verilog((artifact / "raw_reply.txt").read_text(encoding="utf-8")) == attempt["verilog"]
    spec = DesignSpec.model_validate(load_json(FIXTURE / "spec.json"))
    gt = DesignSpec.model_validate(load_json(ROOT / provenance["ground_truth_spec"]))
    assert spec.board_map == {"key": "btn[1:0]", "unlock": "led[0]", "err": "led[1]"}
    for state, next_states in NEXT.items():
        for key, expected in enumerate(next_states):
            assert gt.next_state(state, {"key": key}) == expected
    results = []
    with tempfile.TemporaryDirectory(prefix="p2s_verify_") as temporary:
        root = Path(temporary)
        for attempt in attempts:
            work = root / f"attempt{attempt['attempt']}"
            work.mkdir()
            (work / "design.v").write_text(attempt["verilog"], encoding="utf-8")
            (work / "tb.v").write_text(attempt["testbench"], encoding="utf-8")
            result = run_testbench(work)
            assert result.passed == attempt["passed"], (attempt["attempt"], result.sim_log)
            assert result.failure_stage == attempt["failure_stage"]
            results.append({"attempt": attempt["attempt"], "passed": result.passed,
                            "failure_stage": result.failure_stage, "sim_log": result.sim_log})
        selected = provenance["selected_run"]
        work = root / selected
        shutil.copytree(FIXTURE / "raw" / selected, work)
        # NOTE: 額外種子重建真值 testbench，避免只重播原本同一份測試。
        for seed in (7, 99, 2026):
            testbench, warnings = generate_testbench(gt, seed=seed)
            assert not warnings, warnings
            (work / "tb.v").write_text(testbench, encoding="utf-8")
            result = run_testbench(work)
            assert result.passed, result.sim_log
        config.RUNS_DIR = root
        with TestClient(api.app) as client:
            stream = client.get(f"/api/runs/{selected}/events")
            stream.raise_for_status()
            parsed = [json.loads(line[6:]) for line in stream.text.splitlines() if line.startswith("data: ")]
            assert parsed == events
            fixture_stream = [json.loads(line[6:]) for line in (FIXTURE / "events.sse").read_text(encoding="utf-8").splitlines() if line.startswith("data: ")]
            assert fixture_stream == events
            for endpoint, filename in (("vcd", "vcd.json"), ("top.v", "top.v")):
                response = client.get(f"/api/runs/{selected}/{endpoint}")
                response.raise_for_status()
                if endpoint == "vcd":
                    assert response.json() == load_json(FIXTURE / filename)
                else:
                    assert response.text == (FIXTURE / filename).read_text(encoding="utf-8")
            request = load_json(FIXTURE / "board_request.json")
            response = client.post(f"/api/runs/{selected}/board", json=request)
            response.raise_for_status()
            board = response.json()
            recorded = load_json(FIXTURE / "board_response.json")
            for field in ("cycles", "led", "hex0", "hex1"):
                assert board[field] == recorded[field]
            trace = [0] * request["cycles"]
            for event in request["btn_events"]:
                for cycle in range(event["cycle"], event["cycle"] + event.get("duration", 1)):
                    trace[cycle] |= 1 << event["btn"]
            check_board(trace, board)
            state = "LOCKED"
            trace = []
            covered = set()
            for target in NEXT:
                for key in range(4):
                    for step in path_to(state, target) + [key]:
                        covered.add((state, step))
                        trace.append(step)
                        state = NEXT[state][step]
            trace.append(0)  # 最後一個輸入的效果要在下一拍才看得到。
            response = client.post(f"/api/runs/{selected}/board", json={"cycles": len(trace), "btn_trace": trace})
            response.raise_for_status()
            check_board(trace, response.json())
            assert len(covered) == 20
        report = {"attempt_replay": results, "ground_truth_seeds": [7, 99, 2026],
                  "board_state_input_pairs": len(covered), "board_cycles": len(trace),
                  "api_replay": ["events SSE", "vcd", "top.v", "board"], "passed": True}
        (FIXTURE / "validation.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    LOGGER.info("驗證通過：%s 輪重播、3 組真值測試、20 組狀態／輸入、FastAPI 消費路徑", len(attempts))


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    main()
