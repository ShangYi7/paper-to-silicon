# Eval summary

- Run at: 2026-12-08 00:56
- Vision model: `qwen2.5vl:7b` · Coder model: `qwen2.5-coder:7b` · max attempts: 4
- Images: 12

`sim_pass` = Verilog passes the testbench generated from the *vision* spec (what the UI shows as PASS).  
`e2e_pass` = final Verilog also passes the testbench generated from the *ground-truth* spec (actually correct).  
`*_gtspec` modes skip vision and feed the ground-truth spec, to separate *reading* errors from *coding* errors (coder-only baseline vs repair).

| mode | sim_pass | e2e_pass | avg attempts (passed) | avg total time (s) |
|---|---|---|---|---|
| baseline | 11/12 (92%) | 2/12 (17%) | 1.00 | 28.1 |
| repair | 12/12 (100%) | 2/12 (17%) | 1.08 | 28.2 |
| baseline_gtspec | 34/36 (94%) | 34/36 (94%) | 1.00 | 6.7 |
| repair_gtspec | 36/36 (100%) | 36/36 (100%) | 1.08 | 7.4 |

## Vision quality (per image)

- valid spec JSON: 12/12 (100%)  (retried once on invalid JSON: 1)
- state set matches ground truth: 12/12 (100%)
- behaviourally equivalent to ground truth: 2/12 (17%)
- mean transition F1: 0.50

| difficulty | n | spec equivalent | e2e pass (repair) |
|---|---|---|---|
| easy | 4 | 2/4 (50%) | 2/4 (50%) |
| hard | 3 | 0/3 (0%) | 0/3 (0%) |
| medium | 5 | 0/5 (0%) | 0/5 (0%) |

## Failure stages (final outcome per run)

| mode | stage | count |
|---|---|---|
| baseline | sim | 1 |
| baseline | spec_mismatch | 9 |
| repair | spec_mismatch | 10 |
| baseline_gtspec | sim | 2 |

## Per image

| image | diff | mode | vision ok | spec equiv | sim pass | e2e | attempts | failure |
|---|---|---|---|---|---|---|---|---|
| synthetic_01_traffic_light | easy | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_01_traffic_light | easy | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_01_traffic_light | easy | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_01_traffic_light | easy | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_01_traffic_light | easy | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_01_traffic_light | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_01_traffic_light | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_01_traffic_light | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_02_toggle | easy | baseline | True | True | True | True | 1 | :  |
| synthetic_02_toggle | easy | repair | True | True | True | True | 1 | :  |
| synthetic_02_toggle | easy | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_02_toggle | easy | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_02_toggle | easy | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_02_toggle | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_02_toggle | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_02_toggle | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_03_seq_101 | medium | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_03_seq_101 | medium | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_03_seq_101 | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_03_seq_101 | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_03_seq_101 | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_03_seq_101 | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_03_seq_101 | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_03_seq_101 | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_04_mod4_counter | easy | baseline | True | True | True | True | 1 | :  |
| synthetic_04_mod4_counter | easy | repair | True | True | True | True | 1 | :  |
| synthetic_04_mod4_counter | easy | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_04_mod4_counter | easy | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_04_mod4_counter | easy | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_04_mod4_counter | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_04_mod4_counter | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_04_mod4_counter | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_05_vending | medium | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_05_vending | medium | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_05_vending | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_05_vending | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_05_vending | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_05_vending | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_05_vending | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_05_vending | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_06_door | medium | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_06_door | medium | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_06_door | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_06_door | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_06_door | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_06_door | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_06_door | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_06_door | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_07_edge_detect | easy | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_07_edge_detect | easy | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_07_edge_detect | easy | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_07_edge_detect | easy | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_07_edge_detect | easy | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_07_edge_detect | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_07_edge_detect | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_07_edge_detect | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_08_washer | medium | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_08_washer | medium | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_08_washer | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_08_washer | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_08_washer | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_08_washer | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_08_washer | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_08_washer | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_09_ones_detector | medium | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_09_ones_detector | medium | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_09_ones_detector | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_09_ones_detector | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_09_ones_detector | medium | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_09_ones_detector | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_09_ones_detector | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_09_ones_detector | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_10_game_ctrl | hard | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_10_game_ctrl | hard | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_10_game_ctrl | hard | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_10_game_ctrl | hard | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_10_game_ctrl | hard | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_10_game_ctrl | hard | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_10_game_ctrl | hard | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_10_game_ctrl | hard | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_11_combo_lock | hard | baseline | True | False | False | False | 1 | sim: FAIL step 23: in state K2 with inputs key=2'b11 expected next state OPEN (unlock |
| synthetic_11_combo_lock | hard | repair | True | False | True | False | 2 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_11_combo_lock | hard | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_11_combo_lock | hard | baseline_gtspec | n/a |  | False | False | 1 | sim: FAIL step 3: in state K2 with inputs key=2'b10 expected next state ALARM (unlock |
| synthetic_11_combo_lock | hard | baseline_gtspec | n/a |  | False | False | 1 | sim: FAIL step 3: in state K2 with inputs key=2'b10 expected next state ALARM (unlock |
| synthetic_11_combo_lock | hard | repair_gtspec | n/a |  | True | True | 2 | :  |
| synthetic_11_combo_lock | hard | repair_gtspec | n/a |  | True | True | 2 | :  |
| synthetic_11_combo_lock | hard | repair_gtspec | n/a |  | True | True | 2 | :  |
| synthetic_12_updown_gray | hard | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_12_updown_gray | hard | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_12_updown_gray | hard | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_12_updown_gray | hard | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_12_updown_gray | hard | baseline_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_12_updown_gray | hard | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_12_updown_gray | hard | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_12_updown_gray | hard | repair_gtspec | n/a |  | True | True | 1 | :  |
