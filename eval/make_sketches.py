"""產生合成的「手繪風」FSM 草圖 + ground-truth DesignSpec JSON。

python eval/make_sketches.py   （在 repo 根目錄，用 backend venv）
輸出：eval/sketches/synthetic/<name>.png 與 <name>.json
真實手機照片請放 eval/sketches/real/<name>.jpg + <name>.json（同樣格式）。
"""
from __future__ import annotations

import json
import math
import random
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib import font_manager  # noqa: E402
from matplotlib.patches import Circle, FancyArrowPatch  # noqa: E402
from PIL import Image, ImageEnhance, ImageFilter  # noqa: E402

OUT = Path(__file__).resolve().parent / "sketches" / "synthetic"

FONTS = [r"C:\Windows\Fonts\Inkfree.ttf", r"C:\Windows\Fonts\segoepr.ttf", r"C:\Windows\Fonts\LHANDW.TTF",
         r"C:\Windows\Fonts\comic.ttf"]


def T(f, t, c="1", label=None):
    d = {"from": f, "to": t, "cond": c}
    if label is not None:
        d["_label"] = label  # 畫在圖上的文字（跟 cond 寫法不同，例如 go=0）
    return d


# difficulty: easy / medium / hard
DESIGNS: list[dict] = [
    dict(name="traffic_light", difficulty="easy",
         inputs=[("go", 1), ("ped", 1)], outputs=[("light", 3)],
         states=["RED", "GREEN", "YELLOW"], reset="RED",
         transitions=[T("RED", "GREEN", "go"), T("GREEN", "YELLOW", "ped"), T("YELLOW", "RED", "1", "")],
         outs={"RED": {"light": "3'b100"}, "GREEN": {"light": "3'b001"}, "YELLOW": {"light": "3'b010"}}),
    dict(name="toggle", difficulty="easy",
         inputs=[("btn", 1)], outputs=[("led", 1)],
         states=["OFF", "ON"], reset="OFF",
         transitions=[T("OFF", "ON", "btn"), T("ON", "OFF", "btn")],
         outs={"OFF": {"led": "1'b0"}, "ON": {"led": "1'b1"}}),
    dict(name="seq_101", difficulty="medium",
         inputs=[("x", 1)], outputs=[("z", 1)],
         states=["S0", "S1", "S10", "S101"], reset="S0",
         transitions=[T("S0", "S1", "x"), T("S1", "S10", "!x", "x=0"), T("S10", "S101", "x"),
                      T("S10", "S0", "!x", "x=0"), T("S101", "S1", "x"), T("S101", "S10", "!x", "x=0")],
         outs={"S0": {"z": "1'b0"}, "S1": {"z": "1'b0"}, "S10": {"z": "1'b0"}, "S101": {"z": "1'b1"}}),
    dict(name="mod4_counter", difficulty="easy",
         inputs=[("en", 1)], outputs=[("count", 2)],
         states=["C0", "C1", "C2", "C3"], reset="C0",
         transitions=[T("C0", "C1", "en"), T("C1", "C2", "en"), T("C2", "C3", "en"), T("C3", "C0", "en")],
         outs={"C0": {"count": "2'b00"}, "C1": {"count": "2'b01"}, "C2": {"count": "2'b10"},
               "C3": {"count": "2'b11"}}),
    dict(name="vending", difficulty="medium",
         inputs=[("coin", 1)], outputs=[("vend", 1)],
         states=["IDLE", "FIVE", "TEN", "VEND"], reset="IDLE",
         transitions=[T("IDLE", "FIVE", "coin"), T("FIVE", "TEN", "coin"), T("TEN", "VEND", "coin"),
                      T("VEND", "IDLE", "1", "")],
         outs={"IDLE": {"vend": "1'b0"}, "FIVE": {"vend": "1'b0"}, "TEN": {"vend": "1'b0"},
               "VEND": {"vend": "1'b1"}}),
    dict(name="door", difficulty="medium",
         inputs=[("open", 1), ("close", 1)], outputs=[("motor", 2)],
         states=["CLOSED", "OPENING", "OPENED", "CLOSING"], reset="CLOSED",
         transitions=[T("CLOSED", "OPENING", "open"), T("OPENING", "OPENED", "1", ""),
                      T("OPENED", "CLOSING", "close"), T("CLOSING", "CLOSED", "1", "")],
         outs={"CLOSED": {"motor": "2'b00"}, "OPENING": {"motor": "2'b01"}, "OPENED": {"motor": "2'b00"},
               "CLOSING": {"motor": "2'b10"}}),
    dict(name="edge_detect", difficulty="easy",
         inputs=[("btn", 1)], outputs=[("pulse", 1)],
         states=["IDLE", "EDGE", "HOLD"], reset="IDLE",
         transitions=[T("IDLE", "EDGE", "btn"), T("EDGE", "HOLD", "btn"), T("EDGE", "IDLE", "!btn", "btn=0"),
                      T("HOLD", "IDLE", "!btn", "btn=0")],
         outs={"IDLE": {"pulse": "1'b0"}, "EDGE": {"pulse": "1'b1"}, "HOLD": {"pulse": "1'b0"}}),
    dict(name="washer", difficulty="medium",
         inputs=[("start", 1), ("done", 1)], outputs=[("phase", 2)],
         states=["IDLE", "FILL", "WASH", "SPIN"], reset="IDLE",
         transitions=[T("IDLE", "FILL", "start"), T("FILL", "WASH", "done"), T("WASH", "SPIN", "done"),
                      T("SPIN", "IDLE", "done")],
         outs={"IDLE": {"phase": "2'b00"}, "FILL": {"phase": "2'b01"}, "WASH": {"phase": "2'b10"},
               "SPIN": {"phase": "2'b11"}}),
    dict(name="ones_detector", difficulty="medium",
         inputs=[("x", 1)], outputs=[("y", 1)],
         states=["A", "B", "C"], reset="A",
         transitions=[T("A", "B", "x"), T("B", "C", "x"), T("B", "A", "!x", "x=0"), T("C", "A", "!x", "x=0")],
         outs={"A": {"y": "1'b0"}, "B": {"y": "1'b0"}, "C": {"y": "1'b1"}}),
    # ---- hard / messy cases (honest failure cases) ----
    dict(name="game_ctrl", difficulty="hard", layout="random", noise=0.10, rotate=9,
         inputs=[("start", 1), ("pause", 1), ("hit", 1)], outputs=[("mode", 3)],
         states=["IDLE", "PLAY", "PAUSE", "OVER", "WIN"], reset="IDLE",
         transitions=[T("IDLE", "PLAY", "start"), T("PLAY", "PAUSE", "pause"), T("PAUSE", "PLAY", "start"),
                      T("PLAY", "OVER", "hit"), T("PLAY", "WIN", "start && !hit", "start & !hit"),
                      T("OVER", "IDLE", "start"), T("WIN", "IDLE", "start")],
         outs={"IDLE": {"mode": "3'b000"}, "PLAY": {"mode": "3'b001"}, "PAUSE": {"mode": "3'b010"},
               "OVER": {"mode": "3'b100"}, "WIN": {"mode": "3'b111"}}),
    dict(name="combo_lock", difficulty="hard", noise=0.08, rotate=-7, label_jitter=0.35,
         inputs=[("key", 2)], outputs=[("unlock", 1), ("err", 1)],
         states=["LOCKED", "K1", "K2", "OPEN", "ALARM"], reset="LOCKED",
         transitions=[T("LOCKED", "K1", "key == 2'b10", "key=10"), T("K1", "K2", "key == 2'b01", "key=01"),
                      T("K1", "ALARM", "key == 2'b11", "key=11"), T("K2", "OPEN", "key == 2'b11", "key=11"),
                      T("K2", "ALARM", "key == 2'b10", "key=10"), T("OPEN", "LOCKED", "key == 2'b00", "key=00"),
                      T("ALARM", "LOCKED", "key == 2'b00", "key=00")],
         outs={"LOCKED": {"unlock": "1'b0", "err": "1'b0"}, "K1": {"unlock": "1'b0", "err": "1'b0"},
               "K2": {"unlock": "1'b0", "err": "1'b0"}, "OPEN": {"unlock": "1'b1", "err": "1'b0"},
               "ALARM": {"unlock": "1'b0", "err": "1'b1"}}),
    dict(name="updown_gray", difficulty="hard", layout="random", noise=0.14, rotate=13, no_reset_mark=True,
         label_jitter=0.5, contrast=0.55,
         inputs=[("up", 1)], outputs=[("g", 2)],
         states=["G0", "G1", "G3", "G2"], reset="G0",
         transitions=[T("G0", "G1", "up"), T("G1", "G3", "up"), T("G3", "G2", "up"), T("G2", "G0", "up"),
                      T("G0", "G2", "!up", "up=0"), T("G2", "G3", "!up", "up=0"), T("G3", "G1", "!up", "up=0"),
                      T("G1", "G0", "!up", "up=0")],
         outs={"G0": {"g": "2'b00"}, "G1": {"g": "2'b01"}, "G3": {"g": "2'b11"}, "G2": {"g": "2'b10"}}),
]


