# Human-corrected eval

- Run at: 2026-12-08 12:56
- Vision model: `qwen3-vl:8b-instruct` · Coder model: `qwen2.5-coder:7b` · max attempts: 4
- `min edits` = fewest clicks on the confirm screen that turn the vision spec into the ground truth (flip an arrow, edit a condition, add/delete an arrow, rename/add/delete a state, set reset, change a port or an output value). Compared by behaviour, not by text (`x == 1'b0` and `!x` are the same condition).
- `after` = the corrected spec goes through the same build as the UI (coder + repair loop), then the final Verilog is checked against the ground-truth testbench.

| | no confirm step (repair) | after human correction |
|---|---|---|
| end-to-end correct | 5/12 (42%) | 12/12 (100%) |
| specs needing no edit | | 5/12 |
| total edits / mean per sketch | | 32 / 2.7 |
| corrected spec equivalent to ground truth | | 12/12 (100%) |

| image | difficulty | min edits | kinds | e2e before | e2e after | attempts after |
|---|---|---|---|---|---|---|
| synthetic_01_traffic_light | easy | 3 | flip:3 | False | True | 1 |
| synthetic_02_toggle | easy | 0 |  | True | True | 1 |
| synthetic_03_seq_101 | medium | 6 | add_edge:3 del_edge:3 | False | True | 1 |
| synthetic_04_mod4_counter | easy | 0 |  | True | True | 1 |
| synthetic_05_vending | medium | 0 |  | True | True | 1 |
| synthetic_06_door | medium | 4 | add_edge:1 del_edge:2 flip:1 | False | True | 1 |
| synthetic_07_edge_detect | easy | 0 |  | True | True | 1 |
| synthetic_08_washer | medium | 0 |  | True | True | 1 |
| synthetic_09_ones_detector | medium | 2 | add_edge:1 del_edge:1 | False | True | 1 |
| synthetic_10_game_ctrl | hard | 5 | add_edge:2 cond:2 del_edge:1 | False | True | 1 |
| synthetic_11_combo_lock | hard | 5 | add_edge:1 cond:1 del_edge:3 | False | True | 2 |
| synthetic_12_updown_gray | hard | 7 | add_edge:5 cond:1 del_edge:1 | False | True | 1 |

## Edit lists

- **synthetic_01_traffic_light**: flip arrow GREEN -> RED; flip arrow RED -> YELLOW; flip arrow YELLOW -> GREEN
- **synthetic_02_toggle**: no edits
- **synthetic_03_seq_101**: add arrow S101 -> S10; add arrow S101 -> S1; add arrow S1 -> S10; delete arrow S0 -> S10; delete arrow S1 -> S0; delete arrow S101 -> S0
- **synthetic_04_mod4_counter**: no edits
- **synthetic_05_vending**: no edits
- **synthetic_06_door**: add arrow OPENING -> OPENED; delete arrow CLOSED -> OPENING; delete arrow OPENED -> OPENING; flip arrow OPENING -> CLOSED
- **synthetic_07_edge_detect**: no edits
- **synthetic_08_washer**: no edits
- **synthetic_09_ones_detector**: add arrow B -> A; delete arrow A -> C
- **synthetic_10_game_ctrl**: add arrow PLAY -> OVER; add arrow IDLE -> PLAY; delete arrow IDLE -> WIN; edit condition on PLAY -> PAUSE; edit condition on PLAY -> WIN
- **synthetic_11_combo_lock**: add arrow OPEN -> LOCKED; delete arrow ALARM -> K2; edit condition on K2 -> ALARM; delete arrow LOCKED -> ALARM; delete arrow OPEN -> K2
- **synthetic_12_updown_gray**: add arrow G3 -> G1; add arrow G2 -> G3; add arrow G2 -> G0; add arrow G1 -> G3; add arrow G0 -> G2; edit condition on G1 -> G0; delete arrow G2 -> G1
