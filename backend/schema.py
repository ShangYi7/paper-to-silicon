"""DesignSpec：前後端與 AI 之間的共享契約 (shared contract)，見 docs/SPEC.md。"""
from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from .expr import ExprError, compile_expr, evaluate, parse_literal

_IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
_RESERVED = {
    "clk", "rst_n", "module", "input", "output", "reg", "wire", "begin", "end", "case",
    "if", "else", "always", "assign", "default", "state", "next_state", "logic", "for",
}


def sanitize_ident(name: str) -> str:
    """把任意字串變成合法 Verilog 識別字 (identifier)。"""
    s = re.sub(r"[^A-Za-z0-9_]", "_", str(name).strip())
    s = re.sub(r"_+", "_", s).strip("_") or "x"
    if s[0].isdigit():
        s = "s_" + s
    return s


class Port(BaseModel):
    name: str
    width: int = Field(1, ge=1, le=16)

    @field_validator("name")
    @classmethod
    def _ident(cls, v: str) -> str:
        v = sanitize_ident(v)
        if v.lower() in _RESERVED:
            v = v + "_i"
        return v


class Transition(BaseModel):
    from_: str = Field(alias="from")
    to: str
    cond: str = "1"

    model_config = {"populate_by_name": True}

    @field_validator("cond", mode="before")
    @classmethod
    def _cond(cls, v):
        if v is None:
            return "1"
        return str(v)


class DesignSpec(BaseModel):
    name: str = "fsm"
    kind: Literal["moore", "mealy"] = "moore"
    inputs: list[Port] = Field(default_factory=list)
    outputs: list[Port] = Field(default_factory=list)
    states: list[str]
    reset_state: str
    transitions: list[Transition] = Field(default_factory=list)
    state_outputs: dict[str, dict[str, str]] = Field(default_factory=dict)
    board_map: dict[str, str] = Field(default_factory=dict)
    notes: str = ""

    model_config = {"populate_by_name": True}

    # ---------- 正規化 (normalization) ----------
    @field_validator("name", mode="before")
    @classmethod
    def _name(cls, v):
        return sanitize_ident(v or "fsm").lower()

    @field_validator("kind", mode="before")
    @classmethod
    def _kind(cls, v):
        return str(v or "moore").lower()

    @field_validator("states", mode="before")
    @classmethod
    def _states(cls, v):
        out: list[str] = []
        for s in v or []:
            s = sanitize_ident(s).upper()
            if s not in out:
                out.append(s)
        return out

    @field_validator("reset_state", mode="before")
    @classmethod
    def _reset(cls, v):
        return sanitize_ident(v).upper()

    @field_validator("notes", mode="before")
    @classmethod
    def _notes(cls, v):
        if v is None:
            return ""
        if isinstance(v, list):
            return "; ".join(map(str, v))
        return str(v)

    @field_validator("state_outputs", mode="before")
    @classmethod
    def _state_outputs(cls, v):
        out: dict[str, dict[str, str]] = {}
        for state, outs in (v or {}).items():
            if not isinstance(outs, dict):
                continue
            out[sanitize_ident(state).upper()] = {
                sanitize_ident(k): str(val).strip().lower() if isinstance(val, bool) else str(val).strip()
                for k, val in outs.items()
            }
        return out

    @model_validator(mode="after")
    def _check(self) -> "DesignSpec":
        if not self.states:
            raise ValueError("states must not be empty")
        if self.reset_state not in self.states:
            raise ValueError(f"reset_state {self.reset_state!r} is not in states {self.states}")
        widths = self.input_widths()
        out_widths = {p.name: p.width for p in self.outputs}
        if len(set(widths) | set(out_widths)) != len(widths) + len(out_widths):
            raise ValueError("input and output names must be unique")
        if sum(widths.values()) > 10:
            raise ValueError("total input width > 10 bits is not supported")
        fixed: list[Transition] = []
        for t in self.transitions:
            t.from_ = sanitize_ident(t.from_).upper()
            t.to = sanitize_ident(t.to).upper()
            for s in (t.from_, t.to):
                if s not in self.states:
                    raise ValueError(f"transition references unknown state {s!r}")
            try:
                compile_expr(t.cond, widths)
            except ExprError as e:
                raise ValueError(f"bad cond {t.cond!r} on {t.from_}->{t.to}: {e}") from e
            fixed.append(t)
        # 'else'/恆真條件排到同一個 from 的最後面（first-match priority 語意）
        def is_default(t: Transition) -> bool:
            return t.cond.strip().lower() in ("", "1", "else", "always", "otherwise", "default", "true", "-", "1'b1")
        self.transitions = [t for t in fixed if not is_default(t)] + [t for t in fixed if is_default(t)]
        for state, outs in self.state_outputs.items():
            if state not in self.states:
                raise ValueError(f"state_outputs references unknown state {state!r}")
            for name, val in outs.items():
                if name not in out_widths:
                    raise ValueError(f"state_outputs[{state}] references unknown output {name!r}")
                try:
                    self.output_value(state, name)
                except ExprError as e:
                    raise ValueError(f"bad output value {val!r} for {state}.{name}") from e
        return self

    # ---------- helpers ----------
    def input_widths(self) -> dict[str, int]:
        return {p.name: p.width for p in self.inputs}

    def output_value(self, state: str, name: str) -> int:
        """某 state 下某 output 的整數值；未列出的 output 預設 0。"""
        raw = self.state_outputs.get(state, {}).get(name)
        if raw is None or raw == "":
            return 0
        raw = raw.lower()
        if raw in ("true", "on", "high"):
            return 1
        if raw in ("false", "off", "low"):
            return 0
        if raw.startswith("0b"):
            raw = "'b" + raw[2:]
        elif raw.startswith("0x"):
            raw = "'h" + raw[2:]
        elif re.fullmatch(r"[01]{2,}", raw):  # 例如 "100" 視為二進位
            raw = "'b" + raw
        value, _ = parse_literal(raw)
        width = next(p.width for p in self.outputs if p.name == name)
        return value & ((1 << width) - 1)

    def next_state(self, state: str, env: dict[str, int]) -> str:
        """Golden model：依列出順序，第一個條件成立的 transition 生效；都不成立就留在原 state。"""
        widths = self.input_widths()
        for t in self.transitions:
            if t.from_ == state and evaluate(compile_expr(t.cond, widths), env):
                return t.to
        return state

    def to_public(self) -> dict:
        return self.model_dump(by_alias=True)
