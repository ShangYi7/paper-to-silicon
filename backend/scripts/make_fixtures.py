"""產生 shared/fixtures/：用真的 iverilog 跑出「第一次失敗、第二次通過」的完整 SSE 事件列表。

python -m backend.scripts.make_fixtures
"""
from __future__ import annotations

import difflib
import json
import shutil
import tempfile
from pathlib import Path

from backend import config
from backend.schema import DesignSpec
from backend.sim import run_testbench, trim_sim_log
from backend.tbgen import generate_testbench
from backend.vcd import vcd_to_wavedrom
from backend.wrapper import board_testbench, generate_top, parse_board_output
from backend.sim import compile_and_run

SPEC = {
    "name": "traffic_light",
    "kind": "moore",
    "inputs": [{"name": "go", "width": 1}, {"name": "ped", "width": 1}],
    "outputs": [{"name": "light", "width": 3}],
    "states": ["RED", "GREEN", "YELLOW"],
    "reset_state": "RED",
    "transitions": [
        {"from": "RED", "to": "GREEN", "cond": "go"},
        {"from": "GREEN", "to": "YELLOW", "cond": "ped"},
        {"from": "YELLOW", "to": "RED", "cond": "1"},
    ],
    "state_outputs": {
        "RED": {"light": "3'b100"},
        "GREEN": {"light": "3'b001"},
        "YELLOW": {"light": "3'b010"},
    },
    "board_map": {"go": "btn[0]", "ped": "btn[1]", "light": "led[2:0]"},
    "notes": "Arrow from YELLOW back to RED has no label; assumed unconditional.",
}

V1 = """module fsm_core (
    input wire clk,
    input wire rst_n,
    input wire go,
    input wire ped,
    output reg [2:0] light
);
    localparam RED = 2'd0, GREEN = 2'd1, YELLOW = 2'd2;
    reg [1:0] state, next_state;

    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) state <= RED;
        else state <= next_state;
    end

    always @(*) begin
        next_state = state;
        case (state)
            RED:    if (go)  next_state = GREEN;
            GREEN:  if (ped) next_state = YELLOW;
            YELLOW: next_state = GREEN;
            default: next_state = RED;
        endcase
    end

    always @(*) begin
        case (state)
            RED:    light = 3'b100;
            GREEN:  light = 3'b001;
            YELLOW: light = 3'b010;
            default: light = 3'b100;
        endcase
    end
endmodule
"""

V2 = V1.replace("YELLOW: next_state = GREEN;", "YELLOW: next_state = RED;")


def main() -> None:
    spec = DesignSpec.model_validate(SPEC)
    tb, _ = generate_testbench(spec)
    top, mapping = generate_top(spec)
    spec.board_map = mapping
    out_dir = config.REPO_DIR / "shared" / "fixtures"
    out_dir.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix="p2s_fix_"))
    events: list[dict] = [
        {"type": "stage", "stage": "vision", "attempt": 0},
        {"type": "spec", "spec": spec.to_public(), "warnings": []},
    ]
    prev = ""
    for n, code in enumerate([V1, V2], start=1):
        events.append({"type": "stage", "stage": "rtl" if n == 1 else "repair", "attempt": n})
        (work / "design.v").write_text(code, encoding="utf-8")
        (work / "tb.v").write_text(tb, encoding="utf-8")
        (work / "top.v").write_text(top, encoding="utf-8")
        events.append({"type": "stage", "stage": "sim", "attempt": n})
        res = run_testbench(work)
        diff = "".join(
            difflib.unified_diff(prev.splitlines(True), code.splitlines(True), "previous/design.v", "design.v")
        ) if prev else ""
        events.append({
            "type": "attempt",
            "attempt": n,
            "verilog": code,
            "testbench": tb,
            "compile_log": res.compile_log,
            "sim_log": trim_sim_log(res.sim_log),
            "passed": res.passed,
            "failure_stage": res.failure_stage,
            "diff": diff,
            "duration_s": 6.8 if n == 1 else 4.1,
        })
        prev = code
        print(f"attempt {n}: passed={res.passed}\n{trim_sim_log(res.sim_log)}")
    events.append({"type": "stage", "stage": "done", "attempt": 2})
    events.append({"type": "done", "passed": True, "attempts": 2, "run_id": "fixture-traffic-light"})

    (out_dir / "events.json").write_text(json.dumps(events, indent=2), encoding="utf-8")
    # 也存成真的 SSE 格式，前端 mock server 可以直接回放
    (out_dir / "events.sse").write_text(
        "".join(f"event: message\ndata: {json.dumps(e)}\n\n" for e in events), encoding="utf-8"
    )
    (out_dir / "spec.json").write_text(json.dumps(spec.to_public(), indent=2), encoding="utf-8")
    (out_dir / "top.v").write_text(top, encoding="utf-8")

    wave = vcd_to_wavedrom(work / "wave.vcd", state_names=spec.states,
                           order=["rst_n", "go", "ped", "light", "exp_state"])
    (out_dir / "vcd.json").write_text(json.dumps(wave, indent=2), encoding="utf-8")

    req = {"cycles": 40, "btn_events": [{"cycle": 5, "btn": 0}, {"cycle": 15, "btn": 1}, {"cycle": 25, "btn": 0},
                                        {"cycle": 30, "btn": 1, "duration": 3}]}
    (work / "board_tb.v").write_text(board_testbench(req["cycles"], req["btn_events"]), encoding="utf-8")
    r = compile_and_run(work, ["design.v", "top.v", "board_tb.v"], "board_tb", out_name="board.vvp")
    board = parse_board_output(r.sim_log, req["cycles"])
    assert len(board["led"]) == req["cycles"], r.compile_log + r.sim_log
    (out_dir / "board_request.json").write_text(json.dumps(req, indent=2), encoding="utf-8")
    (out_dir / "board_response.json").write_text(json.dumps(board), encoding="utf-8")
    shutil.rmtree(work, ignore_errors=True)
    print("fixtures written to", out_dir)


if __name__ == "__main__":
    main()
