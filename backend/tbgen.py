"""從 DesignSpec 決定性地 (deterministically) 產生 self-checking testbench `tb.v`。

為什麼不用 AI 寫 testbench？7B 模型常把 testbench 寫錯，FAIL 的時候不知道是 design 錯還是
testbench 錯，repair loop 會在錯誤的方向上打轉。spec 是 ground truth，所以 testbench 由 spec
直接推導：用 golden model 走過每一條 transition、每個 state 的「停留」情況、再加一些隨機輸入。
"""
from __future__ import annotations

import itertools
import random
from collections import deque
from dataclasses import dataclass

from .schema import DesignSpec

MAX_STEPS = 240
RANDOM_STEPS = 24


@dataclass
class Step:
    kind: str  # "reset" | "step"
    env: dict[str, int]
    expected: str  # 這一步之後應該在的 state
    from_state: str
    label: str = ""


def all_vectors(spec: DesignSpec) -> list[dict[str, int]]:
    names = [p.name for p in spec.inputs]
    ranges = [range(1 << p.width) for p in spec.inputs]
    return [dict(zip(names, combo)) for combo in itertools.product(*ranges)] or [{}]


def _fmt_env(env: dict[str, int], spec: DesignSpec) -> str:
    if not env:
        return "(no inputs)"
    widths = spec.input_widths()
    return ", ".join(
        f"{k}={v}" if widths[k] == 1 else f"{k}={widths[k]}'b{v:0{widths[k]}b}" for k, v in env.items()
    )


def _path(spec: DesignSpec, vectors, src: str, dst: str) -> list[dict[str, int]] | None:
    """BFS：從 src 走到 dst 需要的輸入序列。"""
    if src == dst:
        return []
    prev: dict[str, tuple[str, dict[str, int]]] = {}
    q = deque([src])
    seen = {src}
    while q:
        s = q.popleft()
        for v in vectors:
            n = spec.next_state(s, v)
            if n in seen:
                continue
            seen.add(n)
            prev[n] = (s, v)
            if n == dst:
                out = []
                cur = dst
                while cur != src:
                    p, vec = prev[cur]
                    out.append(vec)
                    cur = p
                return out[::-1]
            q.append(n)
    return None


def build_steps(spec: DesignSpec, seed: int = 1) -> tuple[list[Step], list[str]]:
    """回傳 (steps, warnings)。"""
    vectors = all_vectors(spec)
    warnings: list[str] = []
    targets: list[tuple[str, dict[str, int], str]] = []  # (from_state, vector, label)

    for t in spec.transitions:
        vec = next(
            (v for v in vectors if spec.next_state(t.from_, v) == t.to and _first_match(spec, t.from_, v) is t),
            None,
        )
        if vec is None:
            warnings.append(f"transition {t.from_}->{t.to} ({t.cond}) is shadowed by an earlier one and never fires")
            continue
        targets.append((t.from_, vec, f"{t.from_} -> {t.to} on ({t.cond})"))
    for s in spec.states:
        stay = next((v for v in vectors if _first_match(spec, s, v) is None), None)
        if stay is not None:
            targets.append((s, stay, f"{s} holds when no condition is true"))

    steps: list[Step] = [Step("reset", {}, spec.reset_state, spec.reset_state, "reset")]
    cur = spec.reset_state
    unreachable: set[str] = set()
    for from_state, vec, label in targets:
        path = _path(spec, vectors, cur, from_state)
        if path is None:
            path = _path(spec, vectors, spec.reset_state, from_state)
            if path is None:
                unreachable.add(from_state)
                continue
            steps.append(Step("reset", {}, spec.reset_state, cur, "reset"))
            cur = spec.reset_state
        for v in path:
            nxt = spec.next_state(cur, v)
            steps.append(Step("step", v, nxt, cur, f"walk to {from_state}"))
            cur = nxt
        nxt = spec.next_state(cur, vec)
        steps.append(Step("step", vec, nxt, cur, label))
        cur = nxt
    for s in sorted(unreachable):
        warnings.append(f"state {s} is unreachable from reset")

    rng = random.Random(seed)
    for _ in range(RANDOM_STEPS):
        v = rng.choice(vectors)
        nxt = spec.next_state(cur, v)
        steps.append(Step("step", v, nxt, cur, "random"))
        cur = nxt
    return steps[:MAX_STEPS], warnings


def _first_match(spec: DesignSpec, state: str, env: dict[str, int]):
    from .expr import compile_expr, evaluate

    widths = spec.input_widths()
    for t in spec.transitions:
        if t.from_ == state and evaluate(compile_expr(t.cond, widths), env):
            return t
    return None


def _lit(width: int, value: int) -> str:
    return f"{width}'b{value:0{width}b}"


