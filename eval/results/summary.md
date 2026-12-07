# Eval summary

- Run at: 2026-12-08 00:01
- Vision model: `qwen2.5vl:7b` · Coder model: `qwen2.5-coder:7b` · max attempts: 4
- Images: 12

`sim_pass` = Verilog passes the testbench generated from the *vision* spec (what the UI shows as PASS).  
`e2e_pass` = final Verilog also passes the testbench generated from the *ground-truth* spec (actually correct).  
`repair_gtspec` skips vision and feeds the ground-truth spec, to separate *reading* errors from *coding* errors.

| mode | sim_pass | e2e_pass | avg attempts (passed) | avg total time (s) |
|---|---|---|---|---|
| baseline | 10/12 (83%) | 1/12 (8%) | 1.00 | 33.9 |
| repair | 9/12 (75%) | 1/12 (8%) | 1.11 | 39.2 |

## Vision quality (per image)

- valid spec JSON: 11/12 (92%)  (retried once on invalid JSON: 2)
- state set matches ground truth: 11/11 (100%)
- behaviourally equivalent to ground truth: 1/11 (9%)
- mean transition F1: 0.46

| difficulty | n | spec equivalent | e2e pass (repair) |
|---|---|---|---|
| easy | 4 | 1/4 (25%) | 1/4 (25%) |
| hard | 3 | 0/2 (0%) | 0/3 (0%) |
| medium | 5 | 0/5 (0%) | 0/5 (0%) |

## Failure stages (final outcome per run)

| mode | stage | count |
|---|---|---|
| baseline | sim | 1 |
| baseline | spec_mismatch | 9 |
| baseline | vision | 1 |
| repair | sim | 2 |
| repair | spec_mismatch | 8 |
| repair | vision | 1 |

## Per image

| image | diff | mode | vision ok | spec equiv | sim pass | e2e | attempts | failure |
|---|---|---|---|---|---|---|---|---|
| synthetic_01_traffic_light | easy | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_01_traffic_light | easy | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_02_toggle | easy | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_02_toggle | easy | repair | True | False | False | False | 4 | sim: FAIL step 0: after reset expected state ON (led=1'b1), got led=0 |
| synthetic_03_seq_101 | medium | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_03_seq_101 | medium | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_04_mod4_counter | easy | baseline | True | True | True | True | 1 | :  |
| synthetic_04_mod4_counter | easy | repair | True | True | True | True | 1 | :  |
| synthetic_05_vending | medium | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_05_vending | medium | repair | True | False | True | False | 2 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_06_door | medium | baseline | True | False | False | False | 1 | sim: FAIL step 1: in state OPENED with inputs btn_0=0, btn=1 expected next state CLOS |
| synthetic_06_door | medium | repair | True | False | False | False | 4 | sim: FAIL step 1: in state OPENED with inputs btn_0=0, btn=1 expected next state CLOS |
| synthetic_07_edge_detect | easy | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_07_edge_detect | easy | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_08_washer | medium | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_08_washer | medium | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_09_ones_detector | medium | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_09_ones_detector | medium | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_10_game_ctrl | hard | baseline | False |  | False | False | 0 | vision: vision model returned an invalid spec twice: spec: Value error, input and output |
| synthetic_10_game_ctrl | hard | repair | False |  | False | False | 0 | vision: vision model returned an invalid spec twice: spec: Value error, input and output |
| synthetic_11_combo_lock | hard | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_11_combo_lock | hard | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_12_updown_gray | hard | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_12_updown_gray | hard | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
