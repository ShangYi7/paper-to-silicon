# Build log

## 2026-12-07
- Project started. Idea chosen: hand-drawn FSM sketch → Verilog → iverilog self-repair loop → virtual board.
- Constraint: no FPGA board, no paid API → local Ollama models (Qwen2.5-VL 7B, Qwen2.5-Coder 7B) on RTX 3060 Ti 8 GB; virtual board in the browser.

## 2026-12-07 — backend + eval (backend worker)

**Setup**
- Ollama 0.40.21 installed via `winget install --id Ollama.Ollama -e --silent` (note: from Git Bash `winget`
  isn't on PATH; call `%LOCALAPPDATA%\Microsoft\WindowsApps\winget.exe` from PowerShell).
- Python 3.13 venv in `backend/.venv` (the machine has no `python` on PATH; used `%LOCALAPPDATA%\Programs\Python\Python313`).
- Models: `qwen2.5-coder:7b` (4.7 GB, Q4_K_M) and `qwen2.5vl:7b` (6.0 GB). ~5 MB/s download.

**Design choices**
- Only `design.v` is AI-generated. `tb.v` is generated deterministically from the DesignSpec (`backend/tbgen.py`):
  a golden model walks every transition, every "hold" case and 24 random steps, and checks all outputs
  after each clock edge. Each FAIL line says *which state, which inputs, which expected state/outputs, what we got*
  — this is the most useful thing to give the repair prompt. A 7B model writing its own testbench would make
  FAILs ambiguous (bad design or bad test?).
- Board wrapper `top.v` is a template: inputs → `btn[i]`, outputs → `led[hi:lo]` or `hex0/hex1` (≤4-bit outputs
  go through a 0–F decoder). Invalid / overlapping `board_map` entries from the vision model are auto-reassigned.
- Repair prompt gets: the first ~25 lines of the compile log or FAIL lines, a rule-based one-line hint
  (undeclared signal, X outputs, non-`reg` output…), previous code, and the readable transition/output tables.
- Vision: JSON mode (`format: json`), temperature 0.1, image downscaled to 1024 px, `keep_alive=0` so the
  coder can use the VRAM. Invalid JSON / schema errors → one retry with the pydantic error text (per SPEC).
- Spec normalization is lenient: `go=1`/`AND`/`else` labels, unsized binary output values like `100`,
  state names sanitized to UPPER identifiers, `else`/unconditional transitions sorted last (first-match priority).
- Bug found by the offline selftest: the testbench waited for an extra negedge after reset release, which
  inserted one silent clock edge with all inputs = 0. It was invisible for FSMs that hold on zero inputs and
  broke `updown_gray` (moves on `!up`). Fixed in both `tb.v` and the board testbench.

**Early results**
- `python -m backend.scripts.selftest`: template reference RTL passes the generated tb for all 12 ground-truth
  specs; a deliberately broken RTL is caught for all 12.
- Coder alone (ground-truth spec, no vision): 3/3 first-try passes on traffic_light, seq_101, combo_lock.
- Repair stage on the known-buggy fixture design (YELLOW→GREEN instead of RED): fixed in 1 call (~6 s);
  a compile error (`next_stat` typo) also fixed in 1 call.