def port_decls(spec: DesignSpec) -> str:
    """fsm_core 必須長這樣的 port list（給 prompt 用，也給 tb 用）。"""
    parts = ["input wire clk", "input wire rst_n"]
    for p in spec.inputs:
        parts.append(f"input wire {f'[{p.width - 1}:0] ' if p.width > 1 else ''}{p.name}")
    for p in spec.outputs:
        parts.append(f"output reg {f'[{p.width - 1}:0] ' if p.width > 1 else ''}{p.name}")
    return ",\n    ".join(parts)


def generate_testbench(spec: DesignSpec, seed: int = 1) -> tuple[str, list[str]]:
    steps, warnings = build_steps(spec, seed)
    state_idx = {s: i for i, s in enumerate(spec.states)}
    L: list[str] = []
    w = L.append
    w("// Auto-generated self-checking testbench (deterministic, derived from DesignSpec).")
    w(f"// Design: {spec.name}   reset state: {spec.reset_state}")
    w("// Transition priority: first listed matching transition wins; otherwise the FSM holds its state.")
    for t in spec.transitions:
        w(f"//   {t.from_} -> {t.to}  when ({t.cond})")
    w("// exp_state encoding (for the waveform viewer): " + ", ".join(f"{i}={s}" for s, i in state_idx.items()))
    w("`timescale 1ns/1ps")
    w("module tb;")
    w("  reg clk = 1'b0;")
    w("  reg rst_n = 1'b0;")
    for p in spec.inputs:
        w(f"  reg {f'[{p.width - 1}:0] ' if p.width > 1 else ''}{p.name} = 0;")
    for p in spec.outputs:
        w(f"  wire {f'[{p.width - 1}:0] ' if p.width > 1 else ''}{p.name};")
    w("  integer errors = 0;")
    w("  integer exp_state = 0;")
    conns = ", ".join([".clk(clk)", ".rst_n(rst_n)"] + [f".{p.name}({p.name})" for p in spec.inputs + spec.outputs])
    w(f"  fsm_core dut ({conns});")
    w("  always #5 clk = ~clk;")
    w("  initial begin #2000000; $display(\"FAIL timeout: simulation did not finish\"); $finish; end")
    w("  initial begin")
    w('    $dumpfile("wave.vcd");')
    w("    $dumpvars(0, tb);")

    def check(i: int, st: Step) -> None:
        exp = st.expected
        w(f"    exp_state = {state_idx[exp]};")
        if not spec.outputs:
            return
        conds = " || ".join(f"{p.name} !== {_lit(p.width, spec.output_value(exp, p.name))}" for p in spec.outputs)
        exp_txt = ", ".join(f"{p.name}={_lit(p.width, spec.output_value(exp, p.name))}" for p in spec.outputs)
        got_fmt = ", ".join(f"{p.name}=%b" for p in spec.outputs)
        got_args = ", ".join(p.name for p in spec.outputs)
        if st.kind == "reset":
            ctx = f"after reset expected state {exp}"
        else:
            ctx = f"in state {st.from_state} with inputs {_fmt_env(st.env, spec)} expected next state {exp}"
        w(f"    if ({conds}) begin")
        w("      errors = errors + 1;")
        w(f'      if (errors <= 6) $display("FAIL step {i}: {ctx} ({exp_txt}), got {got_fmt}", {got_args});')
        w("    end")

    # 重點：reset 釋放後我們停在 negedge 之後（clk=0），下一步要直接給輸入，
    # 不能再等一次 negedge，否則中間會多一個「輸入全 0」的 posedge，FSM 會偷偷多走一步。
    clk_high = False
    for i, st in enumerate(steps):
        w(f"    // step {i}: {st.label}")
        if st.kind == "reset":
            if clk_high:
                w("    @(negedge clk);")
            for p in spec.inputs:
                w(f"    {p.name} = 0;")
            w("    rst_n = 1'b0;")
            w("    @(negedge clk); @(negedge clk);")
            w("    rst_n = 1'b1;")
            w("    #1;")
            clk_high = False
        else:
            if clk_high:
                w("    @(negedge clk);")
            clk_high = True
            for k, v in st.env.items():
                width = spec.input_widths()[k]
                w(f"    {k} = {_lit(width, v)};")
            w("    @(posedge clk); #1;")
        check(i, st)
    w("    @(negedge clk);")
    w('    if (errors == 0) $display("PASS all %0d checks", ' + str(len(steps)) + ");")
    w('    else $display("FAIL %0d of %0d checks mismatched", errors, ' + str(len(steps)) + ");")
    w("    $finish;")
    w("  end")
    w("endmodule")
    return "\n".join(L) + "\n", warnings
