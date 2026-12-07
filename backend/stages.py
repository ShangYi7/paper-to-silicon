"""AI stages：vision（圖 -> DesignSpec）、rtl（DesignSpec -> design.v）、repair。"""
from __future__ import annotations

import json
import re

from pydantic import ValidationError

from . import config
from .llm import chat, extract_json, extract_verilog, load_prompt, prepare_image, unload
from .schema import DesignSpec
from .tbgen import port_decls


class VisionError(RuntimeError):
    def __init__(self, message: str, raw: str = ""):
        super().__init__(message)
        self.raw = raw


def _fmt_validation(e: Exception) -> str:
    if isinstance(e, ValidationError):
        return "; ".join(f"{'.'.join(map(str, err['loc'])) or 'spec'}: {err['msg']}" for err in e.errors())
    return str(e)


_LIT_RE = re.compile(r"\d*'[sS]?[bBhHdDoO][0-9a-fA-F_]+")
_RESET_WORDS = {"reset", "rst", "rst_n", "rstn", "clk", "clock"}
_WORD_OPS = {"and", "or", "not", "true", "false", "else", "always", "otherwise", "default"}
_NO_LABEL = {"none", "no label", "nolabel", "n/a", "na", "null", "empty", "unlabeled", "unlabelled", "no condition", ""}


def autofix_spec_dict(d: dict, rename_clashes: bool = False) -> tuple[dict, list[str]]:
    """規則式修正 vision 模型常見的小錯（不是 AI），回傳 (修正後 dict, 修了什麼)。

    - 條件裡用到但沒宣告的 signal -> 加成 1-bit input
    - `a=1` / `a=0` / `k=10` -> `a` / `!a` / `k == 2'b10`
    - 用 reset/clk 當條件的箭頭、自己指向自己的箭頭 -> 刪掉（FSM 預設就會停留）
    - transition 用到但沒列在 states 的 state -> 補上；reset_state 不合法 -> 用第一個 state
    """
    from .schema import sanitize_ident

    fixes: list[str] = []
    d = dict(d)
    if not isinstance(d.get("inputs"), list):
        d["inputs"] = []
    if not isinstance(d.get("outputs"), list):
        d["outputs"] = []
    inputs = {sanitize_ident(p.get("name", "")): p for p in d["inputs"] if isinstance(p, dict)}
    outputs = {sanitize_ident(p.get("name", "")) for p in d["outputs"] if isinstance(p, dict)}
    states = [sanitize_ident(x).upper() for x in d.get("states") or [] if isinstance(x, str)]
    new_trans = []
    for t in d.get("transitions") or []:
        if not isinstance(t, dict):
            continue
        t = dict(t)
        src = sanitize_ident(t.get("from", "")).upper()
        dst = sanitize_ident(t.get("to", "")).upper()
        cond = str(t.get("cond", "1") if t.get("cond") is not None else "1").strip()
        if cond.lower().strip(" .()") in _NO_LABEL:  # 轉錄時寫「沒有 label」-> 無條件
            cond = "1"

        def eq_sub(m: re.Match) -> str:
            name, val = m.group(1), m.group(2)
            if len(val) == 1:
                return name if val == "1" else f"!{name}"
            inp = inputs.get(sanitize_ident(name))
            if inp is not None and int(inp.get("width", 1) or 1) < len(val):
                inp["width"] = len(val)
            return f"({name} == {len(val)}'b{val})"

        new_cond = re.sub(r"\b([A-Za-z_]\w*)\s*(?<![=!<>])=(?!=)\s*([01]+)\b", eq_sub, cond)
        if new_cond != cond:
            fixes.append(f"cond '{cond}' -> '{new_cond}'")
            cond = new_cond
        idents = {i for i in re.findall(r"[A-Za-z_]\w*", _LIT_RE.sub(" ", cond)) if i.lower() not in _WORD_OPS}
        if {i.lower() for i in idents} & _RESET_WORDS:
            fixes.append(f"dropped arrow {src}->{dst} labelled '{cond}' (reset/clock is not an input)")
            continue
        if src == dst:
            fixes.append(f"dropped self-loop on {src} ('{cond}'); the FSM holds by default")
            continue
        for i in sorted(idents):
            si = sanitize_ident(i)
            if si not in inputs and si not in outputs and si.upper() not in states:
                inputs[si] = {"name": si, "width": 1}
                d["inputs"].append(inputs[si])
                fixes.append(f"added missing input '{si}'")
        for st in (src, dst):
            if st and st not in states:
                states.append(st)
                fixes.append(f"added missing state '{st}'")
        t["from"], t["to"], t["cond"] = src, dst, cond
        new_trans.append(t)
    d["transitions"] = new_trans
    d["states"] = states
    # input 寬度：依條件裡 `k == 2'b10` 這類比較的常數寬度撐大
    for name, inp in inputs.items():
        for t in new_trans:
            for m in re.finditer(rf"\b{re.escape(name)}\s*[!=]=\s*(\d+)'", t["cond"]):
                if int(m.group(1)) > int(inp.get("width", 1) or 1):
                    inp["width"] = int(m.group(1))
    rs = sanitize_ident(d.get("reset_state") or "").upper()
    if states and rs not in states:
        d["reset_state"] = states[0]
        fixes.append(f"reset_state '{rs}' not a state; using {states[0]}")
    so = d.get("state_outputs") if isinstance(d.get("state_outputs"), dict) else {}
    for st, outs in so.items():
        if not isinstance(outs, dict):
            continue
        for name, val in outs.items():
            sn = sanitize_ident(name)
            if sn not in outputs:
                m = re.match(r"(\d+)'", str(val))
                width = int(m.group(1)) if m else max(1, len(str(val))) if re.fullmatch(r"[01]+", str(val)) else 1
                d["outputs"].append({"name": sn, "width": width})
                outputs.add(sn)
                fixes.append(f"added missing output '{sn}'")
    d["state_outputs"] = {k: v for k, v in so.items() if sanitize_ident(k).upper() in states}
    if rename_clashes:
        # input 與 output 同名（例如按鈕 go 又有輸出 go）：output 改名成 <name>_out，條件裡的 input 名稱不動
        in_names = {sanitize_ident(p.get("name", "")) for p in d["inputs"] if isinstance(p, dict)}
        for o in d["outputs"]:
            if isinstance(o, dict) and sanitize_ident(o.get("name", "")) in in_names:
                old = sanitize_ident(o["name"])
                new = f"{old}_out"
                o["name"] = new
                for st, outs in d["state_outputs"].items():
                    if isinstance(outs, dict):
                        d["state_outputs"][st] = {(new if sanitize_ident(k) == old else k): v for k, v in outs.items()}
                fixes.append(f"output '{old}' clashed with input '{old}'; renamed output to '{new}'")
    if fixes:
        note = str(d.get("notes") or "")
        d["notes"] = (note + " | " if note else "") + "auto-fix: " + "; ".join(fixes)
    return d, fixes


