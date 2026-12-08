# 後端加固驗證紀錄（2026-12-08）

工作區：`C:\Users\ast10\orca\workspaces\paper-to-silicon\backend-hardening`。分支：`ShangYi7/backend-hardening`。開始時 `git status --short` 為空，`git merge-base --is-ancestor b6aeabd HEAD` 成功；基底包含 confirm-spec。只做本機修改與 commit，沒有 push、merge、PR、部署、migration、seed、停止服務或終止其他程序。

## 修正範圍

- AI RTL：在 pipeline 寫入任何 `design.v` 前檢查反引號 `include`／`define` 及交辦的 19 種 system task，拒絕作為 compile failure 送回最多四輪 repair。保留原始回覆與事件供除錯，但拒絕內容不落入可編譯的設計檔。額外阻擋註解分隔的 directive 與跳脫識別符，避免字面比對的相關繞過；我們產生的 testbench／wrapper 不受限制。
- API 資源：admission 在鎖內預留上傳名額，包含等待確認與重啟後未到期的 pending run，滿額 429。上傳每次最多讀 64 KiB，超過預設 20 MiB 時多讀一個位元組確認後立即 413。空檔、超限、寫檔／啟動失敗與取消都會釋放預留名額，目錄碰撞不刪既有 run。板子事件、trace、duration 分別預設最多 500、5000、5000。
- 資料清理：每次請求清理過期／超量完成資料，記憶體與磁碟一起移除；活動 run、未到期 pending 與 API lease 保留。只處理本工作區 runs 的直接子目錄，拒絕根目錄、其他路徑、symlink 及 Windows junction，內層有連結時也不遞迴刪除。
- 錯誤：worker、resume、board、health、未預期 API 例外，以及 pipeline 的 vision／LLM 失敗寫 logging，前端事件與 summary 使用固定訊息，不回傳內部例外或 traceback。正常輸入驗證保留。
- 工具：`IVERILOG_BIN` 預設空，`shutil.which` 探測 PATH，明確設定仍優先；缺少工具回傳安裝提示。README 補本機限定警語，SPEC 與環境範例同步。

## 驗證命令與結果

所有 Python 命令使用本工作區 `backend/.venv/Scripts/python.exe`（Python 3.13）。因工作區原先沒有依賴環境，以既有 requirements 建立 venv 並安裝，沒有修改依賴版本。

| 命令 | 結果 |
| --- | --- |
| `backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt` | 成功建立本機驗證環境 |
| `backend/.venv/Scripts/python.exe -m unittest discover -s backend/tests -v` | 34 項通過，包含既有 14 項與新增 20 項 |
| `backend/.venv/Scripts/python.exe -m backend.scripts.selftest` | 12 組真實 iverilog 測試全部成功：正確 RTL 通過、wrapper 編譯成功、故意錯誤的 RTL 被 testbench 抓到 |
| `backend/.venv/Scripts/python.exe -m compileall -q backend -x '.venv'` | 通過；只證明語法可編譯，不是型別檢查 |
| `git diff --check` | 通過 |
| `graft map`／`graft build` | 起初沒有 graph；完成修改後已建立本機忽略的 graph 快取 |

後端沒有 pyproject、mypy、pyright、ruff、flake8 或其他型別／lint 設定，因此沒有宣稱通過型別／lint。測試有 Starlette 對 httpx TestClient 的棄用警告，測試結果仍為成功。前端未修改，沒有執行前端驗證。

新增測試使用暫存目錄、假模型與假敏感字串，不讀取真實敏感檔案，涵蓋拒絕語法、修復續跑、四輪終止、上傳實際 20 MiB 邊界、並發 429、失敗名額釋放、資料保留、symlink／junction、目錄碰撞與內部錯誤遮蔽。真實修復路徑以假模型確定性測試，真實模型此次第一輪即通過。

## 一次真實 Ollama run

執行前 `nvidia-smi --query-gpu=utilization.gpu,memory.used --format=csv,noheader` 回報 `0 %, 944 MiB`，`GET http://localhost:11434/api/ps` 回報空模型清單。驗證腳本以 `backend/gpulock.py` 的既有鎖邏輯取得原始專案 `G:\code\Hackathons\paper-to-silicon\backend\.gpu.lock`，若忙碌就立即退出；沒有中止其他程序或改動鎖實作。

執行命令（PowerShell）：

```powershell
$env:PYTHONPATH=(Get-Location).Path
& backend/.venv/Scripts/python.exe backend/runs/hardening-validation/verify.py
```

輸入為 `eval/sketches/synthetic/02_toggle.json` 真值 spec，使用 `run_pipeline(..., spec_override=spec)`，沒有呼叫 vision，也沒有走 HTTP confirm-spec。模型為預設 `qwen2.5-coder:7b`，iverilog／vvp 透過 PATH 探測。結果為 `passed=true`、`attempts=1`、`llm_seconds=12.06`、`total_seconds=12.8`，真實模擬輸出 `PASS all 30 checks`，wrapper 編譯也通過。

本機原始證據保留在 `backend/runs/hardening-validation/`：`verify.py`、`evidence.json`、`summary.json`、`events.json`、`attempt1/design.v`、`attempt1/raw_reply.txt`、波形等。此目錄為既有 gitignore 的執行資料，不提交。

## 限制

拒絕清單不是完整沙箱；沒有實體 FPGA、視覺辨識、真人 confirm-spec、瀏覽器或公開部署驗收。既有 confirm-spec 路徑僅以完整後端測試驗證。本機主體仍有能力修改檔案，本次沒有宣稱防止具主機權限者競態替換目錄。

拒絕清單同時掃描原文與去註解的內容，避免字串內的註解標記遮蔽後方危險 task；因此即使註解或字串只是在提及禁止語法，也可能被保守拒絕。既有磁碟上的舊設計沒有重新掃描。

清理由請求觸發，活動資料優先保留，可能暫時超出數量；閒置時不清理。admission／清理只支援單一 API process。FastAPI multipart 會先把請求放入 UploadFile 暫存檔，應用程式讀取上限不等於傳輸層限額。拒絕清單不限制 AI 用合法語法消耗 CPU／記憶體或輸出大量日誌，既有模擬逾時仍保留。各工作區的既有 GPU 鎖預設位置不同，此次驗證明確共用主專案鎖，未擴大修改產品鎖設計。
