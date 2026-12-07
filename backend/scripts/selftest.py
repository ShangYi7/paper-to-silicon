"""離線自我測試（不需要 Ollama）：用模板產生參考 RTL，確認 tbgen / wrapper / sim 對每個 ground-truth spec 都會 PASS，
並且故意弄壞的 RTL 會 FAIL。

python -m backend.scripts.selftest
"""
from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

from backend import config
from backend.expr import compile_expr, to_verilog
from backend.schema import DesignSpec
from backend.sim import check_top_compiles, run_testbench
from backend.tbgen import generate_testbench, port_decls
from backend.wrapper import generate_top


def reference_rtl(spec: DesignSpec, bug: bool = False) -> str:
    n = len(spec.states)
    w = max(1, (n - 1).bit_length())
    L = [f"module fsm_core (\n    {port_decls(spec)}\n);"]
    for i, s in enumerate(spec.states):
        L.append(f"  localparam {s} = {w}'d{i};")
    L.append(f"  reg [{w - 1}:0] state, next_state;")
    L.append(f"  always @(posedge clk or negedge rst_n) if (!rst_n) state <= {spec.reset_state}; else state <= next_state;")
    L.append("  always @(*) begin\n    next_state = state;\n    case (state)")
    widths = spec.input_widths()
    for s in spec.states:
        ts = [t for t in spec.transitions if t.from_ == s]
        if bug and ts:
            ts = ts[::-1]  # 故意顛倒優先順序 / 或 target
            ts = [type(ts[0]).model_validate({"from": ts[0].from_, "to": spec.reset_state if ts[0].to != spec.reset_state else spec.states[-1], "cond": ts[0].cond})] + ts[1:]
        body = " else ".join(f"if ({to_verilog(compile_expr(t.cond, widths))}) next_state = {t.to};" for t in ts)
        L.append(f"      {s}: begin {body} end")
    L.append(f"      default: next_state = {spec.reset_state};\n    endcase\n  end")
    L.append("  always @(*) begin\n    case (state)")
    for s in spec.states + ["default"]:
        src = spec.reset_state if s == "default" else s
        assigns = " ".join(f"{p.name} = {p.width}'d{spec.output_value(src, p.name)};" for p in spec.outputs)
        L.append(f"      {s}: begin {assigns} end")
    L.append("    endcase\n  end\nendmodule")
    return "\n".join(L) + "\n"


def main() -> int:
    files = sorted((config.REPO_DIR / "eval" / "sketches").rglob("*.json"))
    bad = 0
    for f in files:
        spec = DesignSpec.model_validate(json.loads(f.read_text(encoding="utf-8")))
        work = Path(tempfile.mkdtemp(prefix="selftest_"))
        tb, warn = generate_testbench(spec)
        top, _ = generate_top(spec)
        (work / "tb.v").write_text(tb)
        (work / "top.v").write_text(top)
        (work / "design.v").write_text(reference_rtl(spec))
        good = run_testbench(work)
        topc = check_top_compiles(work)
        (work / "design.v").write_text(reference_rtl(spec, bug=True))
        broken = run_testbench(work)
        ok = good.passed and topc.compiled and not broken.passed
        bad += not ok
        print(f"{'OK ' if ok else 'BAD'} {f.stem:20s} ref_pass={good.passed} top_ok={topc.compiled} "
              f"bug_detected={not broken.passed} warnings={warn}")
        if not ok:
            print(good.compile_log, good.sim_log[:800], topc.compile_log)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
