# Fixtures

Top level = a **real recorded run** of `sketches/synthetic/03_seq_101.png` (vision `qwen3-vl:8b-instruct`, coder `qwen2.5-coder:7b`, iverilog), recorded with `python -m backend.scripts.record_fixture`. Result: passed=True, attempts=1.

`traffic_light_scripted/` = the earlier scripted demo (hand-written Verilog, attempt 1 fails / attempt 2 passes, logs from real iverilog), regenerate with `python -m backend.scripts.make_fixtures`.

**Honest caveat about this run:** the vision step misread the arrows. The spec has `S0 --x=0--> S10`
(not in the drawing) and the `x=0` labels sit on the wrong arrows (transition F1 0.57 against the
ground truth `eval/sketches/synthetic/03_seq_101.json`). The Verilog matches the *vision* spec, so the run
shows PASS, but the board lights `z` after the sequence `0,1` instead of `1,0,1`. This is the
`spec_mismatch` failure mode the eval measures (5/12 sketches end-to-end correct with qwen3-vl:8b-instruct).
It shows the UI why the spec must stay visible and editable. 3 of 3 recordings passed on the first attempt,
so this fixture has no repair step; `traffic_light_scripted/` still has one.
