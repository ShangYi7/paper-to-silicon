# Paper → Silicon — Architecture Spec

Hand-drawn FSM / circuit sketch → structured spec → Verilog → iverilog simulation with a
self-repair loop → animated on a virtual dev board in the browser. All AI runs locally
(Ollama), no paid service.

Hackathon: AI OpenBuild (Devpost). Deadline: **2026-12-10** (Eastern Time). See `SUBMISSION.md`.

## Scope (keep it small, make it work)

- Supported sketches: **synchronous FSMs** (Moore first, Mealy if time) and simple counters/shifters.
- Not supported (state it as a limitation): arbitrary datapaths, multi-clock, analog, memories.

## Machine

- Windows 11, RTX 3060 Ti 8 GB, 32 GB RAM.
- 安裝 iverilog 與 vvp 並加入 PATH；`IVERILOG_BIN` 預設留空，以 `shutil.which` 探測。也可明確指定兩個工具所在的目錄，缺少工具會回報安裝提示。
- Ollama is NOT installed yet.

## Models (local, via Ollama at http://localhost:11434)

| Role | Default model | Notes |
|---|---|---|
| Vision: image → spec JSON | `qwen2.5vl:7b` | must fit 8 GB VRAM |
| Code: spec → Verilog + testbench, repair | `qwen2.5-coder:7b` | |

Model names live in one config file (`backend/config.py` or `.env`), never hard-coded.
Only one model should be loaded at a time (8 GB VRAM) — use Ollama `keep_alive` sensibly.

## Pipeline

