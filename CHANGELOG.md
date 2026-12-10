# Changelog

## 更新日期：2026-12-10

### 中英 README 與 Devpost 稿補上 Demo 影片網址

- 現象：Demo 影片已上傳 YouTube，但 README、繁中 README 與 Devpost 提交稿的影片欄位還是 `TODO`，評審點不到影片。
- 技術細節：`README.md`、`README.zh-TW.md` 開頭連結區的 Demo 影片 `TODO` 改成 https://youtu.be/uy0nHVM-JHM；`docs/DEVPOST.md` 的 Links 區 Video 欄位改成同一網址，提交前檢查清單的「影片網址」與「影片兼作 live demo 備援」兩項從 `TODO` 改為已勾選並附上網址。其他正文、數據與連結未改動。
- 驗證：三個檔案不再有影片相關 `TODO`；YouTube oEmbed 未登入查詢回 200，影片可公開存取；修改檔案無本機絕對路徑；`git diff --check` 通過。純文件變更，版號不變；僅本機提交，不推送。
- **修改檔案**：
  - `README.md`
  - `README.zh-TW.md`
  - `docs/DEVPOST.md`
  - `CHANGELOG.md`

### 中英 README 與 Devpost 稿補上手繪風格壓力測試結果，並誠實揭露真值測試盲點

- 現象：6 張手繪風格圖的評測報告已完成，但 README、繁中 README 與 Devpost 提交稿都還沒提到這組結果，評審看不到；限制段落也只寫「全部是合成草圖」，沒有說明這 6 張是 AI 生成照片、也沒揭露自動真值 testbench 只比對輸出的盲點。
- 技術細節：`README.md`、`README.zh-TW.md` 在「Results／結果」新增「手繪風格壓力測試」小節，標明這 6 張是 Gemini Nano Banana 3 生成的手繪風格壓力測試照片、不是手機實拍紙本，列出 spec 符合真值 4／6、讀圖 spec 模擬 6／6（皆 1 次嘗試、0 次自我修正）、原始真值 testbench 5／6、加計 `04_lock` 定向 `a,a,b,a` 測試後端到端 4／6、平均 39.59 秒（讀圖 31.19 秒、建置 8.40 秒），並說明 `06_traffic_messy` 通過 31 項真值檢查、`02_seq101` 41 項錯 10 項、`04_lock` 把 `GOT1 → LOCKED` 的 `a` 讀成 `b`；限制段落改寫合成圖說明、保留「尚未對真實手機拍照的紙本草圖做端到端驗證」，新增「真值 testbench 只比對輸出、可能漏掉當拍輸出相同的內部狀態錯誤」；技術棧與致謝補上 Gemini Nano Banana 3。`docs/DEVPOST.md` 在測試段落補一段同樣數據的摘要與報告相對連結，限制段落同步補上兩點，既有成果段落註明 6 張照片的來源。原本 12 張基準數據與 `eval/results/handdrawn_style_eval.md` 未改動；Demo 影片 TODO 維持原樣。
- 驗證：逐項比對數字與 `eval/results/handdrawn_style_eval.md` 一致；新增的相對連結都指向存在的檔案；修改檔案無本機絕對路徑；`git diff --check` 通過。純文件變更，版號不變；僅本機提交，不推送。
- **修改檔案**：
  - `README.md`
  - `README.zh-TW.md`
  - `docs/DEVPOST.md`
  - `CHANGELOG.md`

### 六張手繪風格圖完成本機 Ollama 評測，揭露序列偵測讀圖錯誤與密碼鎖漏測

