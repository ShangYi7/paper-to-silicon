"""FastAPI app。啟動：uvicorn backend.app:app --port 8000（在 repo 根目錄）。"""
from __future__ import annotations

import asyncio
import json
import threading
import uuid
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from sse_starlette.sse import EventSourceResponse

from . import board as board_sim
from . import config, llm
from .gpulock import gpu_lock
from .pipeline import run_pipeline
from .schema import DesignSpec
from .vcd import vcd_to_wavedrom

app = FastAPI(title="Paper → Silicon backend", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_methods=["*"],
    allow_headers=["*"],
)

# GPU 只有一張 8 GB，一次只跑一個 pipeline
_gpu_lock = threading.Lock()


class Run:
    def __init__(self, run_id: str, mode: str):
        self.id = run_id
        self.mode = mode
        self.dir = config.RUNS_DIR / run_id
        self.events: list[dict] = []
        self.finished = False
        self.summary: dict | None = None
        self._lock = threading.Lock()

    def emit(self, event: dict) -> None:
        if event.get("type") == "done":
            event = {**event, "run_id": self.id}
        with self._lock:
            self.events.append(event)
        with (self.dir / "events.jsonl").open("a", encoding="utf-8") as f:
            f.write(json.dumps(event) + "\n")


RUNS: dict[str, Run] = {}


def _run_dir(run_id: str) -> Path:
    if not run_id.replace("-", "").isalnum():
        raise HTTPException(400, "bad run id")
    d = config.RUNS_DIR / run_id
    if not d.exists():
        raise HTTPException(404, "run not found")
    return d


def _worker(run: Run, image: bytes) -> None:
    try:
        with _gpu_lock, gpu_lock():  # 同 process 內 + 跨 process（eval）都互斥
            run.summary = run_pipeline(run.dir, image, run.mode, run.emit)
        if run.summary and run.summary.get("attempts"):
            try:  # 預先 compile board sim，第一次按按鈕就不用等
                board_sim.ensure_compiled(run.dir)
            except Exception:  # noqa: BLE001
                pass
    except Exception as e:  # noqa: BLE001
        run.emit({"type": "error", "message": f"internal error: {e}"})
        run.emit({"type": "done", "passed": False, "attempts": 0})
    finally:
        run.finished = True


@app.get("/api/health")
def health() -> dict:
    return {
        **llm.health(),
        "iverilog": Path(config.iverilog_exe()).exists(),
        "vision_model": config.VISION_MODEL,
        "coder_model": config.CODER_MODEL,
        "max_attempts": config.MAX_ATTEMPTS,
    }


@app.post("/api/runs")
async def create_run(image: UploadFile = File(...), mode: str = Form("repair")) -> dict:
    if mode not in ("repair", "baseline"):
        raise HTTPException(400, "mode must be 'repair' or 'baseline'")
    data = await image.read()
    if not data:
        raise HTTPException(400, "empty image")
    if len(data) > 20 * 1024 * 1024:
        raise HTTPException(413, "image too large (max 20 MB)")
    run_id = uuid.uuid4().hex[:12]
    run = Run(run_id, mode)
    run.dir.mkdir(parents=True, exist_ok=True)
    suffix = Path(image.filename or "sketch.png").suffix.lower() or ".png"
    (run.dir / f"input{suffix if suffix in ('.png', '.jpg', '.jpeg', '.webp') else '.png'}").write_bytes(data)
    RUNS[run_id] = run
    threading.Thread(target=_worker, args=(run, data), daemon=True).start()
    return {"run_id": run_id}


@app.get("/api/runs/{run_id}/events")
async def events(run_id: str):
    run = RUNS.get(run_id)
    if run is None:
        # server 重啟過：從磁碟回放
        d = _run_dir(run_id)
        f = d / "events.jsonl"
        evs = [json.loads(l) for l in f.read_text(encoding="utf-8").splitlines()] if f.exists() else []

        async def replay():
            for e in evs:
                yield {"data": json.dumps(e)}

        return EventSourceResponse(replay())

    async def stream():
        i = 0
        while True:
            while i < len(run.events):
                yield {"data": json.dumps(run.events[i])}
                i += 1
            if run.finished and i >= len(run.events):
                return
            await asyncio.sleep(0.2)

    return EventSourceResponse(stream(), ping=15)


@app.get("/api/runs/{run_id}")
def run_summary(run_id: str) -> dict:
    d = _run_dir(run_id)
    f = d / "summary.json"
    run = RUNS.get(run_id)
    return {
        "run_id": run_id,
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
    duration: int = Field(1, ge=1)


class BoardRequest(BaseModel):
    cycles: int = Field(200, ge=1, le=5000)
    btn_events: list[BtnEvent] = Field(default_factory=list)
    # 另一種寫法：直接給每個 cycle 的 btn[3:0] bitmask（有給就忽略 btn_events）
    btn_trace: list[int] | None = None


@app.post("/api/runs/{run_id}/board")
def board(run_id: str, req: BoardRequest) -> dict:
    """第一次呼叫會 compile（~0.5-1 s），之後同一個 run 只跑 vvp（數十 ms）。"""
    d = _run_dir(run_id)
    try:
        return board_sim.simulate(d, req.cycles, [e.model_dump() for e in req.btn_events], req.btn_trace)
    except board_sim.BoardError as e:
        code = 409 if "no design" in str(e) else 422
        raise HTTPException(code, str(e)) from e


@app.post("/api/runs/{run_id}/board/warmup")
def board_warmup(run_id: str) -> dict:
    """前端在 done 之後可以先呼叫，讓第一次按按鈕也不用等 compile。"""
    d = _run_dir(run_id)
    try:
        _, compiled = board_sim.ensure_compiled(d)
    except board_sim.BoardError as e:
        raise HTTPException(409, str(e)) from e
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
