English | [繁體中文](README.zh-TW.md)

# Paper → Silicon

Photograph a hand-drawn state machine, check what the AI read, and get Verilog that passes simulation. Then press the buttons on a virtual dev board in your browser. Both models run locally through Ollama on one 8 GB consumer GPU, so there is no paid API and no FPGA board involved.

- Live demo (replays recorded runs, no GPU needed): https://shangyi7.github.io/paper-to-silicon/
- Demo video: https://youtu.be/uy0nHVM-JHM
- License: MIT ([LICENSE](LICENSE))

> The backend runs AI-generated Verilog through a simulator on your machine. Run it locally only and never expose it to a network. See [Security](#security).

![Run screen after a repair](docs/screenshots/05-done-full.png)

## Who it is for

Digital-logic students and hobbyists who sketch state machines on paper. Today, turning a sketch into hardware means writing the Verilog and a testbench by hand, fixing compiler errors, and owning a board to try it on. Paper → Silicon takes a phone photo of the sketch and handles the rest. Each step stays on screen so you can check it.

## How it works

```mermaid
flowchart LR
    A[Photo of a<br/>hand-drawn FSM] --> B[Vision model<br/>qwen3-vl:8b-instruct]
    B --> C[DesignSpec JSON]
    C --> D{You check the spec<br/>next to the photo}
    D -->|flip an arrow,<br/>edit a label| D
    D -->|Looks right, build it| E[Code model<br/>qwen2.5-coder:7b<br/>writes design.v]
    D --> F[Testbench generator<br/>deterministic Python]
    E --> G[iverilog + vvp]
    F --> G
    G -->|compile error or FAIL| H[Error + code go back<br/>to the code model<br/>up to 4 attempts]
    H --> G
    G -->|PASS| I[Virtual dev board<br/>and waveform]
```

1. Read the sketch. The vision model transcribes the drawing in plain text, then writes a `DesignSpec`: states, inputs, outputs, transitions and the output values of each state. Rule-based fixes handle common slips (a `go=1` label, an output with the same name as an input) and are listed in the spec notes.
2. Confirm the spec. The run pauses before any code is written. Your photo sits next to an editable diagram of what the model read. Click an arrow to flip it, click a label to change its condition, add or delete arrows, rename states, set the reset state. Unknown signals and duplicate names are flagged as you type. Then press "Looks right, build it".
3. Write Verilog. The code model writes `design.v` and nothing else.
4. Test it. A Python generator (`backend/tbgen.py`) builds the testbench from the confirmed spec. A golden model walks every transition, every hold case and 24 random steps, and checks all outputs after each clock edge. A failure line names the state, the inputs, the expected next state and outputs, and what the design produced.
5. Repair. On a compile error or a failed check, the error lines, a rule-based hint and the previous code go back to the code model. It gets up to 4 attempts. If it returns identical code, it is asked again at a higher temperature.
6. Try it on the board. A template wraps the design for a generic board with 8 LEDs, two seven-segment digits, 4 buttons and reset. Presses show at once from an in-browser model of the spec, and the backend's RTL simulation confirms them about 30 to 60 ms later, after a one-time compile of roughly 0.5 s.

A full run takes about 45 to 70 s on an RTX 3060 Ti 8 GB, measured without the confirm pause. Vision is about 22 s including model load, the code model about 9 s per attempt, simulation about 3 s.

## What the AI does

| Step | Done by |
|---|---|
| Photo → spec | `qwen3-vl:8b-instruct` via Ollama, JSON mode, temperature 0.1 |
| Spec → `design.v`, and each repair | `qwen2.5-coder:7b` via Ollama |
| Spec check and correction | You, on the confirm screen |
| Testbench, board wrapper, spec auto-fix rules | Deterministic Python, no AI |
| Simulation | Icarus Verilog (`iverilog -g2012` + `vvp`) |

Only `design.v` is written by a model. If a 7B model also wrote the testbench, a failure could mean either the design or the test was wrong. With a generated testbench, a failure always means the design disagrees with the spec.

### Example 1: the vision model reads an arrow backwards

Sketch `eval/sketches/synthetic/01_traffic_light.png`. The drawing says RED →go→ GREEN →ped→ YELLOW → RED. The model got the states, outputs and labels right but followed every arrow from head to tail: RED → YELLOW, YELLOW →ped→ GREEN, GREEN →go→ RED. Three flips on the confirm screen fix it ([edit list](eval/results/human_corrected.md#edit-lists)).

### Example 2: the code model fails, then repairs itself

A real recording in [`shared/fixtures/real_repair/`](shared/fixtures/real_repair/), the combo lock (`eval/sketches/synthetic/11_combo_lock.png`). This run starts from the correct spec, so it shows the code and repair steps, not sketch reading.

Input spec (shortened):

```json
{
  "states": ["LOCKED", "K1", "K2", "OPEN", "ALARM"],
  "inputs": [{"name": "key", "width": 2}],
  "outputs": [{"name": "unlock", "width": 1}, {"name": "err", "width": 1}],
  "transitions": [
    {"from": "LOCKED", "to": "K1", "cond": "key == 2'b10"},
    {"from": "K1", "to": "K2", "cond": "key == 2'b01"},
    {"from": "K2", "to": "OPEN", "cond": "key == 2'b11"},
    {"from": "K2", "to": "ALARM", "cond": "key == 2'b10"}
  ]
}
```

Attempt 1 put five states in a 2-bit register, so `OPEN` and `ALARM` got the same code and the lock opened when it should have raised the alarm:

```text
FAIL step 3: in state K2 with inputs key=2'b10 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=1, err=0
FAIL 13 of 58 checks mismatched
```

That output went back to the code model. Attempt 2 changed two lines and passed all 58 checks:

```diff
-    localparam LOCKED = 2'b00, K1 = 2'b01, K2 = 2'b10, OPEN = 2'b11, ALARM = 2'b11;
-    reg [1:0] state, next_state;
+    localparam LOCKED = 3'b000, K1 = 3'b001, K2 = 3'b010, OPEN = 3'b011, ALARM = 3'b100;
+    reg [2:0] state, next_state;
```

The fixture README lists every run tried while recording, including one that passed on the first attempt and one sketch run where vision misread the arrows.

## Results

The eval set is 12 synthetic hand-drawn sketches with ground-truth specs (4 easy, 5 medium, 3 hard), generated by `eval/make_sketches.py`. Full tables: [`eval/results/summary.md`](eval/results/summary.md), [`eval/results/human_corrected.md`](eval/results/human_corrected.md), [`eval/results/vision_compare.md`](eval/results/vision_compare.md) and [`docs/BUILDLOG.md`](docs/BUILDLOG.md).

| Measure | Result |
|---|---|
| Simulation pass with no repair (1 attempt) | 11/12 (92%) |
| Simulation pass with self-repair (up to 4 attempts) | 12/12 (100%) |
| End-to-end correct without the confirm step | 5/12 (42%): easy 3/4, medium 2/5, hard 0/3 |
| End-to-end correct after correcting the spec | 12/12 (100%) |
| Edits needed to correct the 12 specs | 32 in total, 2.7 per sketch on average, 5 sketches need none |
| Code model alone, ground-truth spec, 12 × 3 runs | 33/36 (92%) without repair, 36/36 (100%) with repair |
| Same pipeline with `qwen2.5vl:7b` for vision | 2/12 end-to-end correct |

"Simulation pass" means the Verilog passes the testbench built from the spec the model read. "End-to-end correct" means the final Verilog also passes the testbench built from the ground-truth spec.

The repair loop fixed every coding error it saw. Every remaining end-to-end failure was a reading error: an arrow followed backwards, a label on the wrong arrow, or an arrow that was not drawn. The Verilog then correctly implemented the wrong spec. The confirm step exists for these cases.

The edit counts are computed, not measured with people. `eval/human_corrected.py` finds the fewest confirm-screen edits that turn each vision spec into its ground truth (compared by behaviour, not text), then runs the corrected spec through the same build. A real person might click more, or miss an error.

### Vision model comparison

Same prompts and code, 12 sketches:

| Model | Valid spec | States match | Behaviour equivalent | Transition F1 | s / image |
|---|---|---|---|---|---|
| qwen2.5vl:3b | 11/12 | 10/12 | 0/12 | 0.37 | 16.6 |
| qwen2.5vl:7b | 12/12 | 12/12 | 2/12 | 0.64 | 20.1 |
| qwen3-vl:8b-instruct (default) | 12/12 | 12/12 | 5/12 | 0.69 | 30.0 |

### Hand-drawn-style stress test (6 extra images)

These 6 images are AI-generated hand-drawn-style stress-test photos made with Gemini Nano Banana 3. They add pen strokes, lighting, shadows and tilted framing that the 12 matplotlib sketches don't have. They are not phone photos of real paper. One local run on 2026-12-10 with `qwen3-vl:8b-instruct`, `qwen2.5-coder:7b` and Icarus Verilog; the 12-sketch results above were not re-run. Full report: [`eval/results/handdrawn_style_eval.md`](eval/results/handdrawn_style_eval.md).

| Measure | Result |
|---|---|
| Spec matches ground truth | 4/6 (`01_traffic`, `03_counter`, `05_vending`, `06_traffic_messy`) |
| Simulation pass against the spec the model read | 6/6, all on the first attempt, no self-repair |
| End-to-end correct, auto-generated ground-truth testbench | 5/6 |
| End-to-end correct, counting a directed test on `04_lock` | 4/6 |
| Average time per image | 39.59 s (reading 31.19 s, build 8.40 s) |

- `06_traffic_messy` is a tilted notebook page with shadows and doodles around the diagram. Every state, arrow and output was read correctly and the design passed all 31 ground-truth checks. One run on 6 images is not enough to say messy drawings work in general.
- `02_seq101`: `S0` was read as `SO` and two arrows were missed. The design passed its own testbench and failed 10 of 41 ground-truth checks.
- `04_lock` passed the auto-generated ground-truth testbench (46 checks) and was still wrong. The model read the `GOT1 → LOCKED` label `a` as `b`. A directed Icarus test with inputs `a,a,b,a` gives `unlock=1` where it should be 0. The generated testbench only checks outputs, and `LOCKED` and `GOT1` both output 0, so it missed the wrong internal state.

## Limitations and failure cases

- A pass proves the code matches the spec, not that the spec matches your drawing. The testbench comes from the spec. If nobody fixes a misread arrow on the confirm screen, the code and the test agree with each other and are both wrong.
- Arrows are the weak point. States and output values were read correctly on all 12 sketches; arrow direction and which label belongs to which arrow were not.
- All eval images are synthetic: the 12 sketches are drawn with matplotlib, and the 6 hand-drawn-style photos are AI-generated. No real phone photos of paper sketches have been evaluated end to end yet (`eval/sketches/real/` is the place for them).
- The auto-generated ground-truth testbench only compares outputs. It can miss a wrong internal state when both states give the same output on that cycle, as on `04_lock` above.
- Failure cases from the eval:
  1. Arrows reversed (`01_traffic_light`, easy), shown above.
  2. A label on the wrong arrow plus an invented arrow (`03_seq_101`, medium). The design passed its own testbench, but the board lit `z` after `0,1` instead of `1,0,1`. It took 6 edits to correct.
  3. Low contrast, rotation, no reset mark (`12_updown_gray`, hard). Every `up=0` label was read as `up`, and 1 of 7 arrows was right. It took 7 edits.
  4. A coding error the repair loop fixed (`11_combo_lock`), shown above.
- Scope: synchronous Moore machines and small counters. Mealy diagrams are treated as Moore. No datapaths, multiple clocks or memories. At most 10 input bits in total.
- Live mode needs a GPU with about 8 GB of VRAM. One run uses the GPU at a time and a second run waits. A run waiting for confirmation does not hold the GPU.
- In the live demo, the traffic light and 101 detector are hand-written samples. The traffic-light sample shows the confirm step with one arrow reversed. The combo lock is the real recording described above. Each run screen is labelled with its source.

## How it was tested

- `python -m backend.scripts.selftest`: for all 12 ground-truth specs, reference RTL passes the generated testbench and a deliberately broken RTL is caught. It found a real bug (an extra clock edge after reset) that was then fixed.
- `eval/run_eval.py` runs the 12-sketch eval in four modes: with and without repair, from the vision spec and from the ground-truth spec. This separates reading errors from coding errors.
- `eval/human_corrected.py` computes the confirm-step result above.
- `eval/compare_vision.py` measures vision model speed and accuracy.
- `python -m unittest discover -s backend/tests` runs 34 backend tests: the confirm step (pause, resume, 422/409/410, timeout, cancel, restart recovery) and the hardening rules below.
- `shared/fixtures/real_repair/verify.py` replays the recorded repair through real iverilog, offline.
- Frontend: `npm test` (diagram layout, board model, spec editing, URL flags, run facts; the board model is checked against a recorded backend response), `npm run typecheck`, `npm run lint`. The demo flow and the live confirm step, including a backend restart mid-confirm, were driven in Chrome with Playwright.

## Security

The backend compiles and simulates Verilog written by a model, so it treats that code as untrusted. Before any `design.v` is written, `backend/rtl_guard.py` rejects `` `include `` and `` `define ``, system tasks that touch host files, run commands or read plusargs, and directives hidden in comments. A rejection counts as a compile failure and goes into the repair loop. The API limits active runs, upload size and board input sizes, cleans up old runs, and keeps internal errors in the server log. The limits are set with server-side environment variables (see `backend/.env.example`).

This is a deny list, not a sandbox. There is no OS-level isolation of files, memory or network. Keep the backend on localhost. Details: [`docs/backend-hardening.md`](docs/backend-hardening.md).

## Run it locally

### Demo mode (no GPU, no backend)

```sh
cd frontend
npm install
npm run dev
# open http://localhost:5173/?mock=1
```

Or build a static demo site with `VITE_MOCK=1 npm run build`. This is what the GitHub Pages demo runs.

### Live mode (Windows, GPU with about 8 GB VRAM)

You need Python 3.11+, Node.js, [Ollama](https://ollama.com) and [Icarus Verilog](https://bleyer.org/icarus/) with `iverilog` and `vvp` on PATH.

```powershell
# Python backend
py -3.13 -m venv backend\.venv        # or any Python >= 3.11
backend\.venv\Scripts\python -m pip install -r backend\requirements.txt

# Local models (one-time, about 11 GB download)
ollama pull qwen3-vl:8b-instruct
ollama pull qwen2.5-coder:7b

# Optional config: model names, IVERILOG_BIN (empty = search PATH), limits, CONFIRM_TIMEOUT_S
copy backend\.env.example backend\.env

# Start the API (localhost only)
backend\.venv\Scripts\python -m uvicorn backend.app:app --port 8000
# health check: http://localhost:8000/api/health
```

In another terminal:

```sh
cd frontend
npm install
npm run dev          # http://localhost:5173, proxies /api to http://localhost:8000
```

Then pick "Live backend" in the sidebar.

Point the proxy elsewhere with `VITE_API_TARGET=http://host:port`, or call a different origin with `VITE_API_BASE`. Don't run the eval while you demo: both take the GPU lock, so a live run waits for the current eval step.

### URL flags and keys

- `?example=traffic_light`, `?example=combo_lock` or `?example=seq_101` starts an example (Back and reload keep you on it).
- `?run=<run_id>` reopens a run the backend has, including one waiting for confirmation (live mode).
- `?autoconfirm=1` skips the confirm step. `?speed=4` replays the demo faster (0.25 to 8). `?theme=dark|light` forces a theme.
- Board keys: `1` to `4` press BTN0 to BTN3, `R` resets, `P` pauses the clock. On a phone, large buttons sit under the board.

More detail: [`backend/README.md`](backend/README.md) (API, eval, offline checks) and [`docs/SPEC.md`](docs/SPEC.md) (architecture and API contract).

## Stack and credits

| Layer | What we used |
|---|---|
| Models | Qwen3-VL 8B Instruct (vision) and Qwen2.5-Coder 7B (code), open weights from the Qwen team, served by [Ollama](https://ollama.com) |
| Simulation | [Icarus Verilog](https://github.com/steveicarus/iverilog) |
| Backend | Python, FastAPI, Pydantic, sse-starlette, httpx, Pillow |
| Frontend | React 18, Vite, TypeScript, [WaveDrom](https://wavedrom.com), jsdiff, Vitest, ESLint |
| Fonts | IBM Plex Sans and IBM Plex Mono (Google Fonts) |
| Eval sketches | matplotlib and numpy (12 sketches); Gemini Nano Banana 3 (6 hand-drawn-style stress-test photos) |
| Hosting | GitHub Pages (demo build only) |

No external datasets were used. The 12 eval sketches, the 6 hand-drawn-style stress-test photos and their ground truth were generated for this project.

## Built during the event vs. pre-existing

AI OpenBuild ran from 2026-11-05 to 2026-12-10. The first commit in this repo is from 2026-12-07.

Written during the event: all code and docs in this repo. That covers the pipeline and repair loop, the prompts, the spec schema and auto-fix rules, the confirm step (backend pause and resume, editable diagram), the testbench and board wrapper generators, the RTL guard and API limits, the board simulation cache and GPU lock, the eval harness and the 12 sketches, the web UI with the virtual board, and the GitHub Pages demo.

Pre-existing and used as-is: Ollama, the Qwen model weights (plus `qwen2.5vl:3b` and `qwen2.5vl:7b` for comparison), Icarus Verilog, React, Vite, WaveDrom, FastAPI and the other libraries above, and the IBM Plex fonts.

AI assistance: the project was built with Claude Code and Codex agents, orchestrated in Orca. They did planning, backend, frontend, design review, testing, deployment and video work.

## Team

Shang Yi Hsieh ([@ShangYi7](https://github.com/ShangYi7)), solo. Every role, working with the AI agents listed above.

## License

[MIT](LICENSE)
