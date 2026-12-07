# Vision model comparison

Run at 2026-12-08 01:09 on the synthetic sketches. Time = wall time of the whole vision step (describe + JSON, incl. model load, since the model is unloaded after each image to leave VRAM for the coder).

| model | valid spec | states match | behaviour equivalent | mean transition F1 | avg s/image |
|---|---|---|---|---|---|
| `qwen2.5vl:3b` | 11/12 | 10/12 | 0/12 | 0.37 | 16.6 |
| `qwen2.5vl:7b` | 12/12 | 12/12 | 2/12 | 0.64 | 20.1 |
| `qwen3-vl:8b-instruct` | 12/12 | 12/12 | 5/12 | 0.69 | 30.0 |

| image | qwen2.5vl:3b | qwen2.5vl:7b | qwen3-vl:8b-instruct |
|---|---|---|---|
| synthetic_01_traffic_light | f1=0.0 15s | f1=1.0 22s | f1=0.0 31s |
| synthetic_02_toggle | f1=0.5 15s | f1=1.0 17s | EQ 22s |
| synthetic_03_seq_101 | f1=0.154 17s | f1=0.462 21s | f1=0.571 32s |
| synthetic_04_mod4_counter | f1=0.75 16s | EQ 18s | EQ 26s |
| synthetic_05_vending | f1=0.571 16s | f1=0.5 19s | EQ 25s |
| synthetic_06_door | f1=0.2 16s | f1=1.0 19s | f1=0.444 30s |
| synthetic_07_edge_detect | f1=0.6 17s | f1=0.6 19s | EQ 26s |
| synthetic_08_washer | f1=0.75 17s | f1=0.6 19s | EQ 28s |
| synthetic_09_ones_detector | f1=0.571 15s | EQ 18s | f1=0.75 25s |
| synthetic_10_game_ctrl | invalid 19s | f1=0.133 21s | f1=0.667 32s |
| synthetic_11_combo_lock | f1=0.286 20s | f1=0.444 23s | f1=0.625 36s |
| synthetic_12_updown_gray | f1=0.0 16s | f1=0.0 24s | f1=0.267 50s |
