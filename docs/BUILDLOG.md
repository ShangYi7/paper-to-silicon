# Build log

## 2026-12-08 — 先確認 spec 再寫 code（confirm-spec worker）

- 後端：run 在 vision 之後暫停（`awaiting_confirm`），`POST /api/runs/{id}/spec` 驗證使用者改過的 spec 後接著 build。等待時不佔 GPU 鎖；逾時（`CONFIRM_TIMEOUT_S`，預設 30 分鐘）或取消會送出 `error(stage=confirm)` + `done`，不會卡住。暫停狀態寫在 `pending.json`，後端重啟後還能確認。eval 與 baseline 一律 `auto_confirm`。
- 前端：照片旁的可編輯狀態圖，點箭頭翻轉、點標籤改條件、增刪箭頭、改名、設 reset；即時檢查未知訊號、重複名稱、走不到的狀態。斷線會自動重連（SSE `id` + `last_id`，10 秒 `ping`），草稿存在 sessionStorage。
- 人工修正 eval（`eval/human_corrected.py`，結果在 `eval/results/human_corrected.md`）：用 vision 讀到的 spec 算出變成正確答案的最少點擊次數，再用修正後的 spec 跑同一個 build。編輯次數以行為比對（每條箭頭實際觸發的輸入組合），不是比字串。

| | 沒有確認步驟（repair） | 人工修正後 |
|---|---|---|
| 端到端正確 | 5/12（42%） | 12/12（100%） |
| 不需要修改的 spec | | 5/12 |
| 總編輯數／平均 | | 32／2.7 |
| 修正後 spec 與正確答案等價 | | 12/12 |

| 草圖 | 最少編輯 | 種類 |
|---|---|---|
| traffic_light | 3 | 翻轉 3 |
| seq_101 | 6 | 新增 3、刪除 3 |
| door | 4 | 新增 1、刪除 2、翻轉 1 |
| ones_detector | 2 | 新增 1、刪除 1 |
| game_ctrl | 5 | 新增 2、改條件 2、刪除 1 |
| combo_lock | 5 | 新增 1、改條件 1、刪除 3（修正後第 2 次 attempt 才通過） |
| updown_gray | 7 | 新增 5、改條件 1、刪除 1 |
| toggle、mod4_counter、vending、edge_detect、washer | 0 | |

- 限制：編輯次數是演算法算出的下限，不是真人操作量測；真人可能多點幾下或漏改。12 張都是合成草圖，`eval/sketches/real/` 目前沒有照片。
- 即時驗證：live 後端（RTX 3060 Ti）跑紅綠燈，這次 vision 讀對了，確認後一次通過；確認畫面中途關掉後端，畫面顯示「Reconnecting」，重啟後自動接回並完成。示範版的「讀反箭頭」是手寫範例。
- 線上示範測試回報的修正：每個執行畫面標出資料來源、範例推入瀏覽紀錄、`?speed=` 範圍限制與參數提示、手機板子觸控區 45×50 px、範例圖改 WebP（281 KB → 42 KB）。


## 2026-12-08 — 真實首輪失敗與後續修復 fixture

- 在獨立工作樹以既有 FastAPI TestClient、Ollama HTTP、iverilog/vvp 錄製 `eval/sketches/synthetic/11_combo_lock.png`；vision 為 `qwen3-vl:8b-instruct`，coder 為 `qwen2.5-coder:7b`。未修改後端、生成 RTL 或 wrapper；共用原始專案 GPU 鎖。
- 完整草圖 run `edea36fcf563` 雖於第 2 輪通過，但 vision 把 LOCKED 在 key=00 的保持讀成 ALARM，與真值不等價，因此未採用。改用公開的 `spec_override`，實際規格為 `eval/sketches/synthetic/11_combo_lock.json`：第一次 GT run 首輪通過，第二次 GT run 取得真實的首輪失敗、第二輪成功；三個 run 共 5 attempts，全部原始證據保留於 `shared/fixtures/real_repair/raw/`。
- 選定 run `gt-combo-lock-2` 首輪將 OPEN 與 ALARM 都編成 2'b11，導致應警報時解鎖，58 項檢查失敗 13 項；模型收到真實錯誤後自行把狀態編碼與暫存器改成 3-bit，第二輪 58 項全過，總耗時約 19.27 秒。
- `shared/fixtures/real_repair/` 保存相同契約的 events JSON/SSE、spec、WaveDrom VCD、board request/response、top.v，以及錄製來源與重現工具。固定資料重播、額外三組真值種子、全部 20 組狀態／輸入與 FastAPI 載入路徑通過；前端既有消費函式測試、typecheck、lint、16 tests 及後端 12 規格 selftest 通過。
- 錄製邊界是 GT spec → code/repair，不代表草圖辨識成功；TestClient 不驗證 TCP 串流。未接入 UI 選單，未做瀏覽器、實體硬體、部署驗收。詳細證據見 fixture README 與 validation.json；純測試資料與紀錄，版號不變。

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

