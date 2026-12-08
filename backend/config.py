"""集中設定 (central config)。所有值都可用環境變數或 backend/.env 覆寫，不要寫死在程式裡。"""
from __future__ import annotations

import os
import shutil
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
REPO_DIR = BACKEND_DIR.parent


def _load_dotenv() -> None:
    """讀 backend/.env（簡單 KEY=VALUE 格式），不覆蓋已存在的環境變數。"""
    env_file = BACKEND_DIR / ".env"
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        os.environ.setdefault(key.strip(), value.strip().strip('"'))


_load_dotenv()


def _env(name: str, default: str) -> str:
    return os.environ.get(name, default)


# --- Ollama models ---
OLLAMA_URL: str = _env("OLLAMA_URL", "http://localhost:11434")
VISION_MODEL: str = _env("VISION_MODEL", "qwen3-vl:8b-instruct")
CODER_MODEL: str = _env("CODER_MODEL", "qwen2.5-coder:7b")
# 8 GB VRAM：一次只留一個 model。vision 用完立刻卸載 (keep_alive=0)，coder 留著給 repair loop。
VISION_KEEP_ALIVE: str = _env("VISION_KEEP_ALIVE", "0")
CODER_KEEP_ALIVE: str = _env("CODER_KEEP_ALIVE", "5m")
LLM_TIMEOUT_S: float = float(_env("LLM_TIMEOUT_S", "300"))
CODER_TEMPERATURE: float = float(_env("CODER_TEMPERATURE", "0.2"))
CODER_NUM_CTX: int = int(_env("CODER_NUM_CTX", "8192"))
VISION_NUM_CTX: int = int(_env("VISION_NUM_CTX", "6144"))
VISION_MAX_SIDE: int = int(_env("VISION_MAX_SIDE", "896"))
DISABLE_THINKING: bool = _env("DISABLE_THINKING", "1") == "1"

# --- Simulation ---
IVERILOG_BIN: str = _env("IVERILOG_BIN", "").strip()
SIM_TIMEOUT_S: float = float(_env("SIM_TIMEOUT_S", "20"))
MAX_ATTEMPTS: int = int(_env("MAX_ATTEMPTS", "4"))
# 人工確認 spec 的等待上限（秒）。等待時不佔 GPU；逾時就結束這個 run，不會卡住後面的人。
CONFIRM_TIMEOUT_S: float = float(_env("CONFIRM_TIMEOUT_S", "1800"))

# --- Storage ---
RUNS_DIR: Path = Path(_env("RUNS_DIR", str(BACKEND_DIR / "runs")))
PROMPTS_DIR: Path = BACKEND_DIR / "prompts"

# --- API ---
CORS_ORIGINS: list[str] = [
    o.strip()
    for o in _env("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if o.strip()
]

# NOTE: 資源限額由營運方控制，等待人工確認也佔用 admission，避免無限建立背景執行緒。
MAX_ACTIVE_RUNS: int = max(1, int(_env("MAX_ACTIVE_RUNS", "8")))
MAX_UPLOAD_BYTES: int = max(1, int(_env("MAX_UPLOAD_BYTES", str(20 * 1024 * 1024))))
MAX_BTN_EVENTS: int = max(1, int(_env("MAX_BTN_EVENTS", "500")))
MAX_BTN_TRACE: int = max(1, int(_env("MAX_BTN_TRACE", "5000")))
MAX_BTN_DURATION: int = max(1, int(_env("MAX_BTN_DURATION", "5000")))
RUN_RETENTION_S: float = max(0, float(_env("RUN_RETENTION_S", "86400")))
MAX_RETAINED_RUNS: int = max(1, int(_env("MAX_RETAINED_RUNS", "100")))


def iverilog_exe() -> str:
    return _tool_exe("iverilog")


def vvp_exe() -> str:
    return _tool_exe("vvp")


def _tool_exe(name: str) -> str:
    """明確設定優先，否則探測 PATH；缺少工具時保留名稱供 runner 回報。"""
    if IVERILOG_BIN:
        return str(Path(IVERILOG_BIN) / (name + ".exe" if os.name == "nt" else name))
    return shutil.which(name) or name
