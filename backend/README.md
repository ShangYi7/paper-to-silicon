# Paper → Silicon — backend

Python 3.11+ FastAPI service: sketch image → `DesignSpec` (vision model) → `design.v` (coder model)
→ deterministic `tb.v` + board wrapper `top.v` → iverilog/vvp → repair loop (max 4). Everything runs
locally through Ollama; nothing is sent to a paid API.

## How to run (Windows, from the repo root)

```powershell
# 1. Python env
py -3.13 -m venv backend\.venv        # or any Python >= 3.11
backend\.venv\Scripts\python -m pip install -r backend\requirements.txt

# 2. Ollama + models (one-time, ~11 GB download)
winget install --id Ollama.Ollama -e --silent --accept-package-agreements --accept-source-agreements
ollama pull qwen3-vl:8b-instruct   # vision (default; qwen2.5vl:7b also works, less accurate)
ollama pull qwen2.5-coder:7b
# Ollama runs as a tray app on http://localhost:11434 (or start it with `ollama serve`)

# 3. Config (optional) — defaults work on the dev machine
copy backend\.env.example backend\.env   # edit IVERILOG_BIN, model names, etc. (.env is git-ignored)

# 4. API server
backend\.venv\Scripts\python -m uvicorn backend.app:app --port 8000
# check: http://localhost:8000/api/health  ·  docs: http://localhost:8000/docs
```

CORS allows the Vite dev server (`http://localhost:5173`) and any localhost port.

Quick manual test:

```bash
curl -F image=@eval/sketches/synthetic/01_traffic_light.png -F mode=repair localhost:8000/api/runs
curl -N localhost:8000/api/runs/<run_id>/events
curl -X POST localhost:8000/api/runs/<run_id>/board -H "content-type: application/json" \
     -d '{"cycles":40,"btn_events":[{"cycle":5,"btn":0}]}'
curl localhost:8000/api/runs/<run_id>/vcd
```

## Offline checks (no Ollama needed)

```powershell
backend\.venv\Scripts\python -m backend.scripts.selftest       # tbgen/wrapper/sim on all ground-truth specs
backend\.venv\Scripts\python -m backend.scripts.make_fixtures  # regenerate shared/fixtures with real iverilog
```

## Eval

```powershell
backend\.venv\Scripts\python eval\make_sketches.py    # regenerate synthetic hand-drawn sketches + ground truth
backend\.venv\Scripts\python eval\run_eval.py         # -> eval/results/results.csv + summary.md (~25 min)
backend\.venv\Scripts\python eval\compare_vision.py qwen2.5vl:7b qwen3-vl:8b-instruct   # vision speed vs accuracy
backend\.venv\Scripts\python -m backend.scripts.timing eval\sketches\synthetic\05_vending.png  # where the time goes
```

Don't demo and run the eval at the same time: both take the GPU lock (`backend/.gpu.lock`), so a live run waits
until the current eval step finishes.

Real phone photos: drop `name.jpg` + `name.json` (ground-truth DesignSpec, same format as the synthetic
ones; optional `"_difficulty": "real"`) into `eval/sketches/real/`. Images without a `.json` still run but
get no ground-truth metrics.

## Files

| file | what |
|---|---|
| `config.py` | all settings (env vars / `backend/.env`): models, `IVERILOG_BIN`, `MAX_ATTEMPTS`, timeouts |
| `prompts/*.txt` | vision, vision-retry, rtl, repair prompts (plain text, edit freely) |
| `schema.py` | `DesignSpec` pydantic model + normalization + golden model (`next_state`) |
| `expr.py` | tiny Verilog boolean-expression parser used to evaluate transition conditions |
| `stages.py` | vision → spec (with one validation retry), rtl generation, repair |
| `tbgen.py` | deterministic self-checking testbench from the spec |
| `wrapper.py` | deterministic board wrapper `top.v` + board stimulus testbench |
| `sim.py` | iverilog / vvp runner |
| `vcd.py` | VCD → WaveDrom JSON |
| `pipeline.py` | the whole flow + repair loop, emits SSE events (shared by API and eval) |
| `board.py` | board sim: compiled once per run (per-run lock), then `vvp` only (~30–60 ms per call) |
| `gpulock.py` | cross-process GPU lock (API server vs eval) |
| `app.py` | FastAPI endpoints |

Run artifacts go to `backend/runs/<run_id>/` (git-ignored): `input.*`, `spec.json`, `tb.v`, `top.v`,
`design.v` (latest), `attemptN/{design.v,raw_reply.txt,wave.vcd}`, `events.jsonl`, `summary.json`.

## Design notes

- **Only `design.v` is AI-written.** The testbench is derived from the spec, so a FAIL always means the
  design disagrees with the spec, and the FAIL message tells the coder exactly which state / inputs /
  expected outputs went wrong. The board wrapper is a template.
- **VRAM (8 GB):** vision model is called with `keep_alive=0` (unloaded right after), the coder stays
  loaded for the repair loop. One pipeline at a time (global lock). The eval runs all vision calls first,
  then all coder calls, to avoid swapping models per image.