## 2026-12-08 — vision iteration, speed, final eval (backend worker)

**Speed (measured, `python -m backend.scripts.timing <image>`, isolated GPU)**
- Full run (vending sketch, qwen3-vl:8b-instruct + qwen2.5-coder:7b, passed on attempt 1): **44.8 s**.
  Vision 22 s (model load 5.5 s, image+prompt 2.1k tokens prefill 1.5 s, describe 91 tokens, JSON 243 tokens at
  ~32 tok/s), coder 8.8 s (load 2.8 s, 260 tokens), iverilog + wrapper check ~3 s, board pre-compile ~0.5 s.
  Each extra repair attempt adds ~5–10 s. With qwen2.5vl:7b the same run is ~47 s (vision faster, ~70 tok/s).
- The 10-minute vision step and the 219 s run seen in live testing overlapped with my eval and a model download
  on the same GPU, so Ollama swapped models between processes on almost every request. Fix: `backend/gpulock.py`,
  a cross-process file lock held for a whole API run and for each eval step. A second run now waits instead of
  thrashing.
- Other speed changes: auto-crop to the ink bounding box + `VISION_MAX_SIDE=896` (fewer image tokens),
  `num_predict` caps (900 describe / 1500 JSON), `VISION_NUM_CTX` 8192 → 6144 (less CPU offload for qwen3-vl,
  JSON step 9.5 s → 7.5 s), vision unloaded after use (`keep_alive=0`), coder kept loaded for the repair loop.
- Board presses: compiled once per run (`backend/board.py`), then `vvp` only: ~0.5 s first call, **30–60 ms**
  after that (2048 cycles in 57 ms). A per-run lock makes warmup + concurrent `/board` calls compile once.

**Vision model choice (`eval/results/vision_compare.md`, 12 synthetic sketches, same prompts and code)**

| model | valid spec | states match | behaviour equivalent | mean transition F1 | s / image |
|---|---|---|---|---|---|
| qwen2.5vl:3b | 11/12 | 10/12 | 0/12 | 0.37 | 16.6 |
| qwen2.5vl:7b (SPEC default) | 12/12 | 12/12 | 2/12 | 0.64 | 20.1 |
| **qwen3-vl:8b-instruct** (new default) | 12/12 | 12/12 | **5/12** | 0.69 | 30.0 |

The 3B is only ~3.5 s faster per image and gets no sketch fully right, so it's not worth it. qwen3-vl:8b-instruct
is ~10 s slower but more than doubles the fully-correct reads, and a run still finishes in ~45–70 s.
`qwen3-vl:8b` (the thinking variant) ignored `think:false` in Ollama 0.40 and spent its whole token budget
thinking, so I used the `-instruct` tag. `VISION_MODEL=qwen2.5vl:7b` in `backend/.env` switches back.

**Prompt iteration (vision is the bottleneck; numbers = e2e correct / valid spec, out of 12)**
- v1 (single JSON call with a concrete traffic-light example): 2 / 8. Copied the example into an unrelated
  sketch (`seq_101` came back as RED/GREEN), forgot to declare inputs (`close`, `done`), used `reset` as a
  condition, produced truncated JSON once.
- v2 (describe-then-JSON: first a plain-text transcription of states/arrows, then JSON; placeholder schema
  instead of a copyable example; rule-based auto-fix of the dict before validation): 1 / 11. Valid specs went
  up, but the model used board pins (`btn[0]`) as signal names.
- v3/v4 (removed `board_map` from the vision task, since the wrapper assigns pins anyway; explicit reset-arrow and
  arrow-head guidance; input/output name-clash rename on retry; `none` label → unconditional): 2 / 12 with
  qwen2.5vl:7b; states and outputs are read 12/12 correctly, arrow topology is what fails.
- final = v4 prompts + qwen3-vl:8b-instruct: **5 / 12**.

