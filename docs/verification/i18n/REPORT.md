# 英文與繁體中文切換驗證報告

日期：2026-12-08（Asia/Taipei）。本次只完成本機實作、驗證與提交，未推送、開 PR、合併、部署、執行 migration／seed，未停止其他服務。

## 工作區與基底

- 工作區：`C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw`
- 原始專案：`G:/code/Hackathons/paper-to-silicon`
- 分支：`ShangYi7/i18n-zh-tw`
- 基底 SHA：`cc86cc04b128244c003b2be79bb319738404eb09`
- 開始時工作區乾淨；執行 `git fetch origin main` 後，本機 `main`、`origin/main` 與 HEAD 相同，結束前再次核對仍相同。
- 本機提交完整 SHA：由交接訊息提供；也可執行 `git log -1 --format=%H -- docs/verification/i18n/REPORT.md` 取得含本報告的提交。
- `README.md` 與 `README.zh-TW.md` 無修改。此工作尚未發布，套件版號維持 `0.1.0`。

## 實作結果

- 導覽列新增 EN／繁中按鈕，沿用既有分段按鈕風格。初訪固定英文，不讀取 `navigator.language`；只接受 localStorage 的 `en`、`zh-TW` 選擇，非法值回到英文。儲存被封鎖時仍可在本次頁面切換。
- 同步 `<html lang="en">`／`<html lang="zh-Hant">`，並依首頁、規格確認、執行畫面更新標題。語系狀態獨立於 run，切換不使用語系作為元件 key，也不重新初始化草稿或模擬器。
- 統一字典涵蓋首頁、範例、上傳、導覽、處理步驟、確認編輯器、反轉箭頭、驗證提示、時間軸、下載、波形、開發板、重試、工具提示與無障礙標籤。`MessageKey` 限制可使用的字典鍵；範例名稱、說明、來源標籤也有字典鍵型別。
- 內部驗證函式維持原始訊息，呈現時套用已知模板；已知後端警告有對應翻譯，未知警告提供檢查規格提示。未知請求錯誤不直接顯示後端細節，改用可翻譯的重試或連線提示。
- 修正時間軸的摘要顯示翻譯後的通過／失敗檢查數；完整編譯與模擬日誌仍是技術原文。Verilog、Testbench、訊號名稱、狀態識別符、波形資料值、使用者輸入及上傳檔名保持原文。只翻譯已知 fixture 的說明與波形標題，不修改原始 fixture、DesignSpec 或 WaveJSON。
- 手機語系按鈕保留固定寬度；小螢幕隱藏非必要資料模式徽章。保留既有選單、表格內捲動、波形內捲動及開發板配置。

## 自動化驗證

以下指令在工作區根目錄執行，全部成功：

| 指令 | 結果 |
| --- | --- |
| `npm.cmd --prefix frontend run typecheck` | 通過，無型別錯誤 |
| `npm.cmd --prefix frontend run lint` | 通過，無錯誤、無警告 |
| `npm.cmd --prefix frontend test` | 6 個測試檔、50 項測試全部通過；原有 37 項，加上語系測試 13 項 |
| `npm.cmd --prefix frontend run build` | 通過；Vite 轉換 164 個模組，輸出正式建置 |
| `git diff --exit-code HEAD -- README.md README.zh-TW.md` | 通過，兩份根目錄 README 無修改 |
| `git diff --check` | 通過 |

新增測試實際掛載 React 介面並送出 DOM 事件，涵蓋預設英文、英繁往返、標題與 lang、儲存持久化、非法值、儲存遭封鎖、未套用欄位、已保存草稿、同一 run／圖片／DOM 節點、完成後的開發板週期與按鈕紀錄、產物程式碼不變、字典參數完整、驗證訊息、警告、錯誤與檢查數摘要。

## 真實瀏覽器驗證

使用現有 Playwright 工具控制真實 Chromium，透過 `npm.cmd --prefix frontend run dev -- --host 127.0.0.1 --port 5177` 啟動本次工作區。以 `browser_navigate`、`browser_run_code_unsafe`、`browser_snapshot`、`browser_console_messages` 操作並觀察實際畫面，截圖為實際頁面，不是設計稿。

