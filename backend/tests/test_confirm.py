"""確認 spec（human-in-the-loop）流程的測試，不碰 GPU / Ollama / iverilog。

vision_phase 與 build_phase 換成假的（立即回傳），只測 run 的狀態機：暫停、驗證、恢復、逾時、取消、重啟後接回。
執行（repo 根目錄）：python -m unittest backend.tests.test_confirm -v
"""
from __future__ import annotations

import copy
import json
import shutil
import tempfile
import threading
import time
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from backend import app as app_mod
from backend import config
from backend.confirm import validate_user_spec
from backend.gpulock import gpu_lock
from backend.schema import DesignSpec

TRUTH = {
    "name": "traffic_light", "kind": "moore",
    "inputs": [{"name": "go", "width": 1}, {"name": "ped", "width": 1}],
    "outputs": [{"name": "light", "width": 3}],
    "states": ["RED", "GREEN", "YELLOW"], "reset_state": "RED",
    "transitions": [{"from": "RED", "to": "GREEN", "cond": "go"}, {"from": "GREEN", "to": "YELLOW", "cond": "ped"},
                    {"from": "YELLOW", "to": "RED", "cond": "1"}],
    "state_outputs": {"RED": {"light": "3'b100"}, "GREEN": {"light": "3'b001"}, "YELLOW": {"light": "3'b010"}},
}
# vision 讀反一條箭頭：GREEN -> YELLOW 變成 YELLOW -> GREEN
MISREAD = copy.deepcopy(TRUTH)
MISREAD["transitions"][1] = {"from": "YELLOW", "to": "GREEN", "cond": "ped"}


def fake_vision(workdir, image, summary, emit, spec_override=None):
    emit({"type": "stage", "stage": "vision", "attempt": 0})
    spec = DesignSpec.model_validate(MISREAD)
    summary["vision_spec"] = spec.to_public()
    return spec


def fake_build(workdir, spec, summary, emit, max_attempts=None, should_stop=lambda: False):
    emit({"type": "spec", "spec": spec.to_public(), "warnings": []})
    emit({"type": "stage", "stage": "rtl", "attempt": 1})
    summary.update(passed=True, attempts=1, built_spec=spec.to_public())
    emit({"type": "done", "passed": True, "attempts": 1})
    (workdir / "summary.json").write_text(json.dumps(summary), encoding="utf-8")
    return summary


def wait_for(pred, timeout=5.0):
    end = time.time() + timeout
    while time.time() < end:
        if pred():
            return True
        time.sleep(0.02)
    return False


def types(run) -> list[str]:
    return [e["type"] for e in run.events]


class ConfirmFlowTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="p2s_test_"))
        self._saved = (config.RUNS_DIR, config.CONFIRM_TIMEOUT_S, app_mod.vision_phase, app_mod.build_phase)
        self._compile = app_mod.board_sim.ensure_compiled
        config.RUNS_DIR = self.tmp
        self._root = app_mod._RUNS_ROOT
        app_mod._RUNS_ROOT = self.tmp
        config.CONFIRM_TIMEOUT_S = 30
        app_mod.vision_phase = fake_vision
        app_mod.build_phase = fake_build
        app_mod.board_sim.ensure_compiled = lambda d: (None, False)
        app_mod.RUNS.clear()
        self.client = TestClient(app_mod.app)

    def tearDown(self):
        # 先收掉所有背景 thread，否則它們會在還原真的 build_phase 之後才跑，去叫真的模型
        for run in list(app_mod.RUNS.values()):
            run.cancelled = True
            run.wake.set()
        self.assertTrue(wait_for(lambda: all(r.finished for r in app_mod.RUNS.values()), 10))
        config.RUNS_DIR, config.CONFIRM_TIMEOUT_S, app_mod.vision_phase, app_mod.build_phase = self._saved
        app_mod.board_sim.ensure_compiled = self._compile
        app_mod.RUNS.clear()
        shutil.rmtree(self.tmp, ignore_errors=True)
        app_mod._RUNS_ROOT = self._root

    def start(self, **form) -> app_mod.Run:
        r = self.client.post("/api/runs", files={"image": ("s.png", b"\x89PNG fake", "image/png")}, data=form)
        self.assertEqual(r.status_code, 200, r.text)
        return app_mod.RUNS[r.json()["run_id"]]

    def assert_gpu_free(self):
        got = threading.Event()

        def take():
            with gpu_lock():
                got.set()

        threading.Thread(target=take, daemon=True).start()
        self.assertTrue(got.wait(3), "GPU lock still held")
        self.assertFalse(app_mod._gpu_lock.locked())

    # ---------- happy path ----------
    def test_pauses_then_builds_the_edited_spec(self):
        run = self.start()
        self.assertTrue(wait_for(lambda: "awaiting_confirm" in types(run)))
        self.assertEqual(types(run)[-1], "awaiting_confirm")
        self.assertEqual(run.events[-1]["spec"]["transitions"][1]["from"], "YELLOW")
        self.assertTrue(any("unreachable" in w for w in run.events[-1]["warnings"]))
        self.assert_gpu_free()  # 等人的時候 GPU 是空的

        r = self.client.post(f"/api/runs/{run.id}/spec", json={"spec": TRUTH, "edits": 1})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertTrue(wait_for(lambda: run.finished))
        self.assertEqual(types(run), ["stage", "awaiting_confirm", "confirmed", "spec", "stage", "done"])
        self.assertEqual(run.events[2], {"type": "confirmed", "edited": True, "edits": 1})
        self.assertEqual(run.summary["built_spec"]["transitions"][1]["from"], "GREEN")
        self.assertFalse((run.dir / "pending.json").exists())
        # 確認過一次之後不能再確認
        r = self.client.post(f"/api/runs/{run.id}/spec", json={"spec": TRUTH})
        self.assertEqual(r.status_code, 409)

    def test_auto_confirm_skips_the_pause(self):
        run = self.start(auto_confirm="true")
        self.assertTrue(wait_for(lambda: run.finished))
        self.assertNotIn("awaiting_confirm", types(run))
        self.assertEqual(run.summary["built_spec"]["transitions"][1]["from"], "YELLOW")

    # ---------- invalid edits ----------
    def test_invalid_spec_is_rejected_with_paths_and_run_keeps_waiting(self):
        run = self.start()
        self.assertTrue(wait_for(lambda: "awaiting_confirm" in types(run)))
        bad = copy.deepcopy(TRUTH)
        bad["transitions"][0]["cond"] = "go && walk"
        bad["states"].append("red")
        r = self.client.post(f"/api/runs/{run.id}/spec", json={"spec": bad})
        self.assertEqual(r.status_code, 422)
        paths = {e["path"] for e in r.json()["detail"]["errors"]}
        self.assertIn("transitions[0].cond", paths)
        self.assertIn("states[3]", paths)
        self.assertEqual(run.status, "awaiting")
        r = self.client.post(f"/api/runs/{run.id}/spec", json={"spec": TRUTH})
        self.assertEqual(r.status_code, 200)

    # ---------- timeout / cancel ----------
    def test_timeout_ends_the_run_and_frees_everything(self):
        config.CONFIRM_TIMEOUT_S = 0.3
        run = self.start()
        self.assertTrue(wait_for(lambda: run.finished, 5))
        self.assertEqual(types(run)[-2:], ["error", "done"])
        self.assertEqual(run.events[-2]["stage"], "confirm")
        self.assertFalse((run.dir / "pending.json").exists())
        self.assert_gpu_free()
        r = self.client.post(f"/api/runs/{run.id}/spec", json={"spec": TRUTH})
        self.assertEqual(r.status_code, 409)

    def test_cancel_while_waiting(self):
        run = self.start()
        self.assertTrue(wait_for(lambda: "awaiting_confirm" in types(run)))
        self.assertEqual(self.client.post(f"/api/runs/{run.id}/cancel").status_code, 200)
        self.assertTrue(wait_for(lambda: run.finished))
        self.assertIn("cancelled", run.events[-2]["message"].lower())
        self.assertEqual(self.client.post(f"/api/runs/{run.id}/cancel").status_code, 409)
        self.assert_gpu_free()

    # ---------- backend restart ----------
    def test_restart_mid_pause_can_still_be_confirmed(self):
        run = self.start()
        self.assertTrue(wait_for(lambda: "awaiting_confirm" in types(run)))
        # 模擬重啟：記憶體裡的 run 消失，只剩磁碟（舊 thread 用 cancel 收掉但不寫檔，這裡直接丟掉參照）
        events_before = (run.dir / "events.jsonl").read_text(encoding="utf-8")
        app_mod.RUNS.clear()
        run.wake.set()  # 讓舊 thread 結束（它會看到沒有確認，但我們先把磁碟狀態還原）
        wait_for(lambda: run.finished)
        (run.dir / "events.jsonl").write_text(events_before, encoding="utf-8")
        run.save_pending({"mode": "repair", "vision_spec": MISREAD})

        r = self.client.post(f"/api/runs/{run.id}/spec", json={"spec": TRUTH, "edits": 1})
        self.assertEqual(r.status_code, 200, r.text)
        revived = app_mod.RUNS[run.id]
        self.assertIsNot(revived, run)
        self.assertTrue(wait_for(lambda: revived.finished))
        self.assertEqual(types(revived)[-1], "done")
        self.assertTrue(revived.events[-1]["passed"])

    def test_restart_mid_build_closes_the_run_cleanly(self):
        d = self.tmp / "abc123"
        d.mkdir()
        (d / "events.jsonl").write_text(json.dumps({"type": "stage", "stage": "vision", "attempt": 0}) + "\n"
                                        + json.dumps({"type": "spec", "spec": TRUTH}) + "\n", encoding="utf-8")
        run = app_mod._get_run("abc123")
        self.assertTrue(run.finished)
        self.assertEqual(types(run)[-2:], ["error", "done"])
        self.assertIn("restarted", run.events[-2]["message"])

    def test_expired_pause_after_restart(self):
        d = self.tmp / "old123"
        d.mkdir()
        (d / "events.jsonl").write_text(json.dumps({"type": "awaiting_confirm", "spec": MISREAD}) + "\n", encoding="utf-8")
        (d / "pending.json").write_text(json.dumps({"mode": "repair", "deadline": time.time() - 5, "summary": {}}),
                                        encoding="utf-8")
        r = self.client.post("/api/runs/old123/spec", json={"spec": TRUTH})
        self.assertIn(r.status_code, (409, 410))
        run = app_mod.RUNS["old123"]
        self.assertTrue(wait_for(lambda: run.finished))
        self.assertEqual(run.events[-2]["stage"], "confirm")

    # ---------- SSE reconnect ----------
    def test_sse_resumes_after_last_event_id(self):
        run = self.start(auto_confirm="true")
        self.assertTrue(wait_for(lambda: run.finished))
        with self.client.stream("GET", f"/api/runs/{run.id}/events", headers={"Last-Event-ID": "2"}) as r:
            body = "".join(r.iter_text())
        ids = [int(line[3:].strip()) for line in body.splitlines() if line.startswith("id:")]
        self.assertEqual(ids, list(range(3, len(run.events))))