- 現象：前次僅完成 Gemini Nano Banana 3 合成手繪風格照片的離線驗證，尚無實際本機推論結果；不能將合成照片當成真人手機實拍。
- 技術細節：以 `qwen3-vl:8b-instruct`、`qwen2.5-coder:7b` 執行 `eval/run_handdrawn_style_eval.py --fresh-vision`。6／6 張產生有效規格並首次通過讀圖規格模擬，皆為 1 次 RTL 嘗試、0 次自我修正；4／6 張規格符合真值，原始真值 testbench 通過 5／6，平均讀圖 31.19 秒、RTL 模型 8.08 秒、建置 8.40 秒、合計 39.59 秒（建置已含 RTL 模型耗時）。`02_seq101.jpg` 真值檢查 10／41 失敗；`04_lock.jpg` 原始 46 項檢查雖通過，定向 `a,a,b,a` 補測仍會錯誤解鎖，納入此證據後僅 4／6 有真值行為支持。`06_traffic_messy.jpg` 本次成功，合計 32.27 秒，未重現困難失敗。
- 驗證：真實本機 Ollama 與 `iverilog`／`vvp` 執行完成；CSV／JSON 保留原始數據，報告另列密碼鎖測試覆蓋缺口。既有基準及結果共 39 個追蹤檔案 SHA-256 比對一致，原本 12 張案例未改；四個新增／修改檔案無本機絕對路徑，文件連結與 `git diff --check` 通過。未驗證瀏覽器、實體 FPGA 或部署，未重跑既有基準，版號不變；僅本機提交，不推送。
- **修改檔案**：
  - `eval/results/handdrawn_style_results.csv`
  - `eval/results/handdrawn_style_results.json`
  - `eval/results/handdrawn_style_eval.md`
  - `CHANGELOG.md`

### 新增 6 張手繪風格狀態機測試集與獨立評測腳本（待本機 Ollama 推論）

- 現象：既有評測集僅涵蓋 12 張程式繪製的 `eval/sketches/synthetic/` 基準圖，缺少針對逼真手繪風格、光照陰影與歪斜構圖的獨立測試案例與隔離評測入口；若直接跑原 `eval/run_eval.py` 也會覆寫既有基準結果。
- 技術細節：建立獨立測試目錄 `eval/cases_handdrawn_style/`，納入 6 張由 Gemini Nano Banana 3 生成的手繪風格狀態機測試圖（屬 AI 生成手繪風格模擬照片，非真人手機實拍，含刻意潦草歪斜的 `06_traffic_messy.jpg`）並依 `DRAWING_GUIDE.md` 撰寫對應 6 份 `DesignSpec` 真值 JSON；`02_seq101.json` 與 `03_counter.json` 依 `DesignSpec` 預設停留語意省略自迴圈，`04_lock.json` 明確記錄同時輸入 `a`、`b` 時依 `DRAWING_GUIDE.md` 順序採推進優先（`GOT1` 先 `b` 後 `a`、`GOT2` 先 `a` 後 `b`）。新增獨立評測腳本 `eval/run_handdrawn_style_eval.py`，將暫存輸出隔離於 `eval/results/work/handdrawn_style/` 並輸出獨立檔案 `eval/results/handdrawn_style_results.{csv,json}`，另提供 `spec_equivalent_single_active` 區分未定義同時輸入，確保不覆寫既有 12 張基準檔與結果。
- 驗證：離線完成 `py_compile` 語法檢查、後端 `unittest` 34 項、`backend.scripts.selftest` 12 組與新增 6 組手繪測試集的讀圖／schema／`generate_testbench`／`generate_top`／真實 `iverilog` + `vvp` 參考 RTL 與故障注入驗證（皆 0 警告通過），並確認無本機絕對路徑殘留。受當前工作區環境代理阻擋 `localhost:11434`（`403: Port 11434 not allowed for HTTP`），本次未執行真實 Ollama 推論亦未產出評測報告，待具本機 Ollama 存取權之環境執行 `backend\.venv\Scripts\python.exe eval\run_handdrawn_style_eval.py --fresh-vision`。僅本機分支提交，未推送，版號不變。
- **修改檔案**：
  - `eval/cases_handdrawn_style/01_traffic.jpg`
  - `eval/cases_handdrawn_style/01_traffic.json`
  - `eval/cases_handdrawn_style/02_seq101.jpg`
  - `eval/cases_handdrawn_style/02_seq101.json`
  - `eval/cases_handdrawn_style/03_counter.jpg`
  - `eval/cases_handdrawn_style/03_counter.json`
  - `eval/cases_handdrawn_style/04_lock.jpg`
  - `eval/cases_handdrawn_style/04_lock.json`
  - `eval/cases_handdrawn_style/05_vending.jpg`
  - `eval/cases_handdrawn_style/05_vending.json`
  - `eval/cases_handdrawn_style/06_traffic_messy.jpg`
  - `eval/cases_handdrawn_style/06_traffic_messy.json`
  - `eval/run_handdrawn_style_eval.py`
  - `CHANGELOG.md`

## 更新日期：2026-12-08

### 繁中讀者可直接閱讀 README，並對照英繁介面的操作名稱

