"""使用者確認／編輯過的 spec 的嚴格驗證 (strict validation)。

vision 模型的輸出走寬鬆的 auto-fix（stages.autofix_spec_dict）；使用者自己改的 spec 則相反：
不偷偷改名、不自動補 input，有問題就回傳「哪個欄位、什麼錯」讓前端標在對應的位置。
前端 `frontend/src/lib/specEdit.ts` 的 `validateSpec()` 跑同一套規則（即時提示用），這裡是最後把關。
"""
from __future__ import annotations

import re

from pydantic import ValidationError

from .expr import ExprError, compile_expr
from .schema import _RESERVED, DesignSpec

MAX_STATES = 32
MAX_TRANSITIONS = 128
MAX_NAME_LEN = 32
MAX_COND_LEN = 200
_IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


class SpecIssue(dict):
    """{"path": "transitions[2].cond", "message": "..."}；path 對應前端要標紅的位置。"""

    def __init__(self, path: str, message: str):
        super().__init__(path=path, message=message)


def _name_issue(name: object, what: str) -> str | None:
    if not isinstance(name, str) or not name.strip():
        return f"{what} name is empty"
    if len(name) > MAX_NAME_LEN:
        return f"{what} name is longer than {MAX_NAME_LEN} characters"
    if not _IDENT.match(name):
        return f"{what} name {name!r} must start with a letter and use only letters, digits and _"
    if name.lower() in _RESERVED:
        return f"{what} name {name!r} is a reserved Verilog word"
    return None


def validate_user_spec(raw: object) -> tuple[DesignSpec | None, list[SpecIssue]]:
    """回傳 (spec, issues)。issues 非空時 spec 為 None。"""
    if not isinstance(raw, dict):
        return None, [SpecIssue("", "spec must be a JSON object")]
    issues: list[SpecIssue] = []
    states = raw.get("states")
    if not isinstance(states, list) or not states:
        return None, [SpecIssue("states", "the spec needs at least one state")]
    if len(states) > MAX_STATES:
        issues.append(SpecIssue("states", f"too many states ({len(states)}, max {MAX_STATES})"))
    seen: dict[str, int] = {}
    for i, s in enumerate(states):
        msg = _name_issue(s, "state")
        if msg:
            issues.append(SpecIssue(f"states[{i}]", msg))
            continue
        key = s.upper()
        if key in seen:
            issues.append(SpecIssue(f"states[{i}]", f"duplicate state name {s!r}"))
        seen[key] = i
    upper_states = {str(s).upper() for s in states if isinstance(s, str)}

    reset = raw.get("reset_state")
    if not isinstance(reset, str) or reset.upper() not in upper_states:
        issues.append(SpecIssue("reset_state", "pick a reset state from the list of states"))

    widths: dict[str, int] = {}
    port_names: dict[str, str] = {}
    for kind in ("inputs", "outputs"):
        ports = raw.get(kind) or []
        if not isinstance(ports, list):
            issues.append(SpecIssue(kind, f"{kind} must be a list"))
            continue
        for i, p in enumerate(ports):
            name = p.get("name") if isinstance(p, dict) else None
            msg = _name_issue(name, kind[:-1])
            if msg:
                issues.append(SpecIssue(f"{kind}[{i}].name", msg))
                continue
            if name in port_names:
                issues.append(SpecIssue(f"{kind}[{i}].name", f"{name!r} is already used as an {port_names[name]}"))
                continue
            if name.upper() in upper_states:
                issues.append(SpecIssue(f"{kind}[{i}].name", f"{name!r} is also a state name"))
            port_names[name] = kind[:-1]
            width = p.get("width", 1)
            if not isinstance(width, int) or not 1 <= width <= 16:
                issues.append(SpecIssue(f"{kind}[{i}].width", "width must be 1 to 16 bits"))
                width = 1
            if kind == "inputs":
                widths[name] = width
    if sum(widths.values()) > 10:
        issues.append(SpecIssue("inputs", "total input width is more than 10 bits (the testbench tries every input)"))

    trans = raw.get("transitions") or []
    if not isinstance(trans, list):
        issues.append(SpecIssue("transitions", "transitions must be a list"))
        trans = []
    if len(trans) > MAX_TRANSITIONS:
        issues.append(SpecIssue("transitions", f"too many transitions ({len(trans)}, max {MAX_TRANSITIONS})"))
    for i, t in enumerate(trans):
        if not isinstance(t, dict):
            issues.append(SpecIssue(f"transitions[{i}]", "transition must be an object"))
            continue
        for end in ("from", "to"):
            v = t.get(end)
            if not isinstance(v, str) or v.upper() not in upper_states:
                issues.append(SpecIssue(f"transitions[{i}].{end}", f"unknown state {v!r}"))
        cond = t.get("cond", "1")
        cond = "1" if cond is None else str(cond)
        if len(cond) > MAX_COND_LEN:
            issues.append(SpecIssue(f"transitions[{i}].cond", f"condition is longer than {MAX_COND_LEN} characters"))
            continue
        try:
            compile_expr(cond, widths)
        except ExprError as e:
            issues.append(SpecIssue(f"transitions[{i}].cond", str(e)))

    if issues:
        return None, issues
    try:
        spec = DesignSpec.model_validate(raw)
    except ValidationError as e:
        return None, [SpecIssue(".".join(str(x) for x in err["loc"]), err["msg"].removeprefix("Value error, "))
                      for err in e.errors()]
    return spec, []
