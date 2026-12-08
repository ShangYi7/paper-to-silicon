# Paper → Silicon

Hand-drawn FSM sketch → structured spec → Verilog → iverilog simulation with a self-repair
loop → animated on a virtual dev board in the browser. See `docs/SPEC.md` for the architecture.

## Frontend

Vite + React + TypeScript, in `frontend/`.

```sh
cd frontend
npm install
npm run dev          # http://localhost:5173, proxies /api to http://localhost:8000
```

- **Demo mode (no backend, no GPU):** open `http://localhost:5173/?mock=1`, or build with
  `VITE_MOCK=1 npm run build` so the static site always replays fixtures. The traffic-light example
  replays the backend's recorded run in `shared/fixtures/`; the "101" example is a hand-written fixture.
- **Live mode:** start the backend (`uvicorn backend.app:app --port 8000` from the repo root), then use
  the dev server without `?mock`. Point the proxy elsewhere with `VITE_API_TARGET=http://host:port`,
  or call a different origin directly with `VITE_API_BASE`.
- **Handy URL flags:** `?example=traffic_light` or `?example=seq_101` starts an example right away,
  `?run=<run_id>` re-opens a run the backend already finished (live mode), `?speed=4` replays the demo
  faster, `?theme=dark|light` forces a theme.
- **Board keys:** `1` to `4` press BTN0 to BTN3, `R` resets, `P` pauses the clock. On a phone, a row of large
  buttons sits under the board. Presses show at once from an in-browser model of the spec; the backend's
  RTL result confirms them a moment later (see "Frontend notes" in `docs/SPEC.md`).
- **Checks:** `npm test` runs the unit tests (diagram layout, board model, run facts), `npx tsc -b` type-checks.
- `npm run build` type-checks and writes a static site to `frontend/dist/`.

Screenshots are in `docs/screenshots/` (round-1 versions in `docs/screenshots/before/`). The design
review behind the current UI is `docs/design-review.md`.
