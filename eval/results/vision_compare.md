# Vision model comparison

Run at 2026-12-08 00:56 on the synthetic sketches. Time = wall time of the whole vision step (describe + JSON, incl. model load, since the model is unloaded after each image to leave VRAM for the coder).

| model | valid spec | states match | behaviour equivalent | mean transition F1 | avg s/image | VRAM (GB) |
|---|---|---|---|---|---|---|
| `qwen2.5vl:3b` | 11/12 | 10/12 | 0/12 | 0.30 | 16.7 | 0.0 |
| `qwen3-vl:8b-instruct` | 12/12 | 12/12 | 5/12 | 0.68 | 37.6 | 0.0 |

| image | qwen2.5vl:3b | qwen3-vl:8b-instruct |
|---|---|---|
| synthetic_01_traffic_light | f1=0.0 18s | f1=0.0 30s |
| synthetic_02_toggle | f1=0.5 15s | EQ 23s |
| synthetic_03_seq_101 | f1=0.154 17s | f1=0.429 36s |
| synthetic_04_mod4_counter | f1=0.75 16s | EQ 29s |
| synthetic_05_vending | f1=0.571 16s | EQ 28s |
| synthetic_06_door | f1=0.0 17s | f1=0.444 34s |
| synthetic_07_edge_detect | f1=0.6 16s | EQ 29s |
| synthetic_08_washer | f1=0.571 17s | EQ 31s |
| synthetic_09_ones_detector | f1=0.0 16s | f1=0.75 27s |
| synthetic_10_game_ctrl | invalid 20s | f1=0.667 36s |
| synthetic_11_combo_lock | f1=0.429 18s | f1=0.625 42s |
| synthetic_12_updown_gray | f1=0.0 16s | f1=0.267 107s |
