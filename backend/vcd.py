"""VCD -> WaveDrom JSON。只取 tb 頂層的訊號，每個 clock cycle 取樣一次（在 posedge 之後）。"""
from __future__ import annotations

from pathlib import Path


def parse_vcd(path: Path) -> tuple[dict[str, tuple[str, int]], dict[str, list[tuple[int, str]]]]:
    """回傳 (signals: id -> (name, width), changes: id -> [(time, value)])，只收 scope 'tb' 第一層。"""
    signals: dict[str, tuple[str, int]] = {}
    changes: dict[str, list[tuple[int, str]]] = {}
    scope: list[str] = []
    t = 0
    in_defs = True
    for raw in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw.strip()
        if not line:
            continue
        if in_defs:
            parts = line.split()
            if parts[0] == "$scope":
                scope.append(parts[2])
            elif parts[0] == "$upscope":
                scope.pop()
            elif parts[0] == "$var" and scope == ["tb"]:
                width, ident, name = int(parts[2]), parts[3], parts[4]
                if ident not in signals:
                    signals[ident] = (name, width)
                    changes[ident] = []
            elif parts[0] == "$enddefinitions":
                in_defs = False
            continue
        if line[0] == "#":
            t = int(line[1:])
        elif line[0] in "01xzXZ" and len(line) >= 2:
            ident = line[1:]
            if ident in changes:
                changes[ident].append((t, line[0].lower()))
        elif line[0] in "bB":
            val, ident = line[1:].split()
            if ident in changes:
                changes[ident].append((t, val.lower()))
    return signals, changes


def _value_at(chg: list[tuple[int, str]], t: int) -> str:
    v = "x"
    for ct, cv in chg:
        if ct > t:
            break
        v = cv
    return v


def vcd_to_wavedrom(
    path: Path,
    max_cycles: int = 48,
    period: int = 10000,
    state_names: list[str] | None = None,
    order: list[str] | None = None,
) -> dict:
    """period 單位是 VCD timescale（tb 用 `timescale 1ns/1ps` -> 1ps，所以 10ns clock = 10000）。"""
    signals, changes = parse_vcd(path)
    by_name = {name: ident for ident, (name, _) in signals.items()}
    names = [n for n in (order or []) if n in by_name] + sorted(
        n for n in by_name if n not in (order or []) and n not in ("clk", "errors")
    )
    end_t = max((c[-1][0] for c in changes.values() if c), default=0)
    n_cycles = min(max_cycles, max(1, end_t // period))
    sample_times = [k * period + period // 2 + 1000 for k in range(n_cycles)]  # posedge 在 5ns，#1 之後取樣

    out = [{"name": "clk", "wave": "p" + "." * (n_cycles - 1)}]
    for name in names:
        if name == "clk":
            continue
        ident = by_name[name]
        width = signals[ident][1]
        vals = [_value_at(changes[ident], t) for t in sample_times]
        wave, data, prev = "", [], None
        for v in vals:
            if v == prev:
                wave += "."
                continue
            prev = v
            if width == 1 and name != "exp_state":
                wave += v if v in "01" else "x"
            elif "x" in v or "z" in v:
                wave += "x"
            else:
                wave += "="
                iv = int(v, 2)
                if name == "exp_state" and state_names and iv < len(state_names):
                    data.append(state_names[iv])
                else:
                    data.append(f"{iv:X}" if width > 4 else f"{iv:0{width}b}")
        sig = {"name": name, "wave": wave}
        if data:
            sig["data"] = data
        out.append(sig)
    return {"signal": out, "config": {"hscale": 1}, "head": {"text": "testbench (first %d cycles)" % n_cycles}}
