[English](README.md) | 繁體中文

# Paper → Silicon

拍下一張手繪的狀態機，確認 AI 讀到的內容，就能拿到通過模擬的 Verilog。接著在瀏覽器裡的虛擬開發板上按按鈕試試看。兩個模型都透過 Ollama 在一張 8 GB 的消費級顯示卡上本機執行，不用付費 API，也不需要 FPGA 開發板。

- 線上 Demo（重播錄好的執行過程，不需要 GPU）：https://shangyi7.github.io/paper-to-silicon/
- Demo 影片：https://youtu.be/uy0nHVM-JHM
- 授權：MIT（[LICENSE](LICENSE)）

> 後端會在你的電腦上用模擬器跑 AI 產生的 Verilog。請只在本機執行，絕對不要暴露到網路上。詳見[安全性](#安全性)。

![修復完成後的執行畫面](docs/screenshots/05-done-full.png)

## 給誰用

在紙上畫狀態機的數位邏輯課學生和自造者。現在要把草圖變成硬體，得自己手寫 Verilog 和 Testbench、一個個修編譯錯誤，還要有一塊開發板才能實際試。Paper → Silicon 只要一張手機拍的草圖照片，剩下的交給它。每個步驟都會留在畫面上，讓你可以自己檢查。

## 運作方式

```mermaid
flowchart LR
    A[手繪 FSM<br/>的照片] --> B[視覺模型<br/>qwen3-vl:8b-instruct]
    B --> C[DesignSpec JSON]
    C --> D{你對照照片<br/>檢查 spec}
    D -->|反轉箭頭、<br/>修改標籤| D
    D -->|確認無誤，開始建置<br/>Looks right, build it| E[程式碼模型<br/>qwen2.5-coder:7b<br/>撰寫 design.v]
    D --> F[Testbench 產生器<br/>確定性 Python]
    E --> G[iverilog + vvp]
    F --> G
    G -->|編譯錯誤或 FAIL| H[錯誤訊息與程式碼<br/>送回程式碼模型<br/>最多 4 次嘗試]
    H --> G
    G -->|PASS| I[虛擬開發板<br/>與波形]
```

1. 讀草圖。視覺模型先用純文字把圖抄寫一遍，再寫出 `DesignSpec`：狀態、輸入、輸出、轉移，以及每個狀態的輸出值。常見的小失誤（像是 `go=1` 這種標籤、輸出和某個輸入同名）由規則式修正處理，修了什麼會列在 spec 備註裡。
2. 確認 spec。在寫任何程式碼之前，執行流程會先暫停。你的照片旁邊就是模型讀到內容的可編輯圖。點箭頭可以反轉方向，點標籤可以改條件，也能新增或刪除箭頭、重新命名狀態、指定 reset 狀態。打字時就會標出未知的訊號和重複的名稱。確認沒問題後按「確認無誤，開始建置」（Looks right, build it）。
3. 寫 Verilog。程式碼模型只寫 `design.v`，其他什麼都不寫。
4. 測試。Python 產生器（`backend/tbgen.py`）依照確認過的 spec 建出 Testbench。黃金模型（golden model）會走過每一條轉移、每一種維持原狀態的情況，再加上 24 個隨機步驟，每個時脈邊緣之後都檢查所有輸出。失敗訊息會寫出當時的狀態、輸入、預期的下一個狀態與輸出，以及設計實際產生的結果。
5. 修復。遇到編譯錯誤或檢查失敗時，錯誤訊息、一條規則式提示和上一版程式碼會一起送回程式碼模型，最多嘗試 4 次。如果模型回傳一模一樣的程式碼，就提高 temperature 再要一次。
6. 在開發板上試。一個範本會把設計包進一塊通用開發板，上面有 8 顆 LED、兩位數七段顯示器、4 顆按鈕和 reset。按下按鈕時，瀏覽器內依 spec 建的模型會立刻顯示結果，後端的 RTL 模擬大約 30 到 60 ms 後再確認一次；第一次需要先編譯，大約 0.5 s。

在 RTX 3060 Ti 8 GB 上，完整跑一次大約 45 到 70 s（不含確認步驟的暫停時間）。視覺模型含載入約 22 s，程式碼模型每次嘗試約 9 s，模擬約 3 s。

## AI 負責哪些事

| 步驟 | 由誰完成 |
|---|---|
| 照片 → spec | `qwen3-vl:8b-instruct`，透過 Ollama，JSON mode，temperature 0.1 |
| spec → `design.v`，以及每次修復 | `qwen2.5-coder:7b`，透過 Ollama |
| 檢查與修正 spec | 你，在確認畫面上 |
| Testbench、開發板包裝、spec 自動修正規則 | 確定性的 Python，沒有 AI |
| 模擬 | Icarus Verilog（`iverilog -g2012` + `vvp`） |

只有 `design.v` 是模型寫的。如果 Testbench 也交給 7B 模型寫，測試失敗時就分不清是設計錯還是測試錯。改用產生出來的 Testbench，只要失敗，就一定是設計和 spec 對不上。

### 例 1：視覺模型把箭頭讀反了

草圖 `eval/sketches/synthetic/01_traffic_light.png`。圖上畫的是 RED →go→ GREEN →ped→ YELLOW → RED。模型的狀態、輸出和標籤都讀對了，卻把每條箭頭都反過來讀，從箭頭尖讀回尾端：RED → YELLOW、YELLOW →ped→ GREEN、GREEN →go→ RED。在確認畫面上反轉三次就修好了（[編輯清單](eval/results/human_corrected.md#edit-lists)）。

### 例 2：程式碼模型先失敗，再自己修好

這是 [`shared/fixtures/real_repair/`](shared/fixtures/real_repair/) 裡的真實錄製，題目是密碼鎖（`eval/sketches/synthetic/11_combo_lock.png`）。這次執行從正確的 spec 開始，所以呈現的是寫程式和修復的步驟，不是讀草圖。

輸入的 spec（節錄）：

```json
{
  "states": ["LOCKED", "K1", "K2", "OPEN", "ALARM"],
  "inputs": [{"name": "key", "width": 2}],
  "outputs": [{"name": "unlock", "width": 1}, {"name": "err", "width": 1}],
  "transitions": [
    {"from": "LOCKED", "to": "K1", "cond": "key == 2'b10"},
    {"from": "K1", "to": "K2", "cond": "key == 2'b01"},
    {"from": "K2", "to": "OPEN", "cond": "key == 2'b11"},
    {"from": "K2", "to": "ALARM", "cond": "key == 2'b10"}
  ]
}
```

第 1 次嘗試把五個狀態塞進 2-bit 暫存器，結果 `OPEN` 和 `ALARM` 拿到同一個編碼，本來該觸發警報的時候鎖卻開了：

```text
FAIL step 3: in state K2 with inputs key=2'b10 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=1, err=0
FAIL 13 of 58 checks mismatched
```

這段輸出被送回程式碼模型。第 2 次嘗試改了兩行，58 項檢查全部通過：

```diff
-    localparam LOCKED = 2'b00, K1 = 2'b01, K2 = 2'b10, OPEN = 2'b11, ALARM = 2'b11;
-    reg [1:0] state, next_state;
+    localparam LOCKED = 3'b000, K1 = 3'b001, K2 = 3'b010, OPEN = 3'b011, ALARM = 3'b100;
+    reg [2:0] state, next_state;
```

fixture 的 README 列出了錄製時試過的每一次執行，包括一次第一次就通過的，以及一次從草圖開始、視覺模型讀錯箭頭的。

## 結果

評測集是 12 張合成的手繪草圖，各附正確答案（ground truth）spec（簡單 4 張、中等 5 張、困難 3 張），由 `eval/make_sketches.py` 產生。完整表格見 [`eval/results/summary.md`](eval/results/summary.md)、[`eval/results/human_corrected.md`](eval/results/human_corrected.md)、[`eval/results/vision_compare.md`](eval/results/vision_compare.md) 和 [`docs/BUILDLOG.md`](docs/BUILDLOG.md)。

| 指標 | 結果 |
|---|---|
| 不修復即通過模擬（1 次嘗試） | 11/12（92%） |
| 自我修復後通過模擬（最多 4 次嘗試） | 12/12（100%） |
| 不經確認步驟的端到端正確率 | 5/12（42%）：簡單 3/4、中等 2/5、困難 0/3 |
| 修正 spec 後的端到端正確率 | 12/12（100%） |
| 修正 12 份 spec 所需的編輯次數 | 共 32 次，平均每張 2.7 次，其中 5 張完全不用改 |
| 只測程式碼模型，用正確答案 spec，12 × 3 次 | 不修復 33/36（92%），修復後 36/36（100%） |
| 同一套流程，視覺模型改用 `qwen2.5vl:7b` | 端到端正確 2/12 |

「通過模擬」指 Verilog 通過依模型讀到的 spec 建出的 Testbench。「端到端正確」指最後的 Verilog 也通過依正確答案 spec 建出的 Testbench。

修復迴圈遇到的程式碼錯誤全都修好了。剩下的端到端失敗，全部都是讀圖錯誤：箭頭讀反、標籤放錯箭頭，或是多出一條圖上沒畫的箭頭。這時 Verilog 正確實作了錯的 spec。確認步驟就是為了這些情況而設的。

編輯次數是算出來的，不是找真人實測的。`eval/human_corrected.py` 會找出把每份視覺模型 spec 變成正確答案所需的最少確認畫面編輯（比較的是行為，不是文字），再把修正後的 spec 跑一遍同樣的建置流程。真人實際操作可能會多點幾下，也可能漏掉錯誤。

### 視覺模型比較

同樣的 prompt 和程式碼，12 張草圖：

| 模型 | 有效 spec | 狀態相符 | 行為等價 | 轉移 F1 | 秒 / 張 |
|---|---|---|---|---|---|
| qwen2.5vl:3b | 11/12 | 10/12 | 0/12 | 0.37 | 16.6 |
| qwen2.5vl:7b | 12/12 | 12/12 | 2/12 | 0.64 | 20.1 |
| qwen3-vl:8b-instruct（預設） | 12/12 | 12/12 | 5/12 | 0.69 | 30.0 |

### 手繪風格壓力測試（額外 6 張）

這 6 張是用 Gemini Nano Banana 3 生成的手繪風格壓力測試照片，補上 12 張 matplotlib 草圖沒有的筆跡、光線、陰影和歪斜構圖。它們不是用手機拍真的紙本。2026-12-10 在本機跑了一次，使用 `qwen3-vl:8b-instruct`、`qwen2.5-coder:7b` 和 Icarus Verilog；上面 12 張的結果沒有重跑。完整報告見 [`eval/results/handdrawn_style_eval.md`](eval/results/handdrawn_style_eval.md)。

| 指標 | 結果 |
|---|---|
| spec 和正確答案相符 | 4/6（`01_traffic`、`03_counter`、`05_vending`、`06_traffic_messy`） |
| 通過依模型讀到的 spec 建出的模擬 | 6/6，全部第 1 次就過，沒有用到自我修復 |
| 端到端正確，自動產生的正確答案 Testbench | 5/6 |
| 端到端正確，加計 `04_lock` 的定向測試 | 4/6 |
| 每張平均耗時 | 39.59 秒（讀圖 31.19 秒、建置 8.40 秒） |

- `06_traffic_messy` 是一頁歪斜的筆記本，狀態圖周圍有陰影和塗鴉。狀態、箭頭和輸出全部讀對，設計也通過全部 31 項正確答案檢查。不過只有 6 張圖、跑一次，不能就此說潦草的圖都沒問題。
- `02_seq101`：`S0` 被讀成 `SO`，還漏了兩條箭頭。設計通過了自己的 Testbench，正確答案檢查則是 41 項錯 10 項。
- `04_lock` 通過了自動產生的正確答案 Testbench（46 項檢查），其實還是錯的。模型把 `GOT1 → LOCKED` 的標籤 `a` 讀成 `b`。用 Icarus 跑定向測試，輸入 `a,a,b,a` 會得到 `unlock=1`，正確應該是 0。自動產生的 Testbench 只檢查輸出，而 `LOCKED` 和 `GOT1` 的輸出都是 0，所以沒抓到內部狀態走錯。

## 限制與失敗案例

- 通過只代表程式碼符合 spec，不代表 spec 符合你畫的圖。Testbench 是從 spec 來的。如果沒人在確認畫面上修正讀錯的箭頭，程式碼和測試會彼此一致，但兩個都是錯的。
- 箭頭是弱點。12 張草圖的狀態和輸出值全部讀對了，箭頭方向和標籤屬於哪條箭頭則沒有。
- 所有評測圖片都是合成的：12 張草圖用 matplotlib 畫，6 張手繪風格照片由 AI 生成。還沒有對真正用手機拍的紙本草圖做過端到端驗證（`eval/sketches/real/` 就是預留給它們的位置）。
- 自動產生的正確答案 Testbench 只比對輸出。兩個狀態在同一拍輸出相同時，內部狀態走錯它可能抓不到，像上面的 `04_lock`。
- 評測中的失敗案例：
  1. 箭頭讀反（`01_traffic_light`，簡單），如上所示。
  2. 標籤放錯箭頭，外加一條憑空多出的箭頭（`03_seq_101`，中等）。設計通過了自己的 Testbench，但開發板在 `0,1` 之後就亮起 `z`，而不是 `1,0,1`。修正需要 6 次編輯。
  3. 對比低、圖片旋轉、沒有 reset 標記（`12_updown_gray`，困難）。每個 `up=0` 標籤都被讀成 `up`，7 條箭頭只對 1 條。修正需要 7 次編輯。
  4. 修復迴圈修好的程式碼錯誤（`11_combo_lock`），如上所示。
- 範圍：同步 Moore 機和小型計數器。Mealy 圖會被當成 Moore 處理。不支援 datapath、多時脈或記憶體。輸入總共最多 10 bits。
- Live 模式需要約 8 GB VRAM 的 GPU。同一時間只有一次執行能用 GPU，第二次執行會排隊等待。等待確認中的執行不會占用 GPU。
- 線上 Demo 裡，紅綠燈和 101 偵測器是手寫的範例。紅綠燈範例用來展示確認步驟，其中有一條箭頭是反的。密碼鎖則是上面介紹的真實錄製。每個執行畫面都標有它的來源。

## 測試方式

- `python -m backend.scripts.selftest`：對 12 份正確答案 spec，參考 RTL 都通過產生的 Testbench，而故意寫壞的 RTL 都會被抓到。它找到過一個真正的 bug（reset 之後多了一個時脈邊緣），之後已經修掉。
- `eval/run_eval.py` 用四種模式跑 12 張草圖的評測：有修復與無修復，從視覺模型 spec 開始與從正確答案 spec 開始。這樣能把讀圖錯誤和程式碼錯誤分開。
- `eval/human_corrected.py` 算出上面確認步驟的結果。
- `eval/compare_vision.py` 量測視覺模型的速度和準確度。
- `python -m unittest discover -s backend/tests` 跑 34 個後端測試：確認步驟（暫停、繼續、422/409/410、逾時、取消、重啟後復原）以及下面的強化規則。
- `shared/fixtures/real_repair/verify.py` 離線用真正的 iverilog 重播錄下的修復過程。
- 前端：`npm test`（圖的版面配置、開發板模型、spec 編輯、URL 參數、執行資訊；開發板模型會拿錄下的後端回應來比對）、`npm run typecheck`、`npm run lint`。Demo 流程和 live 確認步驟（包括確認到一半時重啟後端）都在 Chrome 裡用 Playwright 實際操作過。

## 安全性

後端會編譯並模擬模型寫的 Verilog，所以把這些程式碼當成不可信任的來源。在寫入任何 `design.v` 之前，`backend/rtl_guard.py` 會擋掉 `` `include `` 和 `` `define ``、會碰到主機檔案、執行指令或讀取 plusargs 的系統任務，以及藏在註解裡的指令。被擋下的程式碼算作編譯失敗，進入修復迴圈。API 會限制同時進行的執行數、上傳大小和開發板輸入大小，清理舊的執行紀錄，並把內部錯誤只留在伺服器日誌裡。這些上限用伺服器端環境變數設定（見 `backend/.env.example`）。

這是黑名單，不是沙箱。檔案、記憶體和網路都沒有 OS 層級的隔離。請讓後端只跑在 localhost。細節見 [`docs/backend-hardening.md`](docs/backend-hardening.md)。

## 在本機執行

### Demo 模式（不需要 GPU，也不需要後端）

```sh
cd frontend
npm install
npm run dev
# open http://localhost:5173/?mock=1
```

也可以用 `VITE_MOCK=1 npm run build` 建出靜態 Demo 網站，GitHub Pages 上的 Demo 跑的就是這個。

### Live 模式（Windows，約 8 GB VRAM 的 GPU）

需要 Python 3.11 以上、Node.js、[Ollama](https://ollama.com)，以及 [Icarus Verilog](https://bleyer.org/icarus/)，並確認 `iverilog` 和 `vvp` 都在 PATH 上。

```powershell
# Python backend
py -3.13 -m venv backend\.venv        # or any Python >= 3.11
backend\.venv\Scripts\python -m pip install -r backend\requirements.txt

# Local models (one-time, about 11 GB download)
ollama pull qwen3-vl:8b-instruct
ollama pull qwen2.5-coder:7b

# Optional config: model names, IVERILOG_BIN (empty = search PATH), limits, CONFIRM_TIMEOUT_S
copy backend\.env.example backend\.env

# Start the API (localhost only)
backend\.venv\Scripts\python -m uvicorn backend.app:app --port 8000
# health check: http://localhost:8000/api/health
```

另開一個終端機：

```sh
cd frontend
npm install
npm run dev          # http://localhost:5173, proxies /api to http://localhost:8000
```

然後在側邊欄選「本機後端」（Live backend）。

要把 proxy 指到別的地方，設定 `VITE_API_TARGET=http://host:port`；要呼叫不同的 origin，用 `VITE_API_BASE`。Demo 時不要同時跑評測：兩者都會搶 GPU 鎖，live 執行得等目前的評測步驟跑完。

### URL 參數與快捷鍵

- `?example=traffic_light`、`?example=combo_lock` 或 `?example=seq_101` 直接開始一個範例（按上一頁或重新整理都會停在該範例）。
- `?run=<run_id>` 重新開啟後端上已有的執行，包括正在等待確認的那種（live 模式）。
- `?autoconfirm=1` 跳過確認步驟。`?speed=4` 讓 Demo 重播加速（0.25 到 8）。`?theme=dark|light` 強制指定主題。
- 開發板快捷鍵：`1` 到 `4` 對應 BTN0 到 BTN3，`R` 重置，`P` 暫停時脈。在手機上，開發板下方有大按鈕可以按。

更多細節：[`backend/README.md`](backend/README.md)（API、評測、離線檢查）和 [`docs/SPEC.md`](docs/SPEC.md)（架構與 API 規格）。

## 技術棧與致謝

| 層級 | 使用的工具 |
|---|---|
| 模型 | Qwen3-VL 8B Instruct（視覺）與 Qwen2.5-Coder 7B（程式碼），Qwen 團隊的開放權重，由 [Ollama](https://ollama.com) 提供服務 |
| 模擬 | [Icarus Verilog](https://github.com/steveicarus/iverilog) |
| 後端 | Python、FastAPI、Pydantic、sse-starlette、httpx、Pillow |
| 前端 | React 18、Vite、TypeScript、[WaveDrom](https://wavedrom.com)、jsdiff、Vitest、ESLint |
| 字型 | IBM Plex Sans 與 IBM Plex Mono（Google Fonts） |
| 評測草圖 | matplotlib 與 numpy（12 張草圖）；Gemini Nano Banana 3（6 張手繪風格壓力測試照片） |
| 託管 | GitHub Pages（只放 Demo 建置） |

沒有使用任何外部資料集。12 張評測草圖、6 張手繪風格壓力測試照片和它們的正確答案，都是為這個專案產生的。

## 活動期間開發 vs. 既有成果

AI OpenBuild 的活動期間是 2026-11-05 到 2026-12-10。這個 repo 的第一個 commit 是 2026-12-07。

活動期間寫的：這個 repo 裡所有的程式碼和文件。包括流程與修復迴圈、prompt、spec 結構與自動修正規則、確認步驟（後端暫停與繼續、可編輯的圖）、Testbench 與開發板包裝產生器、RTL 防護與 API 限制、開發板模擬快取與 GPU 鎖、評測工具與 12 張草圖、含虛擬開發板的網頁介面，以及 GitHub Pages Demo。

既有成果、直接拿來用的：Ollama、Qwen 模型權重（另外還有用來比較的 `qwen2.5vl:3b` 和 `qwen2.5vl:7b`）、Icarus Verilog、React、Vite、WaveDrom、FastAPI 和上面列的其他函式庫，以及 IBM Plex 字型。

AI 協助：這個專案是用 Claude Code 和 Codex agents 開發的，在 Orca 裡協調調度。它們負責規劃、後端、前端、設計審查、測試、部署和影片製作。

## 團隊

Shang Yi Hsieh（[@ShangYi7](https://github.com/ShangYi7)），一人團隊。所有角色都是本人搭配上面提到的 AI agents 完成。

## 授權

[MIT](LICENSE)