1. **vision**: image → `DesignSpec` JSON (schema below). Validate with pydantic; on invalid JSON retry once with the validation error.
2. **rtl**: `DesignSpec` → `design.v` (module `fsm_core`) + `tb.v` (self-checking testbench derived from the spec's transitions, prints `PASS`/`FAIL ...`).
3. **board wrapper**: deterministic template (NOT AI) `top.v` maps `fsm_core` ports to the board pins using `board_map`.
4. **sim**: `iverilog -g2012` + `vvp`, timeout, capture compile errors, testbench output and a VCD.
5. **repair loop**: on compile error or FAIL, feed error + code back to the coder model; max **4** attempts. Record every attempt (code diff, error, pass/fail) — this is shown in the UI and used for the eval numbers.

Also a **no-repair baseline** mode (1 attempt) so eval can report "baseline X% → with repair Y%".

## DesignSpec schema (shared contract)

```json
{
  "name": "traffic_light",
  "kind": "moore",
  "inputs":  [{"name": "go", "width": 1}],
  "outputs": [{"name": "light", "width": 3}],
  "states":  ["RED", "GREEN", "YELLOW"],
  "reset_state": "RED",
  "transitions": [{"from": "RED", "to": "GREEN", "cond": "go"}],
  "state_outputs": {"RED": {"light": "3'b100"}},
  "board_map": {"go": "btn[0]", "light": "led[2:0]"},
  "notes": "anything the vision model was unsure about"
}
```

## Virtual board (pin contract)

`top(input clk, input rst_n, input [3:0] btn, output [7:0] led, output [6:0] hex0, output [6:0] hex1)`

Generic board drawn in the browser: 8 LEDs, 2 seven-segment digits, 4 push buttons, reset.
Do not copy any vendor's board branding.

## Backend API (FastAPI, Python 3.11+)

- `POST /api/runs` — multipart `image`, optional `mode` (`repair` | `baseline`) → `{run_id}`
- `GET /api/runs/{id}/events` — SSE stream of events:
  - `{"type":"stage","stage":"vision|rtl|sim|repair|done","attempt":1}`
  - `{"type":"spec","spec":DesignSpec}`
  - `{"type":"attempt","attempt":n,"verilog":"...","testbench":"...","compile_log":"...","sim_log":"...","passed":bool}`
  - `{"type":"done","passed":bool,"attempts":n}` / `{"type":"error","message":"..."}`
- `POST /api/runs/{id}/board` — `{"cycles":200,"btn_events":[{"cycle":10,"btn":1}]}` → re-sims `top.v` with that stimulus →
  `{"cycles":200,"led":[...],"hex0":[...],"hex1":[...]}` (one value per cycle)
- `GET /api/runs/{id}/vcd` — WaveDrom-ready JSON of the main testbench signals.

`shared/fixtures/` holds example responses (a full event list + a board response) so the
frontend can be built against a mock before the backend is ready.

## Repo layout

```
backend/    Python: pipeline, API, sim runner
frontend/   Vite + TypeScript UI: upload, live repair timeline, WaveDrom, virtual board
eval/       sketches/ (test images), run_eval.py, results/ (csv + summary.md)
shared/fixtures/
docs/       SPEC.md, SUBMISSION.md, BUILDLOG.md
```

## Build log

Append to `docs/BUILDLOG.md` as you go: prompts/model config, design choices, test results,
failure cases. The submission needs this.

## Backend notes / additive fields (backend worker, 2026-12-07)

All changes below are **additive** — every field in the original contract above is unchanged.

- **Testbench is deterministic, not AI.** `tb.v` is generated from the `DesignSpec` by
  `backend/tbgen.py` (golden model walks every transition, every "hold" case, plus random steps).
  The coder model only writes `design.v`. Reason: 7B models write wrong testbenches, and then a FAIL
  can't tell us whether the design or the test is wrong. The `attempt.testbench` field still carries it.
- **Transition semantics:** the first listed transition whose `cond` is true wins; if none is true the
  FSM holds. `cond` of `"1"`, `""`, `"else"` means always. Outputs not listed in `state_outputs` are 0.
  Reset: `rst_n` active-low (tb holds it low across 2 clock edges, so sync or async both pass).
- `spec` event: extra `"warnings": [string]` (e.g. unreachable state, shadowed transition).
  Vision specs are **repaired, not rejected**, where a rule can do it: undeclared signals in a `cond` become
  1-bit inputs, `a=0`/`k=10` labels become `!a`/`k == 2'b10`, arrows labelled reset/clk and self-loops are
  dropped, missing states/outputs are added. If the spec is still invalid, the exact validation error goes back
  to the vision model once; on that retry an output whose name clashes with an input is renamed `<name>_out`.
  Every fix is listed in `spec.notes` after `auto-fix:`. Only if the retry is still invalid does the run end
  with an `error` event (`stage: "vision"`).
- Only one run uses the GPU at a time (also across processes, e.g. API server vs eval). A second `POST /api/runs`
  waits; its SSE stream stays on `stage: vision` until the first run finishes. Typical isolated run on the
  RTX 3060 Ti: ~45–60 s (vision ~20 s incl. model load, coder ~10 s per attempt incl. load, sim < 3 s).
  `spec.board_map` in the event is the **resolved** mapping actually used by `top.v` (auto-assigned if
  the sketch didn't say).
- `attempt` event: extra `"failure_stage": "compile"|"sim"|"timeout"|null`, `"diff"` (unified diff of
  `design.v` vs previous attempt, `""` for attempt 1), `"duration_s"`.
- `stage` event: the stage for attempt ≥ 2 is `"repair"` (then `"sim"`); `attempt` is 0 for vision.
- `done` event: extra `"run_id"`. `error` event may carry `"stage"`.
- `POST /api/runs/{id}/board`: each `btn_events` item may have optional `"duration"` (cycles held, default 1).
  **Batching / speed:** the board sim is compiled **once per run** and cached (`backend/board.py`); every call
  after that only runs `vvp` with the new stimulus (~30–60 ms for up to 2048 cycles, vs ~0.5–1 s before).
  Send the whole press script in one call: either `btn_events` (any number of events, presses at the same
  cycle are OR-ed, so two buttons at once = two events with the same `cycle`) or the alternative
  `"btn_trace": [int, ...]` = btn[3:0] bitmask per cycle (if present, `btn_events` is ignored).
  `cycles` max 5000. Response has extra fields `"compiled"` (bool, true when this call had to compile) and
  `"sim_ms"`. The backend pre-compiles right after a run finishes; `POST /api/runs/{id}/board/warmup` →
  `{"ready":true,"compiled":bool}` forces it (e.g. when re-opening an old run). The sim is deterministic:
  same script → same result, so the frontend can re-request a longer window with the same events.
  Compilation is guarded by a **per-run lock**: a warmup and `/board` calls that arrive together compile
  once (the others wait and reuse it; tested with 4 concurrent calls → 1 compile).
  A button pressed at cycle `k` is seen by the clock edge at the end of cycle `k`, so outputs change at `k+1`.
  `led[i]` bit i = LED i. `hex0/hex1` are 7-bit segment masks, active-high, bit0=a … bit6=g.
  Outputs of width ≤ 4 mapped to a hex digit go through a 0–F decoder.
- `GET /api/runs/{id}/vcd`: WaveDrom JSON `{"signal":[...], "config":{...}, "head":{...}}`, one sample per
  clock cycle (first 48 cycles). `exp_state` is the expected state from the golden model (names in `data`).
- Extra endpoints: `GET /api/health` (ollama + iverilog status), `GET /api/runs/{id}` (run summary JSON),
  `GET /api/runs/{id}/top.v` (wrapper source, text).
- Fixtures: `shared/fixtures/events.json` (array of events), `events.sse` (same, raw SSE),
  `spec.json`, `vcd.json`, `board_request.json` + `board_response.json`, `top.v`.
  Regenerate with `python -m backend.scripts.make_fixtures` (uses real iverilog).

## Frontend notes (frontend worker, updated 2026-12-08)

No contract changes. The UI reads only the fields above plus the additive backend fields
(`failure_stage`, `duration_s`, `diff`, `warnings`, `stage` on `error`). It assumes the conventions the
backend notes state: a `btn_events` press is a one-cycle pulse (or `duration` cycles), outputs change at
`cycle + 1`, `hex0/hex1` are active-high segment masks with bit0=a … bit6=g.

**How the board stays instant.** A press is drawn at once from an in-browser model of the spec
(`frontend/src/lib/specSim.ts`; a unit test checks it reproduces `shared/fixtures/board_response.json`).
Presses within 200 ms go out as one `POST /board` carrying the whole stimulus list, for a horizon that runs
256 cycles past the current cycle (grown in 256-cycle steps, max 2048). Responses are cached by stimulus,
so replaying or scrubbing never waits. When the backend answers, its values replace the model's and the
pressed events are marked "Confirmed"; if RTL and the model disagree, the first differing cycle is shown.
The current state is inferred by matching `led`/`hex` against `state_outputs` (model state as fallback
only while RTL and model agree).

**Backend proposal (for the backend worker).**
1. *Compile once per run.* Done on `ShangYi7/backend-eval` in c6c1207 (board sim cached per run,
   `POST /api/runs/{id}/board/warmup`). The frontend now calls warmup when the board opens and ignores a
   404, so it works before and after that branch is merged. Please make sure a warmup and the first
   `/board` call that arrive together compile only once (a per-run lock), since the frontend sends both
   right after `done`.
2. *Long requests stay cheap.* The frontend sends up to 2048 cycles with the full stimulus each time; the
   current `cycles <= 5000` limit is enough. No streaming or persistent process is needed now that `vvp`
   runs in tens of milliseconds.
3. *Vision spec rejected instead of repaired.* A live run of the traffic-light example on 2026-12-08
   stopped after 219 s with `vision model returned an invalid spec twice: spec: Value error, input and output
   names must be unique`. A name clash like this could be fixed by rule (rename the output, e.g. `go` →
   `go_out`) or fed back to the vision model with the exact error, the same way the code model gets its
   compiler errors.

## Confirm step (confirm-spec worker, 2026-12-08)

Additive. A run now stops after vision and waits for a person to check the spec before any code is
written. The eval scripts and `mode=baseline` callers can skip the pause with `auto_confirm`.

**Flow.** `vision → awaiting → building → closing → finished`. The server holds neither the GPU file lock
nor the in-process lock while it waits, so another run (or the eval) can use the GPU.

**Request changes.**
- `POST /api/runs` takes an optional form field `auto_confirm` (`true` | `false`, default `false`). With
  `true` the run behaves as before. `eval/run_eval.py` and `pipeline.run_pipeline` always auto-confirm.
- `POST /api/runs/{id}/spec` — body `{"spec": DesignSpec, "edits": int | null}`. The spec is validated
  by `backend/confirm.py` (same rules as the vision step, plus limits: 32 states, 128 transitions,
  names up to 32 characters, conditions up to 200 characters).
  - `200 {"ok": true, "spec": ..., "warnings": [...]}`: the run resumes with this spec.
  - `422 {"detail": {"message", "errors": [{"path", "message"}]}}`: the spec has problems; the run keeps waiting.
  - `409 {"detail": {"message", "status"}}`: the run is not waiting (already building, cancelled, finished).
  - `410 {"detail": {"message", "status": "expired"}}`: the confirm window closed.
  - `edits` is only written to `summary.json` (`user_edits`); it changes nothing.
- `POST /api/runs/{id}/cancel` — a waiting run ends at once; a building run stops before its next attempt
  (a model call already running finishes first). `409` if the run already finished.
- `GET /api/health` adds `confirm_timeout_s`. `GET /api/runs/{id}` adds `status`.

**New events.**
- `{"type":"awaiting_confirm","spec":DesignSpec,"warnings":[...],"deadline":<unix s>,"timeout_s":1800}`.
  The demo build also sends `note` (where the data came from).
- `{"type":"confirmed","edited":bool,"edits":int|null}`, then the usual `spec` event with the confirmed spec.
- Timeout or cancel while waiting: `{"type":"error","stage":"confirm","message":...}` then `done` with
  `passed:false`. The run never stays half-open.
- `ping` (a named event, every 10 s of silence) so the browser can tell a dead connection from a slow model.

**Reconnects and restarts.** Every SSE event has an `id`. `GET /events` resumes after `Last-Event-ID` or
`?last_id=`. While a run waits, its spec and deadline are saved in `runs/<id>/pending.json`; after a
backend restart the first request for that run rebuilds it from that file and it can still be confirmed.
The browser keeps `?run=<id>` in the address bar (live mode) and the edited draft in `sessionStorage`
(`p2s:draft:<id>`), so a reload or a dropped connection does not lose edits.

**Config.** `CONFIRM_TIMEOUT_S` (default 1800) in `backend/.env`.

### 後端本機執行限制（2026-12-08）

後端會執行 AI 產生的程式，只在本機使用，不可公開暴露。AI 的 `design.v` 在寫入前會拒絕反引號 `include`／`define`、主機檔案讀寫、波形檔案、系統命令與 plusargs 的指定 system task；註解插入 directive 與跳脫識別符也會被阻擋。拒絕會記錄為 compile failure，沿用最多四輪 repair；我們產生的 `tb.v`／`top.v` 不套用這個拒絕清單。這不是完整沙箱，沒有提供 OS 層的檔案、記憶體或網路隔離。

伺服器端環境變數控制資源限制：`MAX_ACTIVE_RUNS=8` 包含上傳、排隊、執行與等待確認，滿額回 429；重新啟動後尚未到期的確認 run 也計入。`MAX_UPLOAD_BYTES=20971520` 為上傳大小上限，應用程式每次最多讀取 64 KiB，多讀一個位元組確認超限後回 413，不讀取剩餘內容。FastAPI multipart 解析仍會先將請求放入 UploadFile 的暫存檔，因此這不是 HTTP 傳輸層的大小限制。

板子 API 的 `MAX_BTN_EVENTS=500`、`MAX_BTN_TRACE=5000`、`MAX_BTN_DURATION=5000` 限制清單與 duration，原有 cycles 仍為 1～5000，duration 下限為 1。上述設定只由營運方控制，不接受前端覆寫。

每次 API 請求會清理完成且未使用的 run：`RUN_RETENTION_S=86400`、`MAX_RETAINED_RUNS=100` 分別控制保留秒數與總數，優先移除最舊資料。記憶體 RUNS 與磁碟一起清除；活動 run、尚未到期的確認檔案與 API 正在使用的 run 優先保留，可能暫時超出保留數量。閒置且沒有請求時不執行清理。清理和 API 僅接受本工作區 `backend/runs/` 的直接 run 子目錄，拒絕根目錄或子目錄的符號連結／junction；不支援把 `RUNS_DIR` 指到其他位置。此 admission 與清理機制適用單一 API process，不支援多個 uvicorn worker 共同管理同一 runs 目錄。

內部例外的診斷寫入伺服器 logging，client 只取得固定通用錯誤；正常的輸入驗證訊息仍保留。不要把此限制當作公開部署或實體 FPGA 驗收。

**Frontend.** `frontend/src/screens/ConfirmStep.tsx` shows the photo next to an editable diagram
(`components/EditableDiagram.tsx`): click an arrow to flip it, click a label to edit the condition, add or
delete arrows, rename states, set the reset state, edit ports. A table view replaces the diagram at 13 or
more states. `lib/specEdit.ts` validates live with the same expression grammar as `backend/expr.py`
(unknown signal, duplicate name, unreachable state as a warning). "Looks right, build it" sends the spec.
`?autoconfirm=1` skips the step.

**Demo build.** The mock client inserts `awaiting_confirm` before the recorded `spec` event. The traffic
light shows a misread arrow (GREEN→YELLOW reversed) that the user flips; this is a hand-written sample,
labelled as such. Combo lock is a real recording that starts from the correct spec, so the confirm step
has nothing to fix. Every run screen in the demo shows a source pill ("Real recording (from the correct
spec)" or "Hand-written sample"). If the user changes the spec into a different circuit, the board follows
the edit but the recorded code and waveform do not, and the screen says so.

**URL parameters (demo and dev).** Starting an example pushes `?example=<id>` onto the history, so Back,
Forward and reload return to the same run; "New run" clears it. `?speed=` is clamped to 0.25 to 8; a bad
`?speed=`, `?example=` or `?theme=` shows a small notice instead of being ignored.