- 現象：根目錄原本只有英文 README；繁中翻譯另在文件分支，操作說明仍只寫英文按鈕名稱，驗證報告的本機絕對路徑也無法供其他讀者使用。
- 技術細節：整合既有繁中介面與 README 分支，新增 `README.zh-TW.md`，並在 `README.md`、`README.zh-TW.md` 頂端提供雙向語言切換連結。對照 `frontend/src/i18n/messages.ts`，將操作步驟與流程圖改為「確認無誤，開始建置」（Looks right, build it），側邊欄改為「本機後端」（Live backend）。將 `docs/verification/i18n/REPORT.md` 的工作樹資訊改為儲存庫描述，16 張截圖改列 repo 相對路徑及可點擊連結，明確保留原 i18n 驗證的歷史範圍，沒有將外部證據改稱為儲存庫檔案。
- 驗證：本次整合的指定指令與路徑、文件連結檢查結果見 `docs/verification/i18n/RELEASE.md`；正式瀏覽器驗收由另派測試員執行，先前 PASS 不代表本次驗收。純整合及文件收尾，版號不變，未推送或部署。
- **修改檔案**：
  - `README.md`
  - `README.zh-TW.md`
  - `docs/verification/i18n/REPORT.md`
  - `docs/verification/i18n/RELEASE.md`
  - `CHANGELOG.md`

### 可在英文與繁體中文之間切換，並保留正在編輯的規格與執行狀態

- 現象：介面只有英文，範例說明、AI 規格確認、箭頭修正、修正時間軸、波形及開發板提示無法切換繁中。
- 技術細節：新增統一 `MessageKey` 字典與獨立語系訂閱，初訪固定英文，EN／繁中按鈕把選擇存入 `p2s-locale`，儲存不可用時仍可切換；同步 html lang 與頁面標題。介面訊息、範例來源、驗證模板、錯誤提示及無障礙標籤以繁中台灣用語呈現，未知後端錯誤不直接當作介面文案。切換不改寫 run、圖片、草稿、按鈕紀錄、Verilog、Testbench 或波形資料；波形只翻譯顯示標題。手機保留語系按鈕空間，沿用既有設計。新增 jsdom 僅供 DOM 行為測試。
- 驗證：前端 typecheck、lint、build 通過，6 個單元測試檔共 50 項通過（新增語系測試 13 項）；真實 Chromium 驗證一般／示範首頁、三種範例、AI 確認、未套用輸入與草稿保留、完成後板子狀態、儲存持久化與遭封鎖 fallback。1440／390／320px 英繁畫面無頁面橫向溢出，保存 16 張對照截圖。一般模式因後端未啟動有健康檢查 500；真實模型、實體硬體與遠端部署未驗證，細節見報告。僅本機提交，未發布，版號維持不變。
- **修改檔案**：
  - `.gitignore`
  - `CHANGELOG.md`
  - `frontend/package.json`
  - `frontend/package-lock.json`
  - `frontend/src/App.tsx`
  - `frontend/src/styles.css`
  - `frontend/src/examples.ts`
  - `frontend/src/i18n/index.ts`
  - `frontend/src/i18n/messages.ts`
  - `frontend/src/i18n/source.ts`
  - `frontend/src/i18n/i18n.test.tsx`
  - `frontend/src/lib/runFacts.ts`
  - `frontend/src/lib/logic.test.ts`
  - `frontend/src/screens/HomeScreen.tsx`
  - `frontend/src/screens/RunScreen.tsx`
  - `frontend/src/screens/ConfirmStep.tsx`
  - `frontend/src/screens/BoardSection.tsx`
  - `frontend/src/components/DevBoard.tsx`
  - `frontend/src/components/DropPanel.tsx`
  - `frontend/src/components/EditableDiagram.tsx`
  - `frontend/src/components/PipelineRail.tsx`
  - `frontend/src/components/RepairTimeline.tsx`
  - `frontend/src/components/StateDiagram.tsx`
  - `frontend/src/components/ThemeToggle.tsx`
  - `frontend/src/components/Waveform.tsx`
  - `docs/verification/i18n/REPORT.md`
  - `docs/verification/i18n/console-errors.txt`
  - `docs/verification/i18n/home-live-1440-en.png`
  - `docs/verification/i18n/home-live-1440-zh-Hant.png`
  - `docs/verification/i18n/home-live-390-en.png`
  - `docs/verification/i18n/home-live-390-zh-Hant.png`
  - `docs/verification/i18n/home-mock-1440-en.png`
  - `docs/verification/i18n/home-mock-1440-zh-Hant.png`
  - `docs/verification/i18n/home-mock-390-en.png`
  - `docs/verification/i18n/home-mock-390-zh-Hant.png`
  - `docs/verification/i18n/confirm-1440-en.png`
  - `docs/verification/i18n/confirm-1440-zh-Hant.png`
  - `docs/verification/i18n/confirm-390-en.png`
  - `docs/verification/i18n/confirm-390-zh-Hant.png`
  - `docs/verification/i18n/done-1440-en.png`
  - `docs/verification/i18n/done-1440-zh-Hant.png`
  - `docs/verification/i18n/done-390-en.png`
  - `docs/verification/i18n/done-390-zh-Hant.png`