def vision_to_spec(image_bytes: bytes) -> tuple[DesignSpec, dict]:
    """兩步驟：(1) 先用純文字轉錄 states/arrows（讓 7B 模型先「看」再填表），(2) 轉成 JSON。
    JSON 不合法時帶著 validation error 重試一次（SPEC 要求）。"""
    img_b64 = prepare_image(image_bytes)
    info: dict = {"vision_calls": 0, "vision_seconds": 0.0, "raw": [], "autofixes": []}
    system = {"role": "system", "content": load_prompt("vision_system.txt")}
    first = {"role": "user", "content": load_prompt("vision_describe.txt"), "images": [img_b64]}
    desc = chat(config.VISION_MODEL, [system, first], temperature=0.1, num_ctx=config.VISION_NUM_CTX,
                keep_alive="2m", num_predict=900)
    info["vision_calls"] += 1
    info["vision_seconds"] += desc.seconds
    info["description"] = desc.text
    messages = [system, first, {"role": "assistant", "content": desc.text},
                {"role": "user", "content": load_prompt("vision_user.txt").format(description=desc.text.strip())}]
    last_err = ""
    for attempt in range(2):
        last = attempt == 1
        reply = chat(
            config.VISION_MODEL,
            messages,
            json_mode=True,
            temperature=0.1,
            num_ctx=config.VISION_NUM_CTX,
            keep_alive=config.VISION_KEEP_ALIVE if last else "2m",
            num_predict=1500,
        )
        info["vision_calls"] += 1
        info["vision_seconds"] += reply.seconds
        info["raw"].append(reply.text)
        try:
            # 第一次：只做基本修正，錯誤回饋給模型；重試那次：再加上決定性改名 (input/output 同名)
            fixed, fixes = autofix_spec_dict(extract_json(reply.text), rename_clashes=last)
            spec = DesignSpec.model_validate(fixed)
            info["retried"] = attempt > 0
            info["autofixes"] = fixes
            if not last:
                unload(config.VISION_MODEL)
            return spec, info
        except (ValueError, ValidationError) as e:
            last_err = _fmt_validation(e)
            messages = messages + [
                {"role": "assistant", "content": reply.text},
                {"role": "user", "content": load_prompt("vision_retry.txt").format(
                    error=last_err, previous=reply.text[:3000])},
            ]
    unload(config.VISION_MODEL)
    raise VisionError(f"vision model returned an invalid spec twice: {last_err}",
                      raw=desc.text + "\n---\n" + "\n---\n".join(info["raw"]))


def _tables(spec: DesignSpec) -> dict[str, str]:
    by_state: dict[str, list[str]] = {s: [] for s in spec.states}
    for t in spec.transitions:
        by_state[t.from_].append(f"if ({t.cond}) -> {t.to}")
    trans = "\n".join(
        f"  {s}: " + ("; else ".join(rows) if rows else "(no outgoing transitions, always stays)")
        for s, rows in by_state.items()
    )
    outs = "\n".join(
        f"  {s}: " + (", ".join(
            f"{p.name}={p.width}'b{spec.output_value(s, p.name):0{p.width}b}" for p in spec.outputs) or "(none)")
        for s in spec.states
    )
    return {
        "transition_table": trans,
        "output_table": outs,
        "reset_state": spec.reset_state,
        "port_decls": port_decls(spec),
    }


