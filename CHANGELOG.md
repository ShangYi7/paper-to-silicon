# Changelog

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
