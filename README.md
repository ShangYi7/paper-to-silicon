# Paper → Silicon

警告：後端會執行 AI 產生的程式，只能在本機執行，不可公開暴露。

Hand-drawn FSM sketch → structured spec → Verilog → iverilog simulation with a self-repair
loop → animated on a virtual dev board in the browser. See `docs/SPEC.md` for the architecture.

Before any code is written, the run stops and shows what the vision model read next to your photo. You fix
misread arrows or labels on an editable diagram (click an arrow to flip it, click a label to change its
condition), then press **Looks right, build it**. In the eval, this step took the end-to-end pass rate
from 5/12 to 12/12 with 2.7 edits per sketch on average (`eval/results/human_corrected.md`).

## Frontend

Vite + React + TypeScript, in `frontend/`.

```sh
cd frontend
npm install
npm run dev          # http://localhost:5173, proxies /api to http://localhost:8000
```

- **Demo mode (no backend, no GPU):** open `http://localhost:5173/?mock=1`, or build with
  `VITE_MOCK=1 npm run build` so the static site always replays fixtures. Each run screen says what it
  is: **Combo lock** is a real recording of the code model failing and then repairing itself, starting from
  the correct spec (`shared/fixtures/real_repair/`). **Traffic light** and **101 detector** are
  hand-written samples; the traffic light shows the confirm step with one arrow read backwards.
- **Live mode:** start the backend (`uvicorn backend.app:app --port 8000` from the repo root), then use
  the dev server without `?mock`. Point the proxy elsewhere with `VITE_API_TARGET=http://host:port`,
  or call a different origin directly with `VITE_API_BASE`.
- **Handy URL flags:** `?example=traffic_light`, `?example=combo_lock` or `?example=seq_101` starts an
  example right away (Back and reload keep you on it), `?run=<run_id>` re-opens a run the backend already
  has, including one still waiting for confirmation (live mode), `?autoconfirm=1` skips the confirm step,
  `?speed=4` replays the demo faster (0.25 to 8), `?theme=dark|light` forces a theme. Bad values show a
  notice.
- **Board keys:** `1` to `4` press BTN0 to BTN3, `R` resets, `P` pauses the clock. On a phone, a row of large
  buttons sits under the board. Presses show at once from an in-browser model of the spec; the backend's
  RTL result confirms them a moment later (see "Frontend notes" in `docs/SPEC.md`).
- **Checks:** `npm test` runs the unit tests (diagram layout, board model, run facts, spec editing, URL
  flags), `npx tsc -b` type-checks, `npm run lint` runs ESLint.

## Backend checks

From the repo root: `python -m unittest backend.tests.test_confirm` covers the confirm step (pause,
resume, 422/409/410, timeout, cancel, restart recovery). `python eval/human_corrected.py` recomputes the
minimum edit counts and the end-to-end result after correction (needs Ollama and iverilog).
`CONFIRM_TIMEOUT_S` in `backend/.env` sets how long a run waits (default 30 min).
- `npm run build` type-checks and writes a static site to `frontend/dist/`.

Screenshots are in `docs/screenshots/` (round-1 versions in `docs/screenshots/before/`). The design
review behind the current UI is `docs/design-review.md`.