def gt_spec(d: dict) -> dict:
    return {
        "name": d["name"],
        "kind": "moore",
        "inputs": [{"name": n, "width": w} for n, w in d["inputs"]],
        "outputs": [{"name": n, "width": w} for n, w in d["outputs"]],
        "states": d["states"],
        "reset_state": d["reset"],
        "transitions": [{k: v for k, v in t.items() if not k.startswith("_")} for t in d["transitions"]],
        "state_outputs": d["outs"],
        "board_map": {},
        "notes": "",
        "_difficulty": d["difficulty"],
    }


def _fmt_val(v: str) -> str:
    """3'b100 -> 100（手寫時通常只寫數字）。"""
    return v.split("'b")[-1] if "'b" in v else v


def render(d: dict, rng: random.Random, path: Path) -> None:
    font = font_manager.FontProperties(fname=rng.choice([f for f in FONTS if Path(f).exists()]))
    n = len(d["states"])
    if d.get("layout") == "random":
        pts = []
        while len(pts) < n:
            p = (rng.uniform(-1.1, 1.1), rng.uniform(-0.8, 0.8))
            if all(math.dist(p, q) > 0.75 for q in pts):
                pts.append(p)
    else:
        off = rng.uniform(0, 2 * math.pi)
        pts = [(1.0 * math.cos(off + 2 * math.pi * i / n), 0.75 * math.sin(off + 2 * math.pi * i / n))
               for i in range(n)]
    pos = dict(zip(d["states"], pts))
    r = 0.27
    with plt.xkcd(scale=1.2, length=90, randomness=3):
        fig, ax = plt.subplots(figsize=(8, 6), dpi=110)
        ax.set_xlim(-1.5, 1.5)
        ax.set_ylim(-1.12, 1.12)
        ax.set_aspect("equal")
        ax.axis("off")
        ink = rng.choice(["#1a1a1a", "#1b2a6b", "#222244"])
        for s, (x, y) in pos.items():
            ax.add_patch(Circle((x, y), r, fill=False, lw=2, ec=ink))
            outs = d["outs"].get(s, {})
            out_txt = "\n".join(f"{k}={_fmt_val(v)}" for k, v in outs.items())
            ax.text(x, y + 0.06, s, ha="center", va="center", fontproperties=font, fontsize=13, color=ink)
            ax.text(x, y - 0.11, out_txt, ha="center", va="center", fontproperties=font,
                    fontsize=9 if len(outs) > 1 else 10, color=ink)
        if not d.get("no_reset_mark"):
            x, y = pos[d["reset"]]
            ang = math.atan2(y, x)
            sx, sy = x + 0.7 * math.cos(ang), y + 0.7 * math.sin(ang)
            ax.add_patch(FancyArrowPatch((sx, sy), (x + r * math.cos(ang), y + r * math.sin(ang)),
                                         arrowstyle="-|>", mutation_scale=16, lw=1.8, color=ink))
            ax.text(sx, sy + 0.07, "reset", ha="center", fontproperties=font, fontsize=11, color=ink)
        pairs = {(t["from"], t["to"]) for t in d["transitions"]}
        jitter = d.get("label_jitter", 0.08)
        for t in d["transitions"]:
            (x1, y1), (x2, y2) = pos[t["from"]], pos[t["to"]]
            ang = math.atan2(y2 - y1, x2 - x1)
            rad = 0.25 if (t["to"], t["from"]) in pairs else rng.uniform(-0.12, 0.12)
            a = FancyArrowPatch((x1 + r * math.cos(ang + 0.25), y1 + r * math.sin(ang + 0.25)),
                                (x2 - r * math.cos(ang - 0.25), y2 - r * math.sin(ang - 0.25)),
                                connectionstyle=f"arc3,rad={rad}", arrowstyle="-|>", mutation_scale=16,
                                lw=1.6, color=ink)
            ax.add_patch(a)
            label = t.get("_label", t["cond"])
            if label in ("1", ""):
                continue
            mx, my = (x1 + x2) / 2, (y1 + y2) / 2
            nx, ny = -(y2 - y1), (x2 - x1)
            norm = math.hypot(nx, ny) or 1
            off = 0.5 * rad * math.hypot(x2 - x1, y2 - y1) + 0.09
            lx = mx - nx / norm * off + rng.uniform(-jitter, jitter)
            ly = my - ny / norm * off + rng.uniform(-jitter, jitter)
            ax.text(lx, ly, label, ha="center", va="center", fontproperties=font, fontsize=11, color=ink)
        if d["difficulty"] == "hard":  # 塗鴉、劃掉的字
            for _ in range(3):
                x0, y0 = rng.uniform(-1.5, 1.5), rng.uniform(-1.2, 1.2)
                ax.plot([x0, x0 + rng.uniform(-0.3, 0.3)], [y0, y0 + rng.uniform(-0.2, 0.2)], color=ink, lw=1)
        fig.savefig(path.with_suffix(".tmp.png"), facecolor="white")
        plt.close(fig)
    _photo_effects(path.with_suffix(".tmp.png"), path, d, rng)


