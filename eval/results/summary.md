# Eval summary

- Run at: 2026-12-07 23:29
- Vision model: `qwen2.5vl:7b` · Coder model: `qwen2.5-coder:7b` · max attempts: 4
- Images: 1

`sim_pass` = Verilog passes the testbench generated from the *vision* spec (what the UI shows as PASS).  
`e2e_pass` = final Verilog also passes the testbench generated from the *ground-truth* spec (actually correct).  
`repair_gtspec` skips vision and feeds the ground-truth spec, to separate *reading* errors from *coding* errors.

| mode | sim_pass | e2e_pass | avg attempts (passed) | avg total time (s) |
|---|---|---|---|---|
| repair_gtspec | 1/1 (100%) | 1/1 (100%) | 2.00 | 19.7 |

## Failure stages (final outcome per run)

| mode | stage | count |
|---|---|---|

## Per image

| image | diff | mode | vision ok | spec equiv | sim pass | e2e | attempts | failure |
|---|---|---|---|---|---|---|---|---|
| synthetic_11_combo_lock | hard | repair_gtspec | n/a |  | True | True | 2 | :  |
