# Eval summary

- Run at: 2026-12-07 23:49
- Vision model: `qwen2.5vl:7b` · Coder model: `qwen2.5-coder:7b` · max attempts: 4
- Images: 12

`sim_pass` = Verilog passes the testbench generated from the *vision* spec (what the UI shows as PASS).  
`e2e_pass` = final Verilog also passes the testbench generated from the *ground-truth* spec (actually correct).  
`repair_gtspec` skips vision and feeds the ground-truth spec, to separate *reading* errors from *coding* errors.

| mode | sim_pass | e2e_pass | avg attempts (passed) | avg total time (s) |
|---|---|---|---|---|
| baseline | 8/12 (67%) | 2/12 (17%) | 1.00 | 37.5 |
| repair | 8/12 (67%) | 2/12 (17%) | 1.12 | 37.6 |
| repair_gtspec | 12/12 (100%) | 12/12 (100%) | 1.08 | 7.7 |

## Vision quality (per image)

- valid spec JSON: 8/12 (67%)  (retried once on invalid JSON: 7)
- state set matches ground truth: 7/8 (88%)
- behaviourally equivalent to ground truth: 2/8 (25%)
- mean transition F1: 0.49

| difficulty | n | spec equivalent | e2e pass (repair) |
|---|---|---|---|
| easy | 4 | 2/4 (50%) | 2/4 (50%) |
| hard | 3 | 0/2 (0%) | 0/3 (0%) |
| medium | 5 | 0/2 (0%) | 0/5 (0%) |

## Failure stages (final outcome per run)

| mode | stage | count |
|---|---|---|
| baseline | spec_mismatch | 6 |
| baseline | vision | 4 |
| repair | spec_mismatch | 6 |
| repair | vision | 4 |

## Per image

| image | diff | mode | vision ok | spec equiv | sim pass | e2e | attempts | failure |
|---|---|---|---|---|---|---|---|---|
| synthetic_01_traffic_light | easy | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_01_traffic_light | easy | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_01_traffic_light | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_02_toggle | easy | baseline | True | True | True | True | 1 | :  |
| synthetic_02_toggle | easy | repair | True | True | True | True | 1 | :  |
| synthetic_02_toggle | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_03_seq_101 | medium | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_03_seq_101 | medium | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_03_seq_101 | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_04_mod4_counter | easy | baseline | True | True | True | True | 1 | :  |
| synthetic_04_mod4_counter | easy | repair | True | True | True | True | 1 | :  |
| synthetic_04_mod4_counter | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_05_vending | medium | baseline | False |  | False | False | 0 | vision: vision model returned an invalid spec twice: spec: Value error, bad cond 'reset' |
| synthetic_05_vending | medium | repair | False |  | False | False | 0 | vision: vision model returned an invalid spec twice: spec: Value error, bad cond 'reset' |
| synthetic_05_vending | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_06_door | medium | baseline | False |  | False | False | 0 | vision: vision model returned an invalid spec twice: spec: Value error, bad cond 'close' |
| synthetic_06_door | medium | repair | False |  | False | False | 0 | vision: vision model returned an invalid spec twice: spec: Value error, bad cond 'close' |
| synthetic_06_door | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_07_edge_detect | easy | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_07_edge_detect | easy | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_07_edge_detect | easy | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_08_washer | medium | baseline | False |  | False | False | 0 | vision: vision model returned an invalid spec twice: spec: Value error, bad cond 'done'  |
| synthetic_08_washer | medium | repair | False |  | False | False | 0 | vision: vision model returned an invalid spec twice: spec: Value error, bad cond 'done'  |
| synthetic_08_washer | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_09_ones_detector | medium | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_09_ones_detector | medium | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_09_ones_detector | medium | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_10_game_ctrl | hard | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_10_game_ctrl | hard | repair | True | False | True | False | 2 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_10_game_ctrl | hard | repair_gtspec | n/a |  | True | True | 1 | :  |
| synthetic_11_combo_lock | hard | baseline | False |  | False | False | 0 | vision: vision model returned an invalid spec twice: unterminated JSON object in model o |
| synthetic_11_combo_lock | hard | repair | False |  | False | False | 0 | vision: vision model returned an invalid spec twice: unterminated JSON object in model o |
| synthetic_11_combo_lock | hard | repair_gtspec | n/a |  | True | True | 2 | :  |
| synthetic_12_updown_gray | hard | baseline | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_12_updown_gray | hard | repair | True | False | True | False | 1 | spec_mismatch: design matches the vision spec but not the ground truth |
| synthetic_12_updown_gray | hard | repair_gtspec | n/a |  | True | True | 1 | :  |
