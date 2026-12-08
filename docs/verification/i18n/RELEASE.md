# 繁中整合分支收尾驗證

日期：2026-12-08（Asia/Taipei）。本次在儲存庫根目錄 `.` 執行整合及文件收尾，未推送、開 PR、部署、執行 migration／seed 或停止服務。

## 整合來源

- 分支：`ShangYi7/zh-tw-release`，從原 i18n 提交建立，以保留雙親的 merge commit 整合 README 分支。
- 介面來源：`b455b4d49a2a804280b8acb2c4ade28caf777917`（`ShangYi7/i18n-zh-tw`）。
- README 來源：`ecce6dcd824b4373c630bdbf80bc329a534febbd`（`ShangYi7/readme-zh-tw`）。
- `git merge-base` 的共同基底為 `cc86cc04b128244c003b2be79bb319738404eb09`；來源皆與指定提交一致，整合無衝突。
- main 整合前為 `cc86cc04b128244c003b2be79bb319738404eb09`，提交後另以交接訊息記錄完整 SHA 與 ancestor、main 未變及工作區乾淨的檢查結果，避免本報告引用自身提交 SHA。

## 本次結果

| 指令或檢查 | 結果 |
| --- | --- |
| `npm.cmd --prefix frontend run typecheck` | 退出碼 0，無型別錯誤 |
| `npm.cmd --prefix frontend run lint` | 退出碼 0，無錯誤、無警告 |
| `npm.cmd --prefix frontend run build` | 退出碼 0，Vite 轉換 164 個模組；既有 WaveDrom `lib/eva.js` 仍有兩筆 eval 警告 |
| `npm.cmd --prefix frontend run test` | 退出碼 0，6 個測試檔、50 項測試全部通過，含 13 項語系測試 |
| `git diff --check` | 退出碼 0 |
| 相對共同基底的所有新增／修改檔案路徑掃描 | 以 `git grep -n -I -F` 檢查正斜線及反斜線的 Windows 使用者目錄前綴，退出碼 1，無命中；另用 `git grep -n -I -E` 掃描磁碟機、POSIX 家目錄／暫存目錄與 UNC 路徑，僅命中 `frontend/src/i18n/index.ts` 的正規表示式字串，人工確認不是本機路徑 |
| README 與原驗證報告的相對連結 | 46 個本機連結目標全部存在；README 雙向語言切換、16 張截圖及 CHANGELOG 連結均可解析；另核對 `security`、`安全性`、`edit-lists` 錨點與對應標題一致 |
| 文件 diff | 核對 README 流程圖、操作步驟、後端模式名稱與實際字典一致；英文對照完整保留，原證據維持歷史範圍 |

## 修改及驗證界線

- [原驗證報告](REPORT.md) 改用 repo 相對路徑與截圖連結，未將儲存庫以外的證據改稱為內部檔案。
- [繁中 README](../../../README.zh-TW.md) 的確認按鈕及後端模式使用實際繁中名稱並保留英文；[英文 README](../../../README.md) 與繁中版本頂端可互相切換。
- [CHANGELOG](../../../CHANGELOG.md) 補入現象、技術細節、README 整合及本次收尾的完整修改檔案清單。
- 本次未執行瀏覽器驗收；正式瀏覽器檢查由協調者另派測試員進行，原報告中的 PASS 與截圖不代表本次整合已驗收。
- 未重跑真實模型、後端、實體硬體或遠端部署驗證；外部網址未逐一連線驗證。版號維持不變。
