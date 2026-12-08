"""使用暫存目錄與假模型驗證資源、錯誤及 AI RTL 信任邊界。"""
from __future__ import annotations

import asyncio
import contextlib
import io
import json
import os
import subprocess
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException, UploadFile
from fastapi.testclient import TestClient
from pydantic import ValidationError

from backend import app as api, config, pipeline
from backend.llm import LLMError, extract_verilog
from backend.rtl_guard import rejected_rtl_reason
from backend.schema import DesignSpec
from backend.sim import SimResult
from backend.tests.test_confirm import TRUTH


class RTLGuardTest(unittest.TestCase):
    def test_dangerous_syntax_and_normal_rtl(self) -> None:
        tasks = ("fopen fclose fwrite fdisplay fstrobe fmonitor fgets fgetc fscanf fread "
                 "readmemb readmemh writememb writememh dumpfile dumpvars system value$plusargs test$plusargs").split()
        for syntax in ["`include", "`  define", "`/*隔開*/include", *[f"${task}" for task in tasks], "\\$fopen "]:
            with self.subTest(syntax=syntax):
                self.assertIsNotNone(rejected_rtl_reason(f"module fsm_core; {syntax} (\"fake.txt\"); endmodule"))
        self.assertIsNone(rejected_rtl_reason("module fsm_core(input clk); reg q; always @(posedge clk) q <= ~q; endmodule"))
        self.assertIsNotNone(rejected_rtl_reason('module fsm_core; initial begin $display("//"); $fopen("fake"); end endmodule'))
        self.assertIsNotNone(rejected_rtl_reason('module fsm_core; initial begin $display("/*"); $system("fake"); end endmodule'))

    def test_rejected_rtl_never_written_and_repair_continues(self) -> None:
        bad = extract_verilog('```verilog\nmodule fsm_core; initial $fopen("fake.txt"); endmodule\n```')
        good = "module fsm_core; endmodule\n"
        events: list[dict] = []
        with tempfile.TemporaryDirectory() as tmp, patch.object(pipeline, "generate_rtl", return_value=(bad, bad, 0)), \
                patch.object(pipeline, "repair_rtl", return_value=(good, good, 0)) as repair, \
                patch.object(pipeline, "run_testbench", return_value=SimResult(True, True, "", "PASS")) as sim, \
                patch.object(pipeline, "check_top_compiles", return_value=SimResult(True, True, "", "")):
            root = Path(tmp)

            def emit(event: dict) -> None:
                events.append(event)
                if event.get("type") == "attempt" and event["attempt"] == 1:
                    self.assertFalse((root / "design.v").exists())
                    self.assertFalse((root / "attempt1/design.v").exists())

            result = pipeline.build_phase(root, DesignSpec.model_validate(TRUTH), pipeline.new_summary("repair"), emit)
            self.assertTrue(result["passed"])
            self.assertEqual(result["attempts"], 2)
            self.assertEqual(sim.call_count, 1)
            self.assertEqual(repair.call_args.args[2], "compile")
            self.assertIn("forbidden", repair.call_args.args[3])
            self.assertEqual((root / "design.v").read_text(), good)
            self.assertIn("$dumpfile", (root / "tb.v").read_text())

    def test_four_rejected_attempts_stop(self) -> None:
        bad = 'module fsm_core; initial $system("fake"); endmodule'
        with tempfile.TemporaryDirectory() as tmp, patch.object(pipeline, "generate_rtl", return_value=(bad, bad, 0)), \
                patch.object(pipeline, "repair_rtl", return_value=(bad, bad, 0)), \
                patch.object(pipeline, "run_testbench") as sim:
            result = pipeline.build_phase(Path(tmp), DesignSpec.model_validate(TRUTH), pipeline.new_summary("repair"), max_attempts=99)
            self.assertFalse(result["passed"])
            self.assertEqual(result["attempts"], 4)
            sim.assert_not_called()


class APILimitsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / "runs"
        self.root.mkdir()
        self.patches = [patch.object(config, "RUNS_DIR", self.root), patch.object(api, "_RUNS_ROOT", self.root)]
        for item in self.patches:
            item.start()
        api.RUNS.clear()
        self.client = TestClient(api.app)

    def tearDown(self) -> None:
        api.RUNS.clear()
        self.assertEqual(api._uploading, 0)
        for item in reversed(self.patches):
            item.stop()
        self.tmp.cleanup()

    def run_record(self, run_id: str, status: str = "finished") -> api.Run:
        run = api.Run(run_id, "repair")
        run.dir.mkdir()
        run.status = status
        api.RUNS[run_id] = run
        return run

    def test_board_request_boundaries(self) -> None:
        api.BoardRequest(cycles=5000, btn_events=[{"cycle": 0, "btn": 3, "duration": 5000}] * 500, btn_trace=[15] * 5000)
        for data in ({"cycles": 0}, {"cycles": 5001}, {"btn_events": [{"cycle": 0, "btn": 0}] * 501},
                     {"btn_trace": [0] * 5001}, {"btn_events": [{"cycle": 0, "btn": 0, "duration": 5001}]},
                     {"btn_events": [{"cycle": 0, "btn": 0, "duration": 0}]}):
            with self.subTest(data=list(data)):
                with self.assertRaises(ValidationError):
                    api.BoardRequest.model_validate(data)

    def test_chunked_upload_stops_at_limit_and_releases_slot(self) -> None:
        upload = UploadFile(io.BytesIO(b"x" * 200000), filename="fake.png")
        upload.read = AsyncMock(wraps=upload.read)
        with patch.object(config, "MAX_UPLOAD_BYTES", 70000):
            with self.assertRaises(HTTPException) as caught:
                asyncio.run(api.create_run(upload, "repair", True))
        self.assertEqual(caught.exception.status_code, 413)
        self.assertEqual([call.args[0] for call in upload.read.call_args_list], [65536, 4465])
        self.assertEqual(upload.file.tell(), 70001)
        self.assertFalse(list(self.root.iterdir()))

    def test_upload_exact_limit_empty_and_start_failure(self) -> None:
        with patch.object(config, "MAX_UPLOAD_BYTES", 4), patch.object(api.threading, "Thread") as thread:
            result = asyncio.run(api.create_run(UploadFile(io.BytesIO(b"1234"), filename="a.png"), "repair", True))
            self.assertIn(result["run_id"], api.RUNS)
            thread.return_value.start.assert_called_once()
        api.RUNS[result["run_id"]].status = "finished"
        for data in (b"", b"ok"):
            with patch.object(api.threading.Thread, "start", side_effect=RuntimeError("fake start failure")):
                with self.assertRaises((HTTPException, RuntimeError)):
                    asyncio.run(api.create_run(UploadFile(io.BytesIO(data), filename="a.png"), "repair", True))
        self.assertEqual(len(list(self.root.iterdir())), 1)

    def test_twenty_mb_limit_stops_before_remainder(self) -> None:
        limit = 20 * 1024 * 1024
        upload = UploadFile(io.BytesIO(b"x" * (limit + 100)), filename="fake.png")
        with self.assertRaises(HTTPException) as caught:
            asyncio.run(api.create_run(upload, "repair", True))
        self.assertEqual(caught.exception.status_code, 413)
        self.assertEqual(upload.file.tell(), limit + 1)

    def test_directory_collision_does_not_delete_existing_run(self) -> None:
        existing = self.run_record("collision")
        (existing.dir / "keep.txt").write_text("dummy")
        with patch.object(api.uuid, "uuid4") as value:
            value.return_value.hex = "collision"
            with self.assertRaises(FileExistsError):
                asyncio.run(api.create_run(UploadFile(io.BytesIO(b"fake")), "repair", True))
        self.assertIs(api.RUNS["collision"], existing)
        self.assertEqual((existing.dir / "keep.txt").read_text(), "dummy")

    def test_queue_full_does_not_read_upload(self) -> None:
        self.run_record("waiting", "awaiting")
        with patch.object(config, "MAX_ACTIVE_RUNS", 1):
            response = self.client.post("/api/runs", files={"image": ("a.png", b"fake")})
            self.assertEqual(response.status_code, 429)
            upload = UploadFile(io.BytesIO(b"x"))
            upload.read = AsyncMock()
            with self.assertRaises(HTTPException):
                asyncio.run(api.create_run(upload, "repair", True))
            upload.read.assert_not_called()

    def test_concurrent_admission_reserves_upload_slot(self) -> None:
        entered, release = threading.Event(), threading.Event()

        async def slow_read(size: int) -> bytes:
            entered.set()
            release.wait(3)
            return b""

        upload = UploadFile(io.BytesIO())
        upload.read = slow_read
        with patch.object(config, "MAX_ACTIVE_RUNS", 1), ThreadPoolExecutor(1) as pool:
            future = pool.submit(asyncio.run, api.create_run(upload, "repair", True))
            self.assertTrue(entered.wait(2))
            try:
                response = self.client.post("/api/runs", files={"image": ("a.png", b"fake")})
                self.assertEqual(response.status_code, 429)
            finally:
                release.set()
            with self.assertRaises(HTTPException):
                future.result()

    def test_cleanup_retains_active_pending_and_request_leases(self) -> None:
        for status in ("vision", "awaiting", "building", "closing"):
            self.run_record(status, status)
        old = self.run_record("old")
        old.updated_at = 0
        os.utime(old.dir, (0, 0))
        held = self.run_record("held")
        pending = self.root / "pending"
        pending.mkdir()
        (pending / "pending.json").write_text(json.dumps({"deadline": time.time() + 100}))
        api._leases[held.id] = 1
        try:
            with patch.object(config, "RUN_RETENTION_S", 0), patch.object(config, "MAX_RETAINED_RUNS", 1):
                with api._runs_lock:
                    api._cleanup_runs()
            self.assertFalse(old.dir.exists())
            self.assertNotIn("old", api.RUNS)
            self.assertTrue(all(run.dir.exists() for run in api.RUNS.values()))
            self.assertTrue(pending.exists())
        finally:
            api._leases.clear()

    def test_cleanup_count_and_expiry(self) -> None:
        for i in range(3):
            self.run_record(f"done{i}")
        with patch.object(config, "MAX_RETAINED_RUNS", 1):
            with api._runs_lock:
                api._cleanup_runs()
        self.assertEqual(len(api.RUNS), 1)
        self.assertEqual(len(list(self.root.iterdir())), 1)

    def test_persisted_waiting_counts_for_admission_and_expired_can_be_cleaned(self) -> None:
        pending = self.root / "restored"
        pending.mkdir()
        metadata = pending / "pending.json"
        metadata.write_text(json.dumps({"deadline": time.time() + 100}))
        with patch.object(config, "MAX_ACTIVE_RUNS", 1):
            self.assertEqual(self.client.post("/api/runs", files={"image": ("a.png", b"fake")}).status_code, 429)
        metadata.write_text(json.dumps({"deadline": time.time() - 10}))
        os.utime(pending, (0, 0))
        with patch.object(config, "RUN_RETENTION_S", 1):
            with api._runs_lock:
                api._cleanup_runs()
        self.assertFalse(pending.exists())

    def test_failed_pending_cleanup_releases_worker(self) -> None:
        run = self.run_record("failed", "vision")
        run.save_pending({})
        run.deadline = time.time() + 100
        with patch.object(run, "clear_pending", side_effect=OSError("fake cleanup failure")), \
                self.assertLogs(api.logger, level="ERROR"):
            api._finish_run(run)
        self.assertTrue(run.finished)
        self.assertEqual(api._active_count(), 0)

    def test_resume_exception_is_generic_and_releases_admission(self) -> None:
        run = self.run_record("resume", "awaiting")
        with patch.object(api, "_wait_for_confirm", side_effect=RuntimeError("fake-private-path")), \
                self.assertLogs(api.logger, level="ERROR"):
            api._resume(run, {})
        self.assertTrue(run.finished)
        self.assertNotIn("fake-private-path", json.dumps(run.events))
        self.assertEqual(api._active_count(), 0)

    def test_cleanup_refuses_outside_root_and_links(self) -> None:
        outside = Path(self.tmp.name) / "outside"
        outside.mkdir()
        (outside / "fake.txt").write_text("dummy")
        api._remove_run_dir(outside)
        api._remove_run_dir(self.root)
        self.assertTrue((outside / "fake.txt").exists())
        with patch.object(config, "RUNS_DIR", outside):
            self.assertFalse(api._safe_run_path(outside / "child"))
        link = self.root / "linked"
        try:
            link.symlink_to(outside, target_is_directory=True)
        except OSError:
            # NOTE: Windows 未授權建立 symlink 時，用 junction 驗證同一個刪除邊界。
            subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(outside)], check=True, capture_output=True)
        try:
            api._remove_run_dir(link)
            self.assertTrue(link.exists())
            self.assertEqual(self.client.get("/api/runs/linked/top.v").status_code, 404)
            nested = self.run_record("nested")
            inner = nested.dir / "inner"
            try:
                inner.symlink_to(outside, target_is_directory=True)
            except OSError:
                subprocess.run(["cmd", "/c", "mklink", "/J", str(inner), str(outside)], check=True, capture_output=True)
            try:
                api._remove_run_dir(nested.dir)
                self.assertTrue(nested.dir.exists())
            finally:
                if inner.is_symlink():
                    inner.unlink()
                else:
                    inner.rmdir()
        finally:
            if link.is_symlink():
                link.unlink()
            else:
                link.rmdir()
        self.assertTrue((outside / "fake.txt").exists())

    def test_internal_errors_stay_in_logs(self) -> None:
        run = self.run_record("error", "vision")
        secret = "C:/internal/private/fake-token-SENSITIVE"
        with patch.object(api, "vision_phase", side_effect=RuntimeError(secret)), \
                patch.object(api, "gpu_lock", return_value=contextlib.nullcontext()), \
                self.assertLogs(api.logger, level="ERROR") as logs:
            api._worker(run, b"fake")
        self.assertIn(secret, "\n".join(logs.output))
        self.assertNotIn(secret, json.dumps(run.events))
        self.assertTrue(run.finished)
        for endpoint, target in (("board", "simulate"), ("board/warmup", "ensure_compiled")):
            with patch.object(api.board_sim, target, side_effect=api.board_sim.BoardError(secret)), \
                    self.assertLogs(api.logger, level="ERROR"):
                response = self.client.post(f"/api/runs/error/{endpoint}", json={})
                self.assertNotIn(secret, response.text)
                self.assertIn(response.status_code, (409, 422))
        with patch.object(api.llm, "health", side_effect=RuntimeError(secret)), self.assertLogs(api.logger, level="ERROR"):
            response = self.client.get("/api/health")
        self.assertEqual(response.status_code, 500)
        self.assertNotIn(secret, response.text)

    def test_pipeline_exception_does_not_leak_through_summary(self) -> None:
        run = self.run_record("summary")
        secret = "C:/internal/fake-secret"
        with patch.object(pipeline, "vision_to_spec", side_effect=RuntimeError(secret)), \
                self.assertLogs(pipeline.logger, level="ERROR"):
            self.assertIsNone(pipeline.vision_phase(run.dir, b"fake", pipeline.new_summary("repair"), run.emit))
        response = self.client.get("/api/runs/summary")
        self.assertNotIn(secret, response.text)
        self.assertNotIn("traceback", response.text)

    def test_model_error_does_not_leak_through_summary_or_events(self) -> None:
        run = self.run_record("model-error")
        secret = "fake-private-api-token"
        with patch.object(pipeline, "generate_rtl", side_effect=LLMError(secret)), \
                self.assertLogs(pipeline.logger, level="ERROR"):
            result = pipeline.build_phase(run.dir, DesignSpec.model_validate(TRUTH), pipeline.new_summary("repair"), run.emit)
        self.assertNotIn(secret, json.dumps(result))
        self.assertNotIn(secret, json.dumps(run.events))


class ToolDiscoveryTest(unittest.TestCase):
    def test_path_discovery_explicit_override_and_missing_tool(self) -> None:
        with patch.object(config, "IVERILOG_BIN", ""), patch.object(config.shutil, "which", return_value="fake/iverilog"):
            self.assertEqual(config.iverilog_exe(), "fake/iverilog")
        with patch.object(config, "IVERILOG_BIN", "explicit"), patch.object(config.shutil, "which") as which:
            self.assertEqual(Path(config.vvp_exe()).parent, Path("explicit"))
            which.assert_not_called()
        from backend.sim import _run
        with tempfile.TemporaryDirectory() as tmp, patch("backend.sim.subprocess.run", side_effect=FileNotFoundError("fake-private-path")), \
                self.assertLogs("backend.sim", level="ERROR"):
            rc, message, _ = _run(["missing"], Path(tmp), 1)
        self.assertEqual(rc, -2)
        self.assertIn("PATH", message)
        self.assertNotIn("fake-private-path", message)