### 根目錄 README 改為正式英文說明，新增 Devpost 提交文案

- 現象：根目錄 README 只有前端與後端檢查的零散說明，沒有評審需要的用途、AI 角色、eval 數字、限制、黑客松前後分工與團隊資訊；Devpost 各欄位也沒有可直接貼上的文字。
- 技術解法：重寫 `README.md`，包含線上示範連結、流程圖（mermaid）、兩個真實輸入輸出範例（紅綠燈箭頭讀反、`shared/fixtures/real_repair/` 的失敗後修復 diff）、`eval/results/` 與 `docs/BUILDLOG.md` 的數字、限制與失敗案例、測試方式、資安說明、技術棧與致謝、本機執行步驟（`IVERILOG_BIN` 改為 PATH 探測的現況）。新增 `docs/DEVPOST.md`，依 `docs/SUBMISSION.md` 列出每個欄位的文案與提交前檢查。所有連結與本機路徑已逐一核對；英文經去 AI 味改寫。純文件，版號不變。
- **修改檔案**：
  - `README.md`
  - `docs/DEVPOST.md`
  - `CHANGELOG.md`

### 阻擋 AI 設計檔讀寫主機，限制後端佇列與執行資料

- 現象：AI 產生的 Verilog 可以夾帶主機檔案或系統 task；上傳一次讀完整檔、背景 run 與舊資料沒有上限，內部例外也可能把主機路徑或診斷內容送到前端。
- 技術解法：`rtl_guard.py` 在 pipeline 寫入 `design.v` 前拒絕反引號 include／define、指定主機 task、註解分隔 directive 與跳脫識別符，拒絕作為 compile failure 進入最多四輪 repair；確定產生的 testbench／wrapper 不套用限制。`app.py` 在鎖內保留上傳／排隊／確認／執行名額，滿額回 429；上傳每次最多讀 64 KiB，預設超過 20 MiB 就 413。板子事件、trace 與 duration 預設上限為 500／5000／5000。按請求清理過期或超量的完成資料，保留活動 run、pending 與 API lease；限定本工作區 runs 子目錄，拒絕 symlink／junction，失敗清理不刪既有碰撞目錄。
- 錯誤與設定：內部例外改由 logging 診斷，API／SSE／summary 使用固定通用訊息；輸入驗證保留。`IVERILOG_BIN` 預設空、用 `shutil.which` 探測，保留明確路徑；新增伺服器端資源環境變數與 README 本機限定警語。拒絕清單不是完整沙箱，傳輸層／單 process／清理時機等限制已記錄。
- 驗證：完整 backend unittest 34 項、真實 simulator selftest 12 組、compileall、`git diff --check` 通過；一次真實 Ollama coder run 以 toggle 真值 spec 跳過 vision／HTTP confirm-spec，第一輪成功、12.8 秒、`PASS all 30 checks`。後端未設定型別／lint；未驗收實體 FPGA 或公開部署。詳見 `docs/backend-hardening.md`。
- **修改檔案**：
  - `backend/rtl_guard.py`
  - `backend/app.py`
  - `backend/config.py`
  - `backend/pipeline.py`
  - `backend/sim.py`
  - `backend/.env.example`
  - `backend/tests/test_confirm.py`
  - `backend/tests/test_hardening.py`
  - `README.md`
  - `docs/SPEC.md`
  - `docs/BUILDLOG.md`
  - `docs/backend-hardening.md`
  - `CHANGELOG.md`

