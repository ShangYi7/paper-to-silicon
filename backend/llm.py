"""Ollama HTTP client（同步版，pipeline 跑在 worker thread 裡）。"""
from __future__ import annotations

import base64
import io
import json
import re
import time
from dataclasses import dataclass

import httpx

from . import config


class LLMError(RuntimeError):
    pass


@dataclass
class LLMReply:
    text: str
    seconds: float
    model: str
    stats: dict | None = None  # Ollama 的計時：load_s / prompt_tokens / prompt_s / out_tokens / gen_s


# 所有 LLM 呼叫的計時紀錄（pipeline 會在每個 run 開始時清空，用來分析時間花在哪）
CALL_LOG: list[dict] = []


def load_prompt(name: str) -> str:
    return (config.PROMPTS_DIR / name).read_text(encoding="utf-8")


def prepare_image(data: bytes, max_side: int | None = None) -> str:
    """前處理：EXIF 轉正 -> 裁到墨跡範圍 (auto-crop) -> 縮到 max_side -> PNG base64。

    圖越小，vision model 的 image token 越少（Qwen2.5-VL 約每 28x28 px 一個 token），prefill 越快、越不會爆 VRAM。
    """
    from PIL import Image, ImageFilter, ImageOps

    max_side = max_side or config.VISION_MAX_SIDE
    img = Image.open(io.BytesIO(data))
    img = ImageOps.exif_transpose(img).convert("RGB")  # 手機照片的 EXIF 旋轉
    # auto-crop：找出明顯比背景暗的像素（筆跡），裁到它們的 bounding box + 邊距
    gray = img.convert("L")
    small = gray.copy()
    small.thumbnail((400, 400))
    blurred = small.filter(ImageFilter.MedianFilter(3))
    hist = blurred.histogram()
    total = sum(hist)
    # 背景亮度 = 中位數；墨跡 = 比背景暗很多的像素
    def pct(q: float) -> int:
        acc = 0
        for v, cnt in enumerate(hist):
            acc += cnt
            if acc >= total * q:
                return v
        return 255

    median, dark = pct(0.5), pct(0.005)
    thr = (median + dark) / 2  # 自適應門檻：背景與最深墨跡的中點（低對比照片也能用）
    mask = blurred.point(lambda v: 255 if v < thr else 0)
    bbox = mask.getbbox()
    if bbox:
        sx, sy = gray.width / small.width, gray.height / small.height
        x0, y0, x1, y1 = bbox[0] * sx, bbox[1] * sy, bbox[2] * sx, bbox[3] * sy
        pad = 0.08 * max(x1 - x0, y1 - y0)
        x0, y0 = max(0, x0 - pad), max(0, y0 - pad)
        x1, y1 = min(gray.width, x1 + pad), min(gray.height, y1 + pad)
        if (x1 - x0) * (y1 - y0) > 0.08 * gray.width * gray.height:  # 太小代表偵測失敗，不裁
            img = img.crop((int(x0), int(y0), int(x1), int(y1)))
    img.thumbnail((max_side, max_side))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode()


def chat(
    model: str,
    messages: list[dict],
    *,
    json_mode: bool = False,
    temperature: float = 0.2,
    num_ctx: int = 8192,
    keep_alive: str = "5m",
    seed: int | None = None,
    num_predict: int | None = None,
) -> LLMReply:
    options: dict = {"temperature": temperature, "num_ctx": num_ctx}
    if num_predict is not None:
        options["num_predict"] = num_predict
    if seed is not None:
        options["seed"] = seed
    payload: dict = {
        "model": model,
        "messages": messages,
        "stream": False,
        "options": options,
        "keep_alive": keep_alive if not keep_alive.isdigit() else int(keep_alive),
    }
    if json_mode:
        payload["format"] = "json"
    # qwen3 系列是 thinking model：關掉 thinking，不然 token 預算全花在 <think> 上、content 變空的
    if config.DISABLE_THINKING:
        payload["think"] = False
    t0 = time.perf_counter()
    try:
        r = httpx.post(f"{config.OLLAMA_URL}/api/chat", json=payload, timeout=config.LLM_TIMEOUT_S)
    except httpx.HTTPError as e:
        raise LLMError(f"cannot reach Ollama at {config.OLLAMA_URL}: {e}") from e
    if r.status_code != 200:
        raise LLMError(f"Ollama error {r.status_code}: {r.text[:300]}")
    data = r.json()
    text = data.get("message", {}).get("content", "")
    ns = 1e9
    stats = {
        "model": model,
        "wall_s": round(time.perf_counter() - t0, 2),
        "load_s": round(data.get("load_duration", 0) / ns, 2),
        "prompt_tokens": data.get("prompt_eval_count", 0),
        "prompt_s": round(data.get("prompt_eval_duration", 0) / ns, 2),
        "out_tokens": data.get("eval_count", 0),
        "gen_s": round(data.get("eval_duration", 0) / ns, 2),
        "done_reason": data.get("done_reason", ""),
    }
    CALL_LOG.append(stats)
    return LLMReply(text=text, seconds=time.perf_counter() - t0, model=model, stats=stats)


def loaded_models() -> list[dict]:
    """/api/ps：目前載入的 model 與有多少在 VRAM（size_vram < size 代表有 CPU offload，會很慢）。"""
    try:
        r = httpx.get(f"{config.OLLAMA_URL}/api/ps", timeout=5)
        return [{"name": m["name"], "size_gb": round(m["size"] / 1e9, 2), "vram_gb": round(m.get("size_vram", 0) / 1e9, 2)}
                for m in r.json().get("models", [])]
    except Exception:  # noqa: BLE001
        return []


def unload(model: str) -> None:
    """立刻把 model 踢出 VRAM（8 GB 只放得下一個）。"""
    try:
        httpx.post(f"{config.OLLAMA_URL}/api/generate", json={"model": model, "keep_alive": 0}, timeout=30)
    except httpx.HTTPError:
        pass


def extract_json(text: str) -> dict:
    """從模型輸出裡挖出第一個 JSON object（容忍 ```json 包裝與前後廢話）。"""
    t = text.strip()
    m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", t, re.S)
    if m:
        t = m.group(1)
    start = t.find("{")
    if start < 0:
        raise ValueError("no JSON object found in model output")
    depth = 0
    in_str = False
    esc = False
    for i in range(start, len(t)):
        ch = t[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return json.loads(t[start : i + 1])
    raise ValueError("unterminated JSON object in model output")


def extract_verilog(text: str) -> str:
    """取出 ```verilog 區塊；沒有的話抓 module ... endmodule。"""
    blocks = re.findall(r"```(?:verilog|systemverilog|v)?\s*\n(.*?)```", text, re.S | re.I)
    for b in blocks:
        if "module" in b:
            return b.strip() + "\n"
    m = re.search(r"\bmodule\b.*?\bendmodule\b", text, re.S)
    if m:
        return m.group(0).strip() + "\n"
    return text.strip() + "\n"


def health() -> dict:
    try:
        r = httpx.get(f"{config.OLLAMA_URL}/api/tags", timeout=5)
        names = [m["name"] for m in r.json().get("models", [])]
        return {
            "ollama": True,
            "models": names,
            "vision_model_ready": config.VISION_MODEL in names,
            "coder_model_ready": config.CODER_MODEL in names,
        }
    except Exception as e:  # noqa: BLE001
        return {"ollama": False, "error": str(e)}
