"""跨 process 的 GPU 鎖：API server 與 eval 不能同時跑模型。

8 GB VRAM 放不下 vision + coder 兩個模型；兩個 process 交錯呼叫會讓 Ollama 一直換模型（每次 5-10 s），
甚至 CPU offload，一個 run 會從 1 分鐘變成 10 分鐘。這裡用檔案鎖 (file lock) 讓整個 run 獨佔 GPU。
"""
from __future__ import annotations

import contextlib
import os
import time
from collections.abc import Iterator

from . import config

LOCK_PATH = config.BACKEND_DIR / ".gpu.lock"


@contextlib.contextmanager
def gpu_lock(poll_s: float = 0.5) -> Iterator[None]:
    f = open(LOCK_PATH, "a+b")
    try:
        if os.name == "nt":
            import msvcrt

            f.seek(0)
            while True:
                try:
                    msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
                    break
                except OSError:
                    time.sleep(poll_s)
            try:
                yield
            finally:
                f.seek(0)
                msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl

            fcntl.flock(f.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(f.fileno(), fcntl.LOCK_UN)
    finally:
        f.close()
