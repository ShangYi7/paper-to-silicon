"""FastAPI app。啟動：uvicorn backend.app:app --port 8000（在 repo 根目錄）。

Run 的生命週期 (status)：
  vision -> awaiting（等使用者確認 spec，不佔 GPU）-> building -> finished
auto_confirm=true 時跳過 awaiting。暫停的 run 有 deadline（CONFIRM_TIMEOUT_S），逾時或取消都會正常結束；
後端重啟後，第一次有人碰到這個 run（SSE 或 POST /spec）就從磁碟把它接回來。
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import shutil
import stat
import threading
import time
import uuid
from collections.abc import Awaitable, Callable
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse, Response
from pydantic import BaseModel, Field
from sse_starlette.sse import EventSourceResponse

from . import board as board_sim
from . import config, llm
from .confirm import validate_user_spec
from .gpulock import gpu_lock
from .pipeline import INTERNAL_ERROR, build_phase, new_summary, spec_warnings, vision_phase, write_summary
from .schema import DesignSpec
from .vcd import vcd_to_wavedrom

app = FastAPI(title="Paper → Silicon backend", version="0.2.0")
logger = logging.getLogger(__name__)
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_methods=["*"],
    allow_headers=["*"],
)

# GPU 只有一張 8 GB，一次只跑一個 pipeline 階段（vision 或 build）；等確認時不持有
_gpu_lock = threading.Lock()


class Run:
    def __init__(self, run_id: str, mode: str, auto_confirm: bool = False):
        self.id = run_id
        self.mode = mode
        self.auto_confirm = auto_confirm
        self.dir = config.RUNS_DIR / run_id
        self.events: list[dict] = []
        self.status = "vision"  # vision | awaiting | building | closing | finished
        self.summary: dict | None = None
        self.deadline: float | None = None
        self.confirmed: DesignSpec | None = None
        self.confirm_edits: int | None = None
        self.cancelled = False
        self.wake = threading.Event()
        self._lock = threading.Lock()
        self.updated_at = time.time()

    @property
    def finished(self) -> bool:
        return self.status == "finished"

    def emit(self, event: dict) -> None:
        if event.get("type") == "done":
            event = {**event, "run_id": self.id}
        with self._lock:
            self.events.append(event)
        with (self.dir / "events.jsonl").open("a", encoding="utf-8") as f:
            f.write(json.dumps(event) + "\n")

    # ---------- 暫停狀態寫到磁碟，後端重啟後還接得回來 ----------
    @property
    def _pending_file(self) -> Path:
        return self.dir / "pending.json"

    def save_pending(self, summary: dict) -> None:
        self._pending_file.write_text(json.dumps({"mode": self.mode, "deadline": self.deadline, "summary": summary}),
                                      encoding="utf-8")

    def clear_pending(self) -> None:
        self._pending_file.unlink(missing_ok=True)


RUNS: dict[str, Run] = {}
_runs_lock = threading.Lock()
_uploading = 0
_leases: dict[str, int] = {}
_RUNS_ROOT = config.BACKEND_DIR / "runs"


def _is_link(path: Path) -> bool:
    """Python 3.11 也能辨識 Windows junction，不依賴新版 Path.is_junction。"""
    try:
        info = path.lstat()
    except FileNotFoundError:
        return False
    return path.is_symlink() or bool(getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def _safe_run_path(path: Path) -> bool:
    """只接受本工作區 runs 的直接子目錄，拒絕符號連結與 Windows junction。"""
    root = config.RUNS_DIR
    return (root.absolute() == _RUNS_ROOT.absolute() and not _is_link(root) and path.parent == root
            and bool(re.fullmatch(r"[A-Za-z0-9-]+", path.name))
            and not _is_link(path)
            and path.resolve().parent == root.resolve())


def _remove_run_dir(path: Path) -> None:
    """刪除前重新確認目錄歸屬，遇到任一連結就保留整個 run。"""
    if not _safe_run_path(path) or not path.is_dir():
        return
    # NOTE: 不追蹤內層連結，避免清理碰到其他工作區或主機檔案。
    for parent, directories, files in os.walk(path, followlinks=False):
        for name in directories + files:
            child = Path(parent) / name
            if _is_link(child):
                return
    shutil.rmtree(path)


def _cleanup_runs() -> None:
    """由請求觸發清理；呼叫者持有 _runs_lock，與 admission／讀取互斥。"""
    now = time.time()
    root = config.RUNS_DIR
    paths = {p.name: p for p in root.iterdir() if _safe_run_path(p) and p.is_dir()} if root.exists() else {}
    ages: dict[str, float] = {}
    for run_id in paths.keys() | RUNS.keys():
        run = RUNS.get(run_id)
        path = paths.get(run_id)
        if _leases.get(run_id) or (run is not None and not run.finished):
            continue
        if path is not None and _pending_active(path, now):
            continue
        ages[run_id] = max(run.updated_at if run else 0, path.stat().st_mtime if path else 0)
    count = len(paths.keys() | RUNS.keys())
    for run_id, updated in sorted(ages.items(), key=lambda item: item[1]):
        if now - updated <= config.RUN_RETENTION_S and count <= config.MAX_RETAINED_RUNS:
            continue
        try:
            if run_id in paths:
                _remove_run_dir(paths[run_id])
                if paths[run_id].exists():
                    continue
            RUNS.pop(run_id, None)
            count -= 1
        except OSError:
            logger.exception("Run cleanup failed: %s", run_id)


def _pending_active(path: Path, now: float) -> bool:
    """重啟後保留尚未到期的確認；過期資料仍可按保留期限清除。"""
    pending = path / "pending.json"
    if not pending.exists():
        return False
    try:
        data = json.loads(pending.read_text(encoding="utf-8"))
        return float(data.get("deadline") or 0) >= now
    except (OSError, ValueError, TypeError, AttributeError):
        logger.exception("Invalid pending run metadata: %s", path.name)
        return False


def _active_count() -> int:
    """將尚未載入記憶體的確認 run 也算進名額，重啟不會繞過上限。"""
    active = {key for key, run in RUNS.items() if not run.finished}
    root = config.RUNS_DIR
    if root.exists():
        active.update(path.name for path in root.iterdir()
                      if path.name not in RUNS and _safe_run_path(path)
                      and path.is_dir() and _pending_active(path, time.time()))
    return _uploading + len(active)


def _finish_run(run: Run) -> None:
    """即使清除暫存狀態失敗，也必須釋放 admission。"""
    try:
        run.clear_pending()
    except OSError:
        logger.exception("Failed to clear pending run: %s", run.id)
    finally:
        with run._lock:
            run.status = "finished"
            run.updated_at = time.time()


@app.middleware("http")
async def protect_request(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
    """在執行請求期間保留 run；未預期錯誤只寫伺服器日誌。"""
    match = re.match(r"^/api/runs/([A-Za-z0-9-]+)(?:/|$)", request.url.path)
    run_id = match.group(1) if match else None
    with _runs_lock:
        if run_id:
            _leases[run_id] = _leases.get(run_id, 0) + 1
    try:
        with _runs_lock:
            _cleanup_runs()
        return await call_next(request)
    except Exception:
        logger.exception("API request failed")
        return JSONResponse(status_code=500, content={"detail": INTERNAL_ERROR})
    finally:
        with _runs_lock:
            if run_id:
                _leases[run_id] -= 1
                if not _leases[run_id]:
                    del _leases[run_id]


def _run_dir(run_id: str) -> Path:
    if not re.fullmatch(r"[A-Za-z0-9-]+", run_id):
        raise HTTPException(400, "bad run id")
    d = config.RUNS_DIR / run_id
    if not _safe_run_path(d) or not d.is_dir():
        raise HTTPException(404, "run not found")
    return d


def _end(run: Run, stage: str, message: str, summary: dict | None = None) -> None:
    """結束一個沒跑完的 run：送 error + done，寫 summary。"""
    if summary is not None:
        summary["failure_stage"] = summary.get("failure_stage") or stage
        summary["failure_reason"] = message
        run.summary = write_summary(run.dir, summary)
    run.emit({"type": "error", "stage": stage, "message": message})
    run.emit({"type": "done", "passed": False, "attempts": 0})


def _wait_for_confirm(run: Run, summary: dict) -> DesignSpec | None:
    """等 POST /spec、cancel 或 deadline。回傳確認後的 spec，或 None（run 已結束）。"""
    run.wake.wait(timeout=max(0.0, (run.deadline or 0) - time.time()))
    with run._lock:
        spec, cancelled = run.confirmed, run.cancelled
        if spec is None:
            run.status = "closing"  # 之後的 POST /spec 一律 409；finished 等 error + done 都送出後才設
    run.clear_pending()
    if spec is None:
        if cancelled:
            _end(run, "confirm", "Run cancelled before the spec was confirmed.", summary)
        else:
            mins = round(config.CONFIRM_TIMEOUT_S / 60)
            _end(run, "confirm", f"No one confirmed the spec within {mins} min, so the run was closed. "
                                 "Start a new run to try again.", summary)
        return None
    summary["confirmed_by_user"] = True
    summary["user_edits"] = run.confirm_edits
    summary["spec_edited"] = spec.to_public() != summary.get("vision_spec")
    run.emit({"type": "confirmed", "edited": summary["spec_edited"], "edits": run.confirm_edits})
    return spec


def _build(run: Run, spec: DesignSpec, summary: dict) -> None:
    with _gpu_lock, gpu_lock():
        run.summary = build_phase(run.dir, spec, summary, run.emit, should_stop=lambda: run.cancelled)
    if run.summary and run.summary.get("attempts"):
        try:  # 預先 compile board sim，第一次按按鈕就不用等
            board_sim.ensure_compiled(run.dir)
        except Exception:
            logger.exception("Board precompile failed: %s", run.id)


def _worker(run: Run, image: bytes) -> None:
    summary = new_summary(run.mode)
    try:
        with _gpu_lock, gpu_lock():  # 同 process 內 + 跨 process（eval）都互斥
            spec = vision_phase(run.dir, image, summary, run.emit)
        if spec is None:
            run.summary = summary
            return
        if run.cancelled:
            _end(run, "confirm", "Run cancelled.", summary)
            return
        if not run.auto_confirm:
            with run._lock:
                run.deadline = time.time() + config.CONFIRM_TIMEOUT_S
                run.status = "awaiting"
            run.save_pending(summary)
            run.emit({"type": "awaiting_confirm", "spec": spec.to_public(), "warnings": spec_warnings(spec),
                      "deadline": run.deadline, "timeout_s": config.CONFIRM_TIMEOUT_S})
            spec = _wait_for_confirm(run, summary)
            if spec is None:
                return
        with run._lock:
            run.status = "building"
        _build(run, spec, summary)
    except Exception:
        logger.exception("Run worker failed: %s", run.id)
        run.emit({"type": "error", "message": INTERNAL_ERROR})
        run.emit({"type": "done", "passed": False, "attempts": 0})
    finally:
        _finish_run(run)


def _resume(run: Run, summary: dict) -> None:
    """後端重啟後接回一個暫停中的 run：繼續等確認，確認後照常 build。"""
    try:
        spec = _wait_for_confirm(run, summary)
        if spec is not None:
            with run._lock:
                run.status = "building"
            _build(run, spec, summary)
    except Exception:
        logger.exception("Run resume failed: %s", run.id)
        run.emit({"type": "error", "message": INTERNAL_ERROR})
        run.emit({"type": "done", "passed": False, "attempts": 0})
    finally:
        _finish_run(run)


def _load_run(run_id: str, d: Path) -> Run:
    """從磁碟重建 run（server 重啟過）。沒跑完又不是在等確認的 run，補一個 error + done 收尾。"""
    f = d / "events.jsonl"
    events = [json.loads(line) for line in f.read_text(encoding="utf-8").splitlines() if line.strip()] if f.exists() else []
    pending_f = d / "pending.json"
    pending = json.loads(pending_f.read_text(encoding="utf-8")) if pending_f.exists() else None
    run = Run(run_id, (pending or {}).get("mode", "repair"))
    run.events = events
    last = events[-1]["type"] if events else None
    if last == "done":
        run.status = "finished"
    elif last == "awaiting_confirm" and pending:
        run.deadline = float(pending.get("deadline") or 0)
        run.status = "awaiting"
        threading.Thread(target=_resume, args=(run, pending.get("summary") or new_summary(run.mode)),
                         daemon=True).start()
    else:
        run.status = "finished"
        run.clear_pending()
        _end(run, "rtl" if any(e.get("type") == "spec" for e in events) else "vision",
             "The backend restarted while this run was in progress. Start a new run.")
    return run


def _get_run(run_id: str) -> Run:
    with _runs_lock:
        run = RUNS.get(run_id)
        if run is None:
            run = _load_run(run_id, _run_dir(run_id))
            RUNS[run_id] = run
        return run


@app.get("/api/health")
def health() -> dict:
    status = llm.health()
    if "error" in status:
        logger.warning("Ollama health failed: %s", status["error"])
        status["error"] = "Ollama is unavailable."
    return {
        **status,
        "iverilog": Path(config.iverilog_exe()).exists(),
        "vision_model": config.VISION_MODEL,
        "coder_model": config.CODER_MODEL,
        "max_attempts": config.MAX_ATTEMPTS,
        "confirm_timeout_s": config.CONFIRM_TIMEOUT_S,
    }


@app.post("/api/runs")
async def create_run(
    image: UploadFile = File(...),
    mode: str = Form("repair"),
    auto_confirm: bool = Form(False),
) -> dict:
    global _uploading
    if mode not in ("repair", "baseline"):
        raise HTTPException(400, "mode must be 'repair' or 'baseline'")
    with _runs_lock:
        if _active_count() >= config.MAX_ACTIVE_RUNS:
            raise HTTPException(429, "Run queue is full. Please try again later.")
        _uploading += 1
    run: Run | None = None
    created = False
    try:
        data = bytearray()
        while True:
            chunk = await image.read(min(64 * 1024, config.MAX_UPLOAD_BYTES + 1 - len(data)))
            if not chunk:
                break
            data.extend(chunk)
            if len(data) > config.MAX_UPLOAD_BYTES:
                raise HTTPException(413, "Image exceeds the server upload limit.")
        if not data:
            raise HTTPException(400, "empty image")
        run = Run(uuid.uuid4().hex[:12], mode, auto_confirm)
        if not _safe_run_path(run.dir):
            raise RuntimeError("Unsafe runs root")
        run.dir.mkdir(parents=True, exist_ok=False)
        created = True
        suffix = Path(image.filename or "sketch.png").suffix.lower()
        (run.dir / f"input{suffix if suffix in ('.png', '.jpg', '.jpeg', '.webp') else '.png'}").write_bytes(data)
        with _runs_lock:
            RUNS[run.id] = run
            threading.Thread(target=_worker, args=(run, bytes(data)), daemon=True).start()
        return {"run_id": run.id}
    except BaseException:
        # NOTE: 上傳取消、寫檔或啟動 thread 失敗都歸還名額，且只清理這次建立的 run。
        if run is not None and created:
            with _runs_lock:
                if RUNS.get(run.id) is run:
                    RUNS.pop(run.id)
                try:
                    _remove_run_dir(run.dir)
                except OSError:
                    logger.exception("Failed to remove incomplete run: %s", run.id)
        raise
    finally:
        with _runs_lock:
            _uploading -= 1


HEARTBEAT_S = 10.0


@app.get("/api/runs/{run_id}/events")
async def events(run_id: str, request: Request, last_id: str = ""):
    """SSE。每個事件帶 id（= 在事件列表的 index）；重連時瀏覽器送 Last-Event-ID header
    （或前端自己重連時用 ?last_id=），只補送之後的事件。

    閒置時每 HEARTBEAT_S 秒送一個具名事件 `ping`（不是 SSE 註解），讓前端偵測「連線還活著」：
    經過 dev proxy 時，後端掛掉不一定會讓瀏覽器收到錯誤，前端要靠心跳逾時自己重連。
    """
    run = _get_run(run_id)
    last = request.headers.get("last-event-id", "") or last_id
    start = int(last) + 1 if last.isdigit() else 0

    async def stream():
        i = start
        quiet_since = time.monotonic()
        while True:
            while i < len(run.events):
                yield {"id": str(i), "data": json.dumps(run.events[i])}
                i += 1
                quiet_since = time.monotonic()
            if run.finished and i >= len(run.events):
                return
            if await request.is_disconnected():
                return
            if time.monotonic() - quiet_since >= HEARTBEAT_S:
                yield {"event": "ping", "data": "{}"}
                quiet_since = time.monotonic()
            await asyncio.sleep(0.2)

    return EventSourceResponse(stream())


class ConfirmBody(BaseModel):
    spec: dict
    # 前端算的編輯次數（只記錄在 summary，不影響行為）
    edits: int | None = Field(None, ge=0, le=100000)


@app.post("/api/runs/{run_id}/spec")
def confirm_spec(run_id: str, body: ConfirmBody) -> dict:
    """確認（可能改過的）spec，run 接著寫 Verilog。422 = spec 有錯（帶 errors 列表），409 = run 不在等確認。"""
    run = _get_run(run_id)

    def not_waiting() -> HTTPException | None:
        if run.status != "awaiting":
            return HTTPException(409, {"message": f"This run is not waiting for a spec (status: {run.status}).",
                                       "status": run.status})
        if run.deadline is not None and time.time() > run.deadline:
            return HTTPException(410, {"message": "The confirm window has closed. Start a new run.", "status": "expired"})
        return None

    if (err := not_waiting()) is not None:
        raise err
    spec, issues = validate_user_spec(body.spec)
    if spec is None:
        raise HTTPException(422, {"message": "The spec has problems.", "errors": issues})
    with run._lock:
        if (err := not_waiting()) is not None:
            raise err
        run.confirmed = spec
        run.confirm_edits = body.edits
        run.status = "building"
    run.wake.set()
    return {"ok": True, "spec": spec.to_public(), "warnings": spec_warnings(spec)}


@app.post("/api/runs/{run_id}/cancel")
def cancel_run(run_id: str) -> dict:
    """取消：等確認中的 run 立刻結束；build 中的 run 在下一次 attempt 前停下（正在跑的模型呼叫會先跑完）。"""
    run = _get_run(run_id)
    with run._lock:
        if run.finished:
            raise HTTPException(409, {"message": "This run has already finished.", "status": run.status})
        run.cancelled = True
        status = run.status
    run.wake.set()
    return {"cancelled": True, "status": status}


@app.get("/api/runs/{run_id}")
def run_summary(run_id: str) -> dict:
    d = _run_dir(run_id)
    f = d / "summary.json"
    run = RUNS.get(run_id)
    return {
        "run_id": run_id,
        "status": run.status if run else ("finished" if f.exists() else "unknown"),
        "finished": run.finished if run else f.exists(),
        "summary": json.loads(f.read_text(encoding="utf-8")) if f.exists() else None,
    }


@app.get("/api/runs/{run_id}/top.v", response_class=PlainTextResponse)
def get_top(run_id: str) -> str:
    f = _run_dir(run_id) / "top.v"
    if not f.exists():
        raise HTTPException(404, "top.v not generated yet")
    return f.read_text(encoding="utf-8")


class BtnEvent(BaseModel):
    cycle: int = Field(ge=0)
    btn: int = Field(ge=0, le=3)
    duration: int = Field(1, ge=1, le=config.MAX_BTN_DURATION)


class BoardRequest(BaseModel):
    cycles: int = Field(200, ge=1, le=5000)
    btn_events: list[BtnEvent] = Field(default_factory=list, max_length=config.MAX_BTN_EVENTS)
    # 另一種寫法：直接給每個 cycle 的 btn[3:0] bitmask（有給就忽略 btn_events）
    btn_trace: list[int] | None = Field(None, max_length=config.MAX_BTN_TRACE)


@app.post("/api/runs/{run_id}/board")
def board(run_id: str, req: BoardRequest) -> dict:
    """第一次呼叫會 compile（~0.5-1 s），之後同一個 run 只跑 vvp（數十 ms）。"""
    d = _run_dir(run_id)
    try:
        return board_sim.simulate(d, req.cycles, [e.model_dump() for e in req.btn_events], req.btn_trace)
    except board_sim.BoardError as e:
        logger.exception("Board simulation failed: %s", run_id)
        code = 409 if "no design" in str(e) else 422
        raise HTTPException(code, "Board simulation failed. Please try again.") from e


@app.post("/api/runs/{run_id}/board/warmup")
def board_warmup(run_id: str) -> dict:
    """前端在 done 之後可以先呼叫，讓第一次按按鈕也不用等 compile。"""
    d = _run_dir(run_id)
    try:
        _, compiled = board_sim.ensure_compiled(d)
    except board_sim.BoardError as e:
        logger.exception("Board warmup failed: %s", run_id)
        raise HTTPException(409, "Board simulation is not ready.") from e
    return {"ready": True, "compiled": compiled}


@app.get("/api/runs/{run_id}/vcd")
def vcd(run_id: str, max_cycles: int = 48) -> dict:
    d = _run_dir(run_id)
    candidates = sorted(d.glob("attempt*/wave.vcd"), key=lambda p: int(p.parent.name[7:]), reverse=True)
    if not candidates:
        raise HTTPException(404, "no waveform yet")
    spec_f = d / "spec.json"
    states, order = None, ["rst_n"]
    if spec_f.exists():
        spec = DesignSpec.model_validate(json.loads(spec_f.read_text(encoding="utf-8")))
        states = spec.states
        order += [p.name for p in spec.inputs + spec.outputs] + ["exp_state"]
    return vcd_to_wavedrom(candidates[0], max_cycles=max(4, min(max_cycles, 256)), state_names=states, order=order)