def _spec_for_prompt(spec: DesignSpec) -> str:
    d = spec.to_public()
    d.pop("board_map", None)
    d.pop("notes", None)
    return json.dumps(d, indent=1)


def generate_rtl(spec: DesignSpec) -> tuple[str, str, float]:
    """回傳 (verilog, raw_reply, seconds)。"""
    user = load_prompt("rtl_user.txt").format(spec_json=_spec_for_prompt(spec), **_tables(spec))
    reply = chat(
        config.CODER_MODEL,
        [{"role": "system", "content": load_prompt("rtl_system.txt")}, {"role": "user", "content": user}],
        temperature=config.CODER_TEMPERATURE,
        num_ctx=config.CODER_NUM_CTX,
        keep_alive=config.CODER_KEEP_ALIVE,
    )
    return extract_verilog(reply.text), reply.text, reply.seconds


def _state_width_hint(spec: DesignSpec, code: str) -> str | None:
    """規則式 lint：state register 太窄放不下所有 state（7B 模型很常犯，例如 5 個 state 用 2 bits）。"""
    m = re.search(r"reg\s*(?:\[\s*(\d+)\s*:\s*0\s*\])?\s*state\b", code)
    if not m:
        return None
    width = int(m.group(1)) + 1 if m.group(1) else 1
    need = max(1, (len(spec.states) - 1).bit_length())
    if width < need:
        return (f"Hint: there are {len(spec.states)} states but `state` is only {width} bit(s) wide; "
                f"it needs at least {need} bits (`reg [{need - 1}:0] state, next_state;`) and the localparams must be {need} bits too.")
    return None


def _hint(failure_kind: str, log: str, spec: DesignSpec | None = None, code: str = "") -> str:
    """針對常見錯誤給一句提示（純規則，不是 AI）。"""
    hints = []
    low = log.lower()
    if spec is not None and (w := _state_width_hint(spec, code)):
        hints.append(w)
    if failure_kind == "compile":
        if "unable to bind" in low or "not declared" in low:
            hints.append("Hint: a signal or state name is used but never declared. Declare it or use the exact port/localparam name.")
        if "is not a valid l-value" in low:
            hints.append("Hint: outputs assigned inside always blocks must be declared `output reg`.")
        if "syntax error" in low:
            hints.append("Hint: check for missing `end`, `endcase`, semicolons, or SystemVerilog-only syntax.")
        if "unknown module" in low or "fsm_core" not in low and "module" in low:
            hints.append("Hint: the module must be named exactly `fsm_core`.")
    elif failure_kind == "sim":
        m = re.search(r"after reset expected state (\w+)", log)
        if m:
            hints.append(f"Hint: the FIRST check (right after reset) already fails. On reset the FSM must be in state "
                         f"{m.group(1)}: write `if (!rst_n) state <= {m.group(1)};` exactly, even if another state "
                         f"looks more natural as the initial state.")
        if re.search(r"got [a-z_0-9]+=[01]*x", low):
            hints.append("Hint: an output is X (unknown). Every output must be assigned in every branch of the output case, and the state register must reset.")
        else:
            hints.append("Hint: each FAIL line says which state the FSM was in, which inputs were applied, which state it should have moved to and what the outputs should be. Compare with your next-state case.")
    elif failure_kind == "timeout":
        hints.append("Hint: the simulation hung. Remove any loops, delays or `initial` blocks from fsm_core.")
    return "\n".join(hints)


def repair_rtl(
    spec: DesignSpec,
    previous_code: str,
    failure_kind: str,
    error_log: str,
    repeated: bool = False,
) -> tuple[str, str, float]:
    """repeated=True：上一次 repair 回傳了一模一樣的 code，提高 temperature 並明講。"""
    log_lines = [l for l in error_log.splitlines() if l.strip() and not l.startswith("VCD info")]
    error_log = "\n".join(log_lines[:25])[:3000]
    user = load_prompt("repair_user.txt").format(
        failure_kind={"compile": "compile error", "sim": "testbench mismatch", "timeout": "simulation timeout"}.get(
            failure_kind, failure_kind),
        error_log=error_log or "(no output)",
        hint=_hint(failure_kind, error_log, spec, previous_code) + (
            "\nIMPORTANT: your last answer was IDENTICAL to this failing code. The bug is still there — "
            "re-check every line (state register width, localparam values, next-state case, output case) "
            "and change the code." if repeated else ""),
        previous_code=previous_code.strip(),
        **_tables(spec),
    )
    reply = chat(
        config.CODER_MODEL,
        [{"role": "system", "content": load_prompt("rtl_system.txt")}, {"role": "user", "content": user}],
        temperature=0.7 if repeated else config.CODER_TEMPERATURE,
        num_ctx=config.CODER_NUM_CTX,
        keep_alive=config.CODER_KEEP_ALIVE,
    )
    return extract_verilog(reply.text), reply.text, reply.seconds