### 先確認模型讀到的 spec，再寫 Verilog

- 現象：vision model 讀反一條箭頭時，後面的 code model 會照錯的 spec 寫出「通過 testbench 但電路是錯的」Verilog，使用者沒有機會在花時間 build 之前更正。
- 解法：run 在 vision 之後暫停，畫面在照片旁顯示可編輯的狀態圖；使用者改好後按「Looks right, build it」才寫 code。eval 用人工修正欄位量化效果：端到端正確從 5/12 到 12/12，平均 2.7 次編輯。
- 技術細節：後端拆成 `vision_phase` / `build_phase`，新增 `POST /api/runs/{id}/spec`（422/409/410）、`POST /api/runs/{id}/cancel`、`auto_confirm` 欄位、`awaiting_confirm` / `confirmed` / `ping` 事件、SSE `id` 與 `last_id` 續傳、`pending.json` 重啟復原、`CONFIRM_TIMEOUT_S`；等待時不持有 GPU 鎖，逾時或取消送出 `error` + `done`。前端新增 ConfirmStep、EditableDiagram、specEdit（與 `backend/expr.py` 同一套條件語法的即時檢查）、復原（Ctrl+Z）、sessionStorage 草稿、自動重連 watchdog、StrictMode 下不重複開 run 的 generation guard。示範模式插入確認步驟：紅綠燈為手寫範例（讀反一條箭頭），combo lock 改用真實錄製並標明從正確 spec 開始。
- 驗證：後端 `backend.tests.test_confirm` 14 項通過；前端 tsc、ESLint、37 項 vitest、build 通過；playwright 驅動 Chrome 跑過示範流程、live 後端確認與中途重啟、`/paper-to-silicon/` Pages 建置（0 個 /api 請求）。
- **修改檔案**：
  - `backend/app.py`、`backend/pipeline.py`、`backend/confirm.py`、`backend/config.py`、`backend/.env.example`
  - `backend/tests/__init__.py`、`backend/tests/test_confirm.py`
  - `eval/spec_diff.py`、`eval/human_corrected.py`、`eval/results/human_corrected.{md,csv,json}`
  - `frontend/eslint.config.js`、`frontend/package.json`
  - `frontend/src/types.ts`、`frontend/src/lib/api.ts`、`frontend/src/lib/useRun.ts`、`frontend/src/lib/specEdit.ts`、`frontend/src/lib/specEdit.test.ts`、`frontend/src/lib/runFacts.ts`、`frontend/src/lib/fsmLayout.ts`
  - `frontend/src/components/EditableDiagram.tsx`、`frontend/src/components/PipelineRail.tsx`
  - `frontend/src/screens/ConfirmStep.tsx`、`frontend/src/screens/RunScreen.tsx`、`frontend/src/App.tsx`、`frontend/src/examples.ts`、`frontend/src/styles.css`
  - `frontend/public/examples/combo_lock.png`
  - `docs/SPEC.md`、`docs/BUILDLOG.md`、`README.md`、`docs/screenshots/16~25`

### 線上示範測試回報的問題

