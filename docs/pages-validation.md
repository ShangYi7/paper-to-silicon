# Pages 本機驗證紀錄

日期：2026-12-08。工作分支：`ShangYi7/deploy-pages`。worktree：`C:/Users/ast10/orca/workspaces/paper-to-silicon/deploy-pages`。起始 HEAD 與來源 main 同為 `b5eef6743cb46c1b55c15a0482d827befba77315`，worktree 起始乾淨；來源當時的 `docs/drafts/` 未追蹤內容未搬入。結束前來源另出現 `photos-incoming/`，同樣未讀取或修改。

## 自動檢查

在 `frontend/` 執行：

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
$env:VITE_MOCK='1'
npm.cmd run build -- --base=/paper-to-silicon/
npm.cmd run preview -- --host 127.0.0.1 --port 4178 --strictPort --base=/paper-to-silicon/
```

typecheck、lint 通過；2 個測試檔共 18 項通過，含 4 項部署測試。正式 build 通過，最終產物 `index-D9aygd6F.js`、`index-Dg8OrkAN.css`。`git diff --check` 通過。工作流程以 `js-yaml` 解析並檢查 main 觸發與 build → deploy 依賴；沒有 actionlint，未執行 GitHub Actions。

新增測試驗證網址不能覆寫純示範模式、本機開發保留模式切換、兩個範例圖片採部署子路徑且資料能結束、mock 波形及板子不呼叫 fetch。

## 真實瀏覽器

使用 Ego Lite 的 Chromium 158（Windows），viewport 1221 × 844；不是只用 HTTP 請求或 build 結果推論。從 `http://127.0.0.1:4178/paper-to-silicon/` 點選紅綠燈，正常速度跑完至 Passed（2 次、31/31）；101 以 `?example=seq_101&mock=0` 正常速度跑完至 Passed（3 次）。確認最終版本的兩組圖片、狀態圖、修復紀錄、波形 SVG 均顯示。

兩個範例皆實際點擊板子 BTN0，stimulus 顯示 Confirmed；紅綠燈狀態轉為 GREEN，101 顯示 GOT10 與數字 2。紅綠燈的編譯／模擬紀錄頁籤、波形 Fit to width、下載 `traffic_light.v` 已成功操作。此三項在最後文字容器修正前已驗證，該修正僅替 footer 文字加上 span。

兩組 query 深連結各重新整理後都成功重播到 Passed 與波形載入；紅綠燈另測 `?example=traffic_light&mock=0&run=missing&speed=4&theme=light`，沒有連到後端。最後回到首頁確認圖片成功與 Live backend 連結數量為 0。亮／暗色都有截圖並已目視檢查，沒有重做既有介面。

以 CDP Runtime 與 Network 事件記錄每個階段；所有保存的 summary 都是 `errors: []`，沒有 console error、未捕捉例外或失敗請求。網路只見同源文件、JavaScript、CSS、圖片、favicon，以及既有 Google Fonts，沒有 `/api`、SSE、Ollama、AI 或 GPU 請求。圖片 `naturalWidth` 都是 1200；資源回應為 200 或快取 304。fixture 直接打包在 JavaScript 中，不存在獨立 fixture fetch，完成流程與波形證明打包資料可用。

## 本機證據

證據留在 `C:/Users/ast10/AppData/Local/Temp/paper-pages-20261208/`，未把暫存自動化腳本或大型 CDP 紀錄加入 Git：

- `home-final.png`：最終首頁與示範說明。
- `traffic-final.png`：亮色紅綠燈 Passed、Confirmed 按鍵、波形與 README 連結。
- `seq-board.png`：暗色 101 Passed、Confirmed 按鍵、狀態與波形。
- `traffic-final-snapshot.txt`：完整語意快照。
- `home-final-summary.json`、`seq-done-summary.json`、`seq-board-summary.json`、`seq-reload-summary.json`、`traffic-final-summary.json`、`traffic-reload-summary.json`：網路回應、圖片及錯誤摘要；同名前綴 `-events.json` 為原始 CDP 證據。
- `environment.json`、`traffic-design.v`：瀏覽器環境與下載結果。

## 已知限制與未驗證

沒有 push、遠端 repo 建立、PR、main 合併、GitHub 設定變更或對外發布。GitHub 的工作流程執行、環境權限、實際 Pages 網址與正式 404 狀態仍待策劃師發布後驗證；設定步驟見 [部署說明](pages-demo.md)。此程式沒有 pathname router，不需要 SPA 404 fallback，合法深連結使用 query。重新整理不保存記憶體 session。

鍵盤快捷鍵自動化嘗試沒有產生 stimulus；改用實際指標點擊成功，未把鍵盤列為驗收通過。未驗證手機、其他瀏覽器、真實模型推論、真實 RTL／硬體；mock 結果不能證明它們正常。

`npm ci` 回報既有依賴 15 項漏洞（3 low、9 moderate、1 high、2 critical）；build 回報既有 WaveDrom `eval` 警告。本次沒有升級依賴、引入新套件或改動 WaveDrom。外部 Google Fonts 仍會連線，因此不能宣稱完全離線。

Modern Web Guidance 已搜尋資源 URL 與相對路徑；搜尋結果沒有針對 Vite 部署子路徑的適用指南，未套用無關項目，改採 [Vite 官方部署文件](https://vite.dev/guide/static-deploy.html)。已參考 brainstorming 的範圍釐清方式、design-taste-frontend 的既有介面一致性、人類語氣與 security-audit 的信任邊界原則；依已核准的任務直接完成，沒有展開設計重做或全庫資安掃描。
