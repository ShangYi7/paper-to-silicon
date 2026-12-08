# 真實首輪失敗與模型自我修復錄製

2026-12-08 在本機錄製，採用 `gt-combo-lock-2`：首輪模擬失敗，第二輪由模型修復後通過。沒有手改生成的 RTL、`top.v`、注入錯誤或套用手寫成功版本。

## 來源與錄製邊界

- 草圖：`eval/sketches/synthetic/11_combo_lock.png`，為 synthetic sketch，並非手機實拍。
- **實際採用規格**：`eval/sketches/synthetic/11_combo_lock.json`。`spec.json` 是該規格經既有程式解析、補上板子接線的版本。
- vision：`qwen3-vl:8b-instruct`；coder：`qwen2.5-coder:7b`。coder temperature 0.2、context 8192；vision context 6144；最多 4 attempts。實際設定及模型呼叫時間見 `provenance.json`、`health.json`、`raw/*/llm_calls.json`。
- 使用現有 FastAPI app 的 `TestClient`，走真實 ASGI 路由、Ollama HTTP、iverilog/vvp。沒有啟動 TCP FastAPI 伺服器，也沒有停止或更換既有服務。Icarus Verilog 為 `12.0 (devel) (s20150603-1539-g2693dd32b)`。
- 所有模型執行皆取得現有 `backend.gpulock.gpu_lock()`。錄製器把鎖路徑指向原始專案的 `G:\code\Hackathons\paper-to-silicon\backend\.gpu.lock`，避免不同工作樹各鎖各的；僅共用執行期鎖，未修改原始專案程式。

完整挑選過程全部保留，沒有把第一次抽樣成功隱藏掉：

| 執行 | 輸入來源 | attempts | 結果 |
| --- | --- | --- | --- |
| `edea36fcf563` | 草圖 → vision → coder | 2 | 通過辨識規格的測試，但規格不符合真值，因此不採用 |
| `gt-combo-lock-1` | 真值規格 → coder | 1 | 首輪即通過，因此不符合此次要錄的修復情境 |
| `gt-combo-lock-2` | 真值規格 → coder | 2 | 首輪真實失敗，第二輪修復成功，採用 |

三次執行總計 5 attempts；選定 fixture 本身共 2 attempts。完整 vision 執行錯讀了箭頭，例如把 `LOCKED` 在 `key=00` 的保持狀態讀成進入 `ALARM`。所以這份 fixture 證明的是 **ground-truth spec → code → simulation → repair → board**，不能當作草圖辨識成功的證據。既有 pipeline 即使使用 `spec_override` 也會發出 `stage: vision`，該事件在選定 fixture 中不代表實際呼叫 vision；選定 run 的 `vision_seconds` 為 0。

## 失敗與修復

首輪模型把五個狀態放進 2-bit 的 `state`／`next_state`，並將 `OPEN` 和 `ALARM` 都編成 `2'b11`。進入警報時因此錯誤解鎖。第一個錯誤為：

```text
FAIL step 3: in state K2 with inputs key=2'b10 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=1, err=0
FAIL 13 of 58 checks mismatched
```

現有 repair prompt 接收真實模擬錯誤與程式碼後，模型將暫存器改成 3-bit，五個狀態分別編成 `000`、`001`、`010`、`011`、`100`。只改了狀態常數與暫存器宣告這兩行，第二輪得到 `PASS all 58 checks`。兩次 coder 呼叫分別約 8.96 與 9.88 秒，沒有同輪重問；全程約 19.27 秒。

`events.json`／`events.sse` 與既有 fixtures 使用同一份事件契約；`spec.json`、`vcd.json`、`board_request.json`、`board_response.json`、`top.v` 也維持既有格式。首次錄製的 board request 使用 `btn_trace`，原件保留於 `raw/gt-combo-lock-2/board_request.json`；頂層改用等價的 `btn_events` 以支援既有前端，並已重新呼叫 board API 核對輸出一致。同一 cycle 的兩個按鍵代表 2-bit 的 `key=11`。板子 response 未改寫數值，保留後端原有的 `compiled`、`sim_ms` 附加欄位；目前錄製器會直接送出 `btn_events`。

`raw/` 保留三次執行的 events、summary、規格、testbench、原始模型回覆、每輪 RTL 與 VCD。生成的 `top.v` 原封不動保留；不收錄可重新編譯的 `.vvp`。`validation.json` 是離線重驗結果，不冒充原始錄製日誌。

## 重現

在專案根目錄，以 Python 3.11 以上及 `backend/requirements.txt` 的後端套件執行；需要既有 Ollama 模型與 iverilog/vvp。以下使用本工作區的 `.venv`：

```powershell
# 重新錄製：output 必須尚未存在；不會覆蓋這份 fixture。
.\.venv\Scripts\python.exe shared/fixtures/real_repair/record.py --output backend/runs/new-real-repair --gpu-lock 'G:\code\Hackathons\paper-to-silicon\backend\.gpu.lock'

# 離線重驗目前保存的錄製，不呼叫 Ollama。
.\.venv\Scripts\python.exe shared/fixtures/real_repair/verify.py

cd frontend
npm ci
npm run typecheck
npm run lint
npm test
```

模型採樣不保證每次重跑都產生相同錯誤；錄製器最多另試 6 次真值規格流程，找不到符合條件的 run 會直接失敗並保留原始證據。`provenance.json` 記錄錄製當時的原始 commit；檢查固定 fixture 的 `verify.py` 不需要重現相同模型抽樣。

## 已驗證與限制

- 用真實 iverilog 重播兩輪，首輪仍失敗、第二輪仍通過。
- 最終 RTL 另跑真值 testbench 的種子 7、99、2026，全部通過；板子另覆蓋全部 5 狀態 × 4 輸入，41 cycles 逐拍符合獨立列出的真值狀態表，包括解鎖、兩條警報路徑、保持與清除警報。
- FastAPI 既有事件回放、VCD、`top.v`、board 路由均可載入保留資料；board 的 24 拍錄製輸出與重跑一致。
- 前端既有 `attemptHeadline`、`checkCounts`、`changedLines`、`simulateSpec` 可直接消費這份 fixture，測試包含首輪 45/58、第二輪 58/58 與逐拍板子結果。
- 前端 typecheck、lint、16 個測試通過；後端 selftest 的 12 個規格全數通過。沒有修改後端邏輯、UI 選單或內建範例入口，尚未把這份 fixture 接成可點選範例，也未驗證瀏覽器畫面、TCP 串流、實體 FPGA 或部署。
- FastAPI TestClient 印出 httpx 棄用警告，但執行成功。`npm ci` 回報既有依賴 15 項弱點；本次沒有更動套件或 lockfile。