- 現象：手寫的 101 範例看起來像模型真的跑出來的（「What the model read」「Model time」）；點範例不改網址，重新整理或上一頁會離開 run；最後一次 PASS 後仍顯示「Repairing」約 1 秒；log 自帶句號造成「..」；兩個範例的檢查數格式不同；下載按鈕寫 design.v 實際存成 traffic_light.v；板子狀態列寫 512 但滑桿最大 255；`?speed=-5` 直接跳到結果；手機顯示「press 1 to 4」、桌機顯示「Swipe」；2560 寬沒有最大寬度；板子按鍵觸控區約 23×42 px；範例 PNG 每張約 280 KB。
- 解法與技術細節：
  - `frontend/src/examples.ts`：新增 `RunSource` / `sourceOf` / `runSource` / `exampleForRun` / `isExampleId`，執行畫面、首頁卡片共用「Real recording (from the correct spec)」與「Hand-written sample」標籤；範例圖改 WebP，live 上傳仍用原始 PNG（`upload`）。
  - `frontend/src/screens/RunScreen.tsx`、`components/RepairTimeline.tsx`、`screens/ConfirmStep.tsx`、`screens/HomeScreen.tsx`：依來源改標題、note、時間標籤與交接行文字；下載按鈕顯示實際檔名。
  - `frontend/src/App.tsx`：每個 run 推一筆 history（`pushUrl`），`openFromUrl` 處理初次載入與 popstate，New run 清掉 `?example=`。
  - `frontend/src/lib/runFacts.ts`：PASS 後顯示「Finishing up」，去掉 log 行尾句號。
  - `frontend/src/mock/seqDetector.ts`：testbench 印「PASS all 10 checks」。
  - `frontend/src/lib/useBoardSim.ts`、`screens/BoardSection.tsx`：狀態列改「on cycles 0 to N」，與滑桿一致；觸控裝置顯示「Tap a button」。
  - `frontend/src/lib/urlParams.ts`（新）、`components/ThemeToggle.tsx`：`?speed=` 限制在 0.25 到 8，不合法的參數顯示提示。
  - `frontend/src/components/Waveform.tsx`：依裝置顯示「Scroll sideways」或「Swipe」，放得下時不顯示「Fit to width」。
  - `frontend/src/components/DevBoard.tsx`：觸控區 100×112 單位（手機約 45×50 px）。
  - `frontend/src/styles.css`：來源標籤、內容最大寬度 1680px、參數提示。
  - `frontend/index.html`、`frontend/public/og.png`：description 不再暗示 AI 現場在跑，新增 og / twitter 標籤。
  - 測試：`frontend/src/lib/urlParams.test.ts`（新）、`logic.test.ts`、`pages.test.ts`；`docs/screenshots/16~22` 重拍、新增 `26~28`。
- 版號不變：沿用本檔既有慣例，hackathon 期間不發版（frontend/package.json 仍為 0.1.0）。

## 更新日期: 2026-12-08

### 真實首輪失敗與模型修復錄製

- 現象：既有真實錄製未提供可核對真值的首輪失敗與後續成功案例，手寫示範不能證明模型曾自行修復。
- 解法：新增 combo_lock 的真實 code/repair fixture；首輪因 2-bit 狀態編碼重複而錯誤解鎖，13/58 檢查失敗，第二輪由 qwen2.5-coder:7b 改為五種 3-bit 編碼後 58/58 通過。實際輸入為 eval/sketches/synthetic/11_combo_lock.json；完整草圖辨識錯讀、另一個首輪成功 run 也保留原始資料，未偽裝成端到端辨識成功。
- 技術細節：沿用既有 FastAPI、Ollama、GPU 鎖、pipeline 與 iverilog；保存相同 fixture 契約、逐輪原始回覆與波形，提供拒絕覆蓋的錄製器及離線重驗工具，不改後端或產品入口。
- 驗證：兩輪 RTL 真實重播、三組額外真值 testbench、全部 20 組狀態與輸入、FastAPI SSE/VCD/top/board、前端既有消費函式均通過；前端 typecheck、lint、16 tests 與後端 12 規格 selftest 通過。未做瀏覽器、TCP 串流、實體 FPGA 或部署驗收；既有依賴弱點與 TestClient 棄用警告未在本次處理。
- 版號不變：本次新增測試資料、工具與紀錄。
- **修改檔案**：
  - `CHANGELOG.md`
  - `docs/BUILDLOG.md`
  - `frontend/src/lib/realRepairFixture.test.ts`
  - `shared/fixtures/real_repair/board_request.json`
  - `shared/fixtures/real_repair/board_response.json`
  - `shared/fixtures/real_repair/events.json`
  - `shared/fixtures/real_repair/events.sse`
  - `shared/fixtures/real_repair/health.json`
  - `shared/fixtures/real_repair/provenance.json`
  - `shared/fixtures/real_repair/raw/edea36fcf563/attempt1/design.v`
  - `shared/fixtures/real_repair/raw/edea36fcf563/attempt1/raw_reply.txt`
  - `shared/fixtures/real_repair/raw/edea36fcf563/attempt1/wave.vcd`
  - `shared/fixtures/real_repair/raw/edea36fcf563/attempt2/design.v`
  - `shared/fixtures/real_repair/raw/edea36fcf563/attempt2/raw_reply.txt`
  - `shared/fixtures/real_repair/raw/edea36fcf563/attempt2/wave.vcd`
  - `shared/fixtures/real_repair/raw/edea36fcf563/board_cache/board_tb.v`
  - `shared/fixtures/real_repair/raw/edea36fcf563/board_cache/design.v`
  - `shared/fixtures/real_repair/raw/edea36fcf563/board_cache/key.txt`
  - `shared/fixtures/real_repair/raw/edea36fcf563/board_cache/top.v`
  - `shared/fixtures/real_repair/raw/edea36fcf563/design.v`
  - `shared/fixtures/real_repair/raw/edea36fcf563/events.jsonl`
  - `shared/fixtures/real_repair/raw/edea36fcf563/events.sse`
  - `shared/fixtures/real_repair/raw/edea36fcf563/input.png`
  - `shared/fixtures/real_repair/raw/edea36fcf563/llm_calls.json`
  - `shared/fixtures/real_repair/raw/edea36fcf563/spec.json`
  - `shared/fixtures/real_repair/raw/edea36fcf563/summary.json`
  - `shared/fixtures/real_repair/raw/edea36fcf563/tb.v`
  - `shared/fixtures/real_repair/raw/edea36fcf563/top.v`
  - `shared/fixtures/real_repair/raw/edea36fcf563/wave.vcd`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-1/attempt1/design.v`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-1/attempt1/raw_reply.txt`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-1/attempt1/wave.vcd`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-1/design.v`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-1/events.jsonl`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-1/llm_calls.json`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-1/spec.json`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-1/summary.json`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-1/tb.v`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-1/top.v`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-1/wave.vcd`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/attempt1/design.v`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/attempt1/raw_reply.txt`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/attempt1/wave.vcd`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/attempt2/design.v`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/attempt2/raw_reply.txt`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/attempt2/wave.vcd`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/board_cache/board_tb.v`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/board_cache/design.v`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/board_cache/key.txt`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/board_cache/top.v`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/design.v`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/events.jsonl`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/llm_calls.json`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/spec.json`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/summary.json`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/tb.v`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/top.v`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/wave.vcd`
  - `shared/fixtures/real_repair/README.md`
  - `shared/fixtures/real_repair/record.py`
  - `shared/fixtures/real_repair/spec.json`
  - `shared/fixtures/real_repair/top.v`
  - `shared/fixtures/real_repair/validation.json`
  - `shared/fixtures/real_repair/vcd.json`
  - `shared/fixtures/real_repair/verify.py`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/board_request.json`
  - `shared/fixtures/real_repair/raw/gt-combo-lock-2/board_response.json`