def _photo_effects(src: Path, dst: Path, d: dict, rng: random.Random) -> None:
    img = Image.open(src).convert("L")
    src.unlink()
    rot = d.get("rotate", rng.uniform(-3, 3))
    img = img.rotate(rot, resample=Image.BICUBIC, expand=True, fillcolor=255)
    arr = np.asarray(img).astype(np.float32) / 255.0
    h, w = arr.shape
    # 紙張不均勻光照 (uneven lighting) + 雜訊
    yy, xx = np.mgrid[0:h, 0:w]
    light = 0.9 + 0.1 * np.cos((xx / w - rng.random()) * 2.5) * np.cos((yy / h - rng.random()) * 2)
    contrast = d.get("contrast", 1.0)
    arr = 1 - (1 - arr) * contrast
    arr = arr * light + np.random.default_rng(rng.randrange(1 << 30)).normal(0, d.get("noise", 0.04), arr.shape)
    arr = np.clip(arr, 0, 1)
    rgb = np.stack([arr * 0.98, arr * 0.96, arr * 0.90], axis=-1)  # 偏黃紙色
    out = Image.fromarray((rgb * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))
    out = ImageEnhance.Sharpness(out).enhance(0.8)
    out.save(dst, quality=85) if dst.suffix == ".jpg" else out.save(dst)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for i, d in enumerate(DESIGNS):
        rng = random.Random(1000 + i)
        render(d, rng, OUT / f"{i + 1:02d}_{d['name']}.png")
        (OUT / f"{i + 1:02d}_{d['name']}.json").write_text(json.dumps(gt_spec(d), indent=2), encoding="utf-8")
        print("wrote", d["name"])


if __name__ == "__main__":
    main()