**Final eval (`eval/results/summary.md`; vision qwen3-vl:8b-instruct, coder qwen2.5-coder:7b, max 4 attempts)**

| mode | sim pass (vs vision spec) | e2e correct (vs ground truth) | avg attempts (passed) |
|---|---|---|---|
| baseline (1 attempt) | 11/12 (92%) | 5/12 (42%) | 1.00 |
| repair (≤4 attempts) | **12/12 (100%)** | 5/12 (42%) | 1.08 |
| coder only, ground-truth spec, baseline (12×3 runs) | 33/36 (92%) | 33/36 (92%) | 1.00 |
| coder only, ground-truth spec, repair (12×3 runs) | **36/36 (100%)** | 36/36 (100%) | 1.06 |

By difficulty (repair): easy 3/4, medium 2/5, hard 0/3. Every repair-mode failure is `spec_mismatch`: the Verilog
correctly implements a spec the vision model misread. The repair loop fixes every coder error it sees
(baseline → repair: 92% → 100%, both with vision specs and with ground-truth specs).

**Concrete failure cases**
1. *Arrow direction reversed* — `01_traffic_light` (easy). Truth: RED →go→ GREEN →ped→ YELLOW → RED.
   qwen3-vl read the cycle backwards: RED → YELLOW (unconditional), YELLOW →ped→ GREEN, GREEN →go→ RED.
   States, outputs and labels are all right, but each arrow is followed from head to tail.
2. *Label attached to the wrong arrow / invented arrow* — `03_seq_101` (medium, the real fixture). Truth has
   S1 →x=0→ S10 and S10 ⇄ S101. The model added S0 →x=0→ S10 and S1 →x=0→ S0 (not drawn). The design passes
   its own testbench and the board lights `z` after `0,1` instead of `1,0,1`. This is why the UI must show the spec.
3. *Low contrast + rotation + no reset mark* — `12_updown_gray` (hard). Every `up=0` label was read as `up`
   and arrows were doubled in both directions (7 arrows, 1 correct). qwen2.5vl:7b also read `up` as `wp` here,
   and the name-clash rule had to rename an output.
4. *Coder failure the repair loop fixes* — `11_combo_lock` with the ground-truth spec: 5 states declared in a
   2-bit `state` register, so K2 and ALARM alias. The first repair returned byte-identical code. Fixes: a
   rule-based lint hint ("5 states but `state` is only 2 bits wide…") and a re-ask at temperature 0.7 when the
   code repeats. Now passes on attempt 2 in 3/3 runs.

**Known issues / limits**
- Arrow topology from a 7–8B local VL model is the weak point (42% e2e on clean synthetic sketches, 0/3 on the
  hard ones). No real phone photos have been evaluated yet; drop them into `eval/sketches/real/` with a ground-
  truth JSON and re-run `eval/run_eval.py`.
- A PASS in the UI means "Verilog matches the extracted spec", not "matches the drawing". The spec + auto-fix
  notes are in the `spec` event so the user can check them.
- Moore FSMs only (Mealy specs are treated as Moore). At most 10 input bits in total (the testbench enumerates input vectors).

## 2026-12-08：後端本機資安加固

針對 AI RTL 到主機模擬器的信任邊界，在任何 `design.v` 寫入前加入拒絕清單，禁止反引號 include／define 與指定主機檔案／系統 task；拒絕沿用 compile failure 與最多四輪修復，沒有將它宣稱為沙箱。API 增加伺服器控制的 admission、分塊上傳、板子輸入上限、完成 run 的期限／數量清理與連結路徑防護，並將內部錯誤留在 logging。iverilog 預設從 PATH 探測，README 加上不得公開暴露的警語。

完整後端 unittest 34 項通過（既有 14、新增 20），既有 simulator selftest 的 12 組真實 iverilog 測試通過，compileall 與 diff 格式檢查通過；後端沒有設定型別檢查或 lint。一次真實 Ollama run 使用 `eval/sketches/synthetic/02_toggle.json` 真值 spec，明確取得主專案共用 GPU 鎖，未走 vision 或 HTTP confirm-spec；coder `qwen2.5-coder:7b` 第一輪成功，12.8 秒，`PASS all 30 checks`。本機證據在忽略目錄 `backend/runs/hardening-validation/`，完整命令、結果、限制見 `docs/backend-hardening.md`；未進行實體 FPGA、瀏覽器或公開部署驗收。