class ValidateUserSpecTest(unittest.TestCase):
    def test_truth_is_valid(self):
        spec, issues = validate_user_spec(TRUTH)
        self.assertEqual(issues, [])
        self.assertEqual(spec.reset_state, "RED")

    def test_empty_spec(self):
        _, issues = validate_user_spec({**TRUTH, "states": [], "transitions": []})
        self.assertEqual(issues[0]["path"], "states")

    def test_unknown_signal_and_bad_reset(self):
        bad = {**TRUTH, "reset_state": "BLUE",
               "transitions": [{"from": "RED", "to": "GREEN", "cond": "goo"}]}
        paths = {i["path"]: i["message"] for i in validate_user_spec(bad)[1]}
        self.assertIn("unknown signal 'goo'", paths["transitions[0].cond"])
        self.assertIn("reset_state", paths)

    def test_huge_spec_is_rejected(self):
        states = [f"S{i}" for i in range(40)]
        bad = {**TRUTH, "states": states, "reset_state": "S0", "state_outputs": {},
               "transitions": [{"from": states[i], "to": states[(i + 1) % 40], "cond": "go"} for i in range(40)]}
        self.assertIn("states", {i["path"] for i in validate_user_spec(bad)[1]})

    def test_reserved_and_clashing_names(self):
        bad = {**TRUTH, "states": ["RED", "GREEN", "YELLOW", "module"],
               "outputs": [{"name": "go", "width": 1}], "state_outputs": {}}
        paths = {i["path"] for i in validate_user_spec(bad)[1]}
        self.assertIn("states[3]", paths)
        self.assertIn("outputs[0].name", paths)


if __name__ == "__main__":
    unittest.main()
