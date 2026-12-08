# GitHub Pages 純示範部署

預期公開網址：https://shangyi7.github.io/paper-to-silicon/ 。本次只準備設定與本機驗證，沒有建立遠端儲存庫、推送或發布。

## 策劃師操作

1. 建立 `ShangYi7/paper-to-silicon`，整合此分支與其他功能分支，確認公開內容後自行推送 `main`。
2. 到 Settings → Pages → Build and deployment，把 Source 設為 **GitHub Actions**。允許官方 Actions 執行，並確認 `github-pages` 環境允許 `main` 發布；若有環境審核規則，完成審核。
3. `main` 的 push 或在 `main` 執行 `workflow_dispatch` 會建置與部署。其他分支的手動執行會略過。無須 PAT、後端、Ollama 或 GPU。
4. 在實際 Pages 網址重新確認兩個範例與瀏覽器網路紀錄。本機 preview 通過不代表 GitHub 權限、Actions 或正式網址已驗證。

## 建置與路徑

工作流程只上傳 `frontend/dist`，不包含後端或完整儲存庫。建置使用 Node.js 24、`npm ci`、`VITE_MOCK=1` 與 `--base=/paper-to-silicon/`。示範建置忽略 `?mock=0`，不提供 Live backend 切換；一般本機開發仍支援網址切換。

Vite 處理入口 JavaScript、CSS 與 favicon；範例圖片使用 `import.meta.env.BASE_URL`。紅綠燈 fixture 的 JSON 與序列偵測器資料直接打包進 JavaScript，沒有獨立 fixture fetch。波形、板子回應與修復事件都在瀏覽器內重播或模擬；combo lock 為真實錄製（從正確 spec 開始），紅綠燈與 101 為手寫範例，畫面上每個 run 都有來源標籤；不能宣稱任何一個是模型現場生成。

現有程式沒有 pathname 路由，所有畫面位於 `/paper-to-silicon/`，深連結為 `?example=traffic_light`、`?example=combo_lock`、`?example=seq_101`，可搭配 `speed`（0.25 到 8）、`theme`。點範例會推一筆瀏覽紀錄，上一頁與重新整理都留在同一個範例；重新整理會重播範例，不保留記憶體中的 session 或板子按鍵。`?run=...` 在示範建置不會接上後端。沒有新增 404 fallback：沒有合法的巢狀 pathname 路由；任意 `/paper-to-silicon/run/...` 在 Pages 應回傳 404，Vite preview 的 SPA fallback 不能當作 Pages 行為證據。

## 語系與整合注意

現有 HTML 宣告 `lang="en"`，介面全英文且沒有 i18n 層。這次沿用英文標示與 README 連結，新增註解及文件使用繁體中文；未自行建立翻譯系統或重做介面。

功能 worker 可能同時修改 `frontend/src/App.tsx`、`frontend/src/screens/HomeScreen.tsx`、`frontend/src/examples.ts`、`frontend/src/lib/api.ts` 與 `CHANGELOG.md`。整合時保留 BASE_URL、示範建置優先於網址參數、隱藏 Live 切換與本機模型 README 連結；若未來新增 pathname router 或 fetch fixture，必須重新處理 Pages 的深連結與子路徑。此次未修改 fixture、樣式或後端。

## 官方依據

於 2026-12-08 核對 [GitHub Pages 自訂工作流程](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)、[Vite 靜態部署](https://vite.dev/guide/static-deploy.html) 與官方 Actions tags。工作流程將 checkout v7、setup-node v7、configure-pages v6、upload-pages-artifact v5、deploy-pages v5 固定至查核時的 commit SHA，避免主要版本標籤日後移動；GitHub 文件範例仍有舊版，採官方倉庫已存在的版本。

部署 job 只授予 `pages: write`、`id-token: write`，build job 授予 `contents: read` 與 `pages: read`，供 configure-pages 讀取既有網站設定；不啟用自動建立 Pages。同一時間只部署一份，`cancel-in-progress: false` 避免中途取消已進行中的發布。權限依據見 [Pages REST API](https://docs.github.com/en/rest/pages/pages#get-a-github-pages-site)。
