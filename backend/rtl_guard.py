"""AI RTL 落盤前的拒絕清單；這層檢查不等於作業系統沙箱。"""
from __future__ import annotations

import re

_DIRECTIVE = re.compile(r"`\s*(include|define)\b", re.I)
_HOST_TASK = re.compile(
    r"\$(fopen|fclose|fwrite|fdisplay|fstrobe|fmonitor|fgets|fgetc|fscanf|fread|"
    r"readmem[bh]|writemem[bh]|dumpfile|dumpvars|system|value\$plusargs|test\$plusargs)\b",
    re.I,
)


def rejected_rtl_reason(code: str) -> str | None:
    """拒絕可存取主機的語法，回傳可送進既有修復迴圈的編譯錯誤。"""
    # NOTE: 註解可插在反引號與 directive 之間，先移除以避免繞過；保守檢查也涵蓋字串。
    normalized = re.sub(r"/\*.*?\*/|//[^\n]*", " ", code, flags=re.S)
    # NOTE: 同時掃描原文，避免字串內的 // 或 /* 被當成註解而遮住後面的危險語法。
    match = (_DIRECTIVE.search(code) or _HOST_TASK.search(code)
             or _DIRECTIVE.search(normalized) or _HOST_TASK.search(normalized))
    if match:
        return f"compile error: AI RTL contains forbidden host-access syntax: {match.group(0)}"
    # NOTE: 跳脫識別符可讓 $fopen 等名稱避開字面比對，AI RTL 不接受這種少用語法。
    if re.search(r"\\\S+", code):
        return "compile error: escaped identifiers are not allowed in AI RTL"
    return None