- 一般首頁 `/` 與示範首頁 `/?mock=1`：1440、390、320px，兩種語言都確認過。
- 紅綠燈：進入 AI 規格確認，開啟條件編輯框輸入 `go && ped`，切繁中再切英文，欄位值與 DOM 節點相同，圖片與 run 網址相同。套用後反轉 YELLOW→GREEN 箭頭，確認警告消失；切語言後 sessionStorage 草稿字串相同。
- 確認後執行至完成，波形 SVG 正常繪製；繁中標題為「Testbench（前 32 個週期）」，訊號與資料值未改。
- 暫停開發板並按 1，切語言後同一個板子 DOM、相同週期、相同 BTN0 輸入紀錄仍在。切回英文後可繼續操作。
- 確認頁與完成頁同樣測試 1440、390、320px。所有測量皆 `scrollWidth === clientWidth`：分別為 1425、375、305 CSS px（瀏覽器垂直捲軸佔 15px），沒有頁面橫向溢出。已目視桌機及手機截圖，既有頁籤與波形在自己的容器內捲動。
- 手機選單可以開關，英繁標籤正常，無橫向溢出。
- 密碼鎖與 101 序列偵測器也分別從確認步驟跑到完成，兩種語言都有狀態圖、板子與波形；來源標籤、fixture 備註正常翻譯，未見橫向溢出。
- 建立瀏覽器語系為 `zh-TW` 的乾淨 context，首次仍顯示 New run／`lang=en`；選繁中再 reload 後保留繁中。寫入非法值後 reload 回英文。
- 另建 context 封鎖 Storage 的 getItem／setItem，仍可切繁中，無 pageerror。
- 兩種 context 的 `pageerror` 均為空。示範執行的 console 為 0 errors、0 warnings。完整工作階段記錄另有一般模式的兩筆 `/api/health` 500，因本機後端未啟動；介面顯示「無法連上後端」，詳見 [console-errors.txt](console-errors.txt)。

## 截圖絕對路徑

所有檔案均已保存於下列工作區路徑：

```text
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/home-live-1440-en.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/home-live-1440-zh-Hant.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/home-live-390-en.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/home-live-390-zh-Hant.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/home-mock-1440-en.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/home-mock-1440-zh-Hant.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/home-mock-390-en.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/home-mock-390-zh-Hant.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/confirm-1440-en.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/confirm-1440-zh-Hant.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/confirm-390-en.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/confirm-390-zh-Hant.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/done-1440-en.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/done-1440-zh-Hant.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/done-390-en.png
C:/Users/ast10/orca/workspaces/paper-to-silicon/i18n-zh-tw/docs/verification/i18n/done-390-zh-Hant.png
```

## 風險與未驗證範圍

- 未啟動或呼叫 Ollama／iverilog 的真實建置流程；AI 確認與完成後互動以專案既有 mock client 和 fixture 驗證。一般模式只驗證前端首頁及後端不可達提示，不代表真實 AI 或硬體驗收。
- 未驗證 Safari、Firefox、實體手機與螢幕閱讀器；手機測試是 Chromium 的窄 viewport。未部署到 GitHub Pages 或其他遠端環境。
- 安裝測試用 jsdom 後，npm audit 摘要仍有 15 項相依套件弱點（3 low、9 moderate、1 high、2 critical）；初次 `npm ci` 已有相同摘要，本次沒有擴大做相依升級。正式 build 仍有既有 WaveDrom `lib/eva.js` 的兩筆 eval 警告，本次未修改第三方實作。
- 應用程式訊息可切換語言，原始設計規格中的自由文字、程式碼、日誌、識別符及手繪圖片本身保留原文，避免改寫使用者資料。

## 使用的規則

- modern-web-guidance：我依 accessibility 指南的「Always apply the `lang` attribute」同步頁面語言，並保留原生 button、`aria-pressed` 及按鈕語言標示；英文和繁中名稱不互相混用。
- design-taste-frontend：保留現有工作介面的配色、字體、平面面板與導覽，不重新設計產品。
- changelog-writing：內部紀錄以現象、實作、驗證及完整檔案清單交接。
- speak-human-tw：依本次明確授權直接實作，繁中採「草圖、狀態、訊號、重試、開發板」等台灣用語，不翻譯使用者識別符。
- security-audit：本次以信任邊界指引處理 localStorage 與未知後端錯誤，不是完整資安稽核；沒有新增 HTML 注入或執行使用者程式碼的途徑。

完整修改檔案清單記於根目錄 [CHANGELOG.md](../../../CHANGELOG.md) 的同日「可在英文與繁體中文之間切換」區塊，亦可用 `git show --stat --oneline HEAD` 核對本機提交。
