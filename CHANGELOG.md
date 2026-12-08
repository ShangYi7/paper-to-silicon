# Changelog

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
