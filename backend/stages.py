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


def vision_to_spec(image_bytes: bytes) -> tuple[DesignSpec, dict]:
    """回傳 (spec, info)。JSON 不合法時帶著 validation error 重試一次（SPEC 要求）。"""
    img_b64 = prepare_image(image_bytes)
    messages = [
        {"role": "system", "content": load_prompt("vision_system.txt")},
        {"role": "user", "content": load_prompt("vision_user.txt"), "images": [img_b64]},
    ]
    info: dict = {"vision_calls": 0, "vision_seconds": 0.0, "raw": []}
    last_err = ""
    for attempt in range(2):
        reply = chat(
            config.VISION_MODEL,
            messages,
            json_mode=True,
            temperature=0.1,
            num_ctx=config.VISION_NUM_CTX,
            keep_alive=config.VISION_KEEP_ALIVE,
        )
        info["vision_calls"] += 1
        info["vision_seconds"] += reply.seconds
        info["raw"].append(reply.text)
        try:
            spec = DesignSpec.model_validate(extract_json(reply.text))
            info["retried"] = attempt > 0
            return spec, info
        except (ValueError, ValidationError) as e:
            last_err = _fmt_validation(e)
            messages = messages + [
                {"role": "assistant", "content": reply.text},
                {"role": "user", "content": load_prompt("vision_retry.txt").format(
                    error=last_err, previous=reply.text[:3000])},
            ]
    unload(config.VISION_MODEL)
    raise VisionError(f"vision model returned an invalid spec twice: {last_err}", raw="\n---\n".join(info["raw"]))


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