## 更新日期：2026-12-08

### GitHub Pages 純示範網站

- 現象：前端放到 `/paper-to-silicon/` 時範例圖片仍向根目錄載入，且示範 build 可被 `?mock=0` 切至不存在的後端。
- 技術細節：範例圖片改用 Vite `BASE_URL`，既有 run 的預設圖片共用範例路徑；`VITE_MOCK=1` 優先於 query 參數並隱藏 Live backend 切換。沿用英文介面，在示範說明及上傳區連到實際本機模型版本的 README；footer 以 span 保留連續文字排版。專案沒有 i18n 架構，未自行建立翻譯層。
- 設定檔：新增 main push／手動觸發的 Pages 工作流程，採 Node.js 24、`npm ci`、型別／lint／測試檢查、`VITE_MOCK=1` 與固定 base；官方 Actions 固定 SHA，分開 build／deploy 最小權限、concurrency 與 github-pages 環境，只上傳 frontend/dist。
- 權限核對：build job 的 configure-pages 會呼叫讀取 Pages 設定 API，因此給予 `pages: read`；僅 deploy job 持有 Pages 寫入與 OIDC 權限，不讓建置階段建立網站。
- 驗證：typecheck、lint、18 項測試、正式 build、YAML 解析與 diff 檢查通過；Chromium 真實瀏覽器完成兩範例、query 深連結重新整理、圖片／波形／板子確認，沒有 console error 或後端請求。詳細證據、既有依賴警告與未驗證項目見 `docs/pages-validation.md`。
- 版號不變：部署既有示範能力，未發布新產品版本。
- **修改檔案**：
  - `.github/workflows/pages.yml`
  - `frontend/src/App.tsx`
  - `frontend/src/examples.ts`
  - `frontend/src/lib/api.ts`
  - `frontend/src/lib/pages.test.ts`
  - `frontend/src/screens/HomeScreen.tsx`
  - `docs/pages-demo.md`
  - `docs/pages-validation.md`
  - `CHANGELOG.md`
