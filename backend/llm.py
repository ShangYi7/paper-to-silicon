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


def load_prompt(name: str) -> str:
    return (config.PROMPTS_DIR / name).read_text(encoding="utf-8")


def prepare_image(data: bytes, max_side: int = 1024) -> str:
    """縮圖到 max_side（省 VRAM 與時間），轉 PNG base64。"""
    from PIL import Image, ImageOps

    img = Image.open(io.BytesIO(data))
    img = ImageOps.exif_transpose(img).convert("RGB")  # 手機照片的 EXIF 旋轉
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
    t0 = time.perf_counter()
    try:
        r = httpx.post(f"{config.OLLAMA_URL}/api/chat", json=payload, timeout=config.LLM_TIMEOUT_S)
    except httpx.HTTPError as e:
        raise LLMError(f"cannot reach Ollama at {config.OLLAMA_URL}: {e}") from e
    if r.status_code != 200:
        raise LLMError(f"Ollama error {r.status_code}: {r.text[:300]}")
    text = r.json().get("message", {}).get("content", "")
    return LLMReply(text=text, seconds=time.perf_counter() - t0, model=model)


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
