"""vision spec -> ground truth 的「最少編輯次數」(minimum edit count)。

編輯動作對應確認畫面上的一次操作（frontend/src/lib/specEdit.ts）：
  flip      點一下箭頭，反轉方向
  cond      改一條箭頭的條件
  add_edge  新增一條箭頭
  del_edge  刪除一條箭頭
  rename    改 state 名稱
  add_state / del_state
  reset     換 reset state
  port      新增／刪除一個 input 或 output，或改它的寬度
  output    改某個 state 的某個 output 值

比較的是「行為」不是字面：每條箭頭用「實際生效的條件真值表」表示（first-match 優先順序已套用），
所以 `x == 1'b0` 和 `!x` 視為同一個條件。同一對 (from, to) 的多條 transition 合成一條箭頭，跟畫面一致。
"""
from __future__ import annotations

import itertools
from dataclasses import dataclass, field

from backend.expr import ExprError, compile_expr, evaluate
from backend.schema import DesignSpec
from backend.tbgen import all_vectors

COST_UNMATCHED = 1  # 多的箭頭刪掉、少的箭頭補上，各一次


@dataclass
class Edge:
    src: str
    dst: str
    truth: frozenset  # 讓這條箭頭生效的 input 向量 index


@dataclass
class EditScript:
    edits: list[tuple[str, str]] = field(default_factory=list)  # (kind, 說明)
    state_map: dict[str, str] = field(default_factory=dict)  # vision state -> ground-truth state
    matched: list[tuple[Edge | None, Edge | None, int]] = field(default_factory=list)

    @property
    def count(self) -> int:
        return len(self.edits)

    def by_kind(self) -> dict[str, int]:
        out: dict[str, int] = {}
        for k, _ in self.edits:
            out[k] = out.get(k, 0) + 1
        return out


def _vectors(a: DesignSpec, b: DesignSpec) -> list[dict[str, int]]:
    """兩邊 input 的聯集（寬度取大）下的所有輸入向量。"""
    widths = dict(b.input_widths())
    for k, w in a.input_widths().items():
        widths[k] = max(w, widths.get(k, 0))
    probe = DesignSpec.model_validate({"states": ["S"], "reset_state": "S",
                                       "inputs": [{"name": k, "width": w} for k, w in widths.items()]})
    return all_vectors(probe)


def effective_edges(spec: DesignSpec, vecs: list[dict[str, int]], rename: dict[str, str] | None = None) -> list[Edge]:
    rename = rename or {}
    pairs: dict[tuple[str, str], set[int]] = {}
    for s in spec.states:
        for i, v in enumerate(vecs):
            env = {k: v.get(k, 0) for k in spec.input_widths()}
            nxt = spec.next_state(s, env)
            if nxt != s:
                pairs.setdefault((rename.get(s, s), rename.get(nxt, nxt)), set()).add(i)
    return [Edge(a, b, frozenset(t)) for (a, b), t in sorted(pairs.items())]


def _pair_cost(v: Edge, g: Edge) -> int | None:
    if (v.src, v.dst) == (g.src, g.dst):
        return 0 if v.truth == g.truth else 1
    if (v.src, v.dst) == (g.dst, g.src):
        return 1 if v.truth == g.truth else 2
    return None


def match_edges(ve: list[Edge], ge: list[Edge]) -> tuple[int, list[tuple[Edge | None, Edge | None, int]]]:
    """最小成本配對（bitmask DP，箭頭數 ≤ 16；更多時退回貪婪法）。"""
    n, m = len(ve), len(ge)
    if m > 16:
        return _greedy(ve, ge)
    INF = 10 ** 9
    # dp[i][mask] = 前 i 條 vision 箭頭、已用掉 ground-truth 子集 mask 的最小成本
    dp = [[INF] * (1 << m) for _ in range(n + 1)]
    choice: dict[tuple[int, int], tuple[int, int]] = {}
    dp[0][0] = 0
    for i in range(n):
        for mask in range(1 << m):
            cur = dp[i][mask]
            if cur >= INF:
                continue
            if cur + COST_UNMATCHED < dp[i + 1][mask]:  # 刪掉 vision 的第 i 條
                dp[i + 1][mask] = cur + COST_UNMATCHED
                choice[(i + 1, mask)] = (mask, -1)
            for j in range(m):
                if mask >> j & 1:
                    continue
                c = _pair_cost(ve[i], ge[j])
                if c is None or c >= 2 * COST_UNMATCHED:
                    continue  # 刪掉再加一樣是 2，不如當成兩次獨立編輯
                nm = mask | 1 << j
                if cur + c < dp[i + 1][nm]:
                    dp[i + 1][nm] = cur + c
                    choice[(i + 1, nm)] = (mask, j)
    best, best_mask = INF, 0
    for mask in range(1 << m):
        total = dp[n][mask] + COST_UNMATCHED * (m - bin(mask).count("1"))
        if total < best:
            best, best_mask = total, mask
    pairs: list[tuple[Edge | None, Edge | None, int]] = []
    mask = best_mask
    for i in range(n, 0, -1):
        prev, j = choice[(i, mask)]
        if j < 0:
            pairs.append((ve[i - 1], None, COST_UNMATCHED))
        else:
            pairs.append((ve[i - 1], ge[j], _pair_cost(ve[i - 1], ge[j]) or 0))
        mask = prev
    for j in range(m):
        if not best_mask >> j & 1:
            pairs.append((None, ge[j], COST_UNMATCHED))
    return best, pairs[::-1]


def _greedy(ve: list[Edge], ge: list[Edge]):
    used: set[int] = set()
    pairs: list[tuple[Edge | None, Edge | None, int]] = []
    total = 0
    for v in ve:
        best = None
        for j, g in enumerate(ge):
            c = _pair_cost(v, g)
            if j not in used and c is not None and c < 2 and (best is None or c < best[1]):
                best = (j, c)
        if best is None:
            pairs.append((v, None, 1))
            total += 1
        else:
            used.add(best[0])
            pairs.append((v, ge[best[0]], best[1]))
            total += best[1]
    for j, g in enumerate(ge):
        if j not in used:
            pairs.append((None, g, 1))
            total += 1
    return total, pairs


def _state_maps(vs: list[str], gs: list[str]):
    """候選的 state 對應：同名的直接對上，剩下的試所有配法（剩 ≤ 6 個），否則照順序。"""
    common = [s for s in vs if s in gs]
    rv = [s for s in vs if s not in gs]
    rg = [s for s in gs if s not in vs]
    base = {s: s for s in common}
    if not rv or not rg:
        yield dict(base)
        return
    k = min(len(rv), len(rg))
    if max(len(rv), len(rg)) > 6:
        yield {**base, **dict(zip(rv[:k], rg[:k]))}
        return
    for chosen_v in itertools.permutations(rv, k):
        for chosen_g in itertools.combinations(rg, k):
            yield {**base, **dict(zip(chosen_v, chosen_g))}


def min_edits(vision: DesignSpec, gt: DesignSpec) -> EditScript:
    vecs = _vectors(vision, gt)
    ge = effective_edges(gt, vecs)
    best: EditScript | None = None
    for smap in _state_maps(vision.states, gt.states):
        script = EditScript(state_map=smap)
        for v, g in smap.items():
            if v != g:
                script.edits.append(("rename", f"rename state {v} -> {g}"))
        for v in vision.states:
            if v not in smap:
                script.edits.append(("del_state", f"delete state {v}"))
        for g in gt.states:
            if g not in smap.values():
                script.edits.append(("add_state", f"add state {g}"))
        if smap.get(vision.reset_state) != gt.reset_state:
            script.edits.append(("reset", f"set reset state to {gt.reset_state}"))
        # vision 裡被刪掉的 state，用一個不存在的名字代表，讓它的箭頭一定被算成「刪除」
        rename = {s: smap.get(s, f"__deleted_{s}") for s in vision.states}
        ve = effective_edges(vision, vecs, rename)
        _, pairs = match_edges(ve, ge)
        script.matched = pairs
        for v, g, c in pairs:
            if v is not None and g is None:
                script.edits.append(("del_edge", f"delete arrow {v.src} -> {v.dst}"))
            elif v is None and g is not None:
                script.edits.append(("add_edge", f"add arrow {g.src} -> {g.dst}"))
            elif v is not None and g is not None:
                flipped = (v.src, v.dst) != (g.src, g.dst)
                if flipped:
                    script.edits.append(("flip", f"flip arrow {v.src} -> {v.dst}"))
                if v.truth != g.truth:
                    script.edits.append(("cond", f"edit condition on {g.src} -> {g.dst}"))
        _port_edits(vision, gt, smap, script)
        if best is None or script.count < best.count:
            best = script
    assert best is not None
    return best


def _port_edits(vision: DesignSpec, gt: DesignSpec, smap: dict[str, str], script: EditScript) -> None:
    for kind, va, ga in (("input", vision.inputs, gt.inputs), ("output", vision.outputs, gt.outputs)):
        vw = {p.name: p.width for p in va}
        gw = {p.name: p.width for p in ga}
        for name in vw.keys() - gw.keys():
            script.edits.append(("port", f"delete {kind} {name}"))
        for name in gw.keys() - vw.keys():
            script.edits.append(("port", f"add {kind} {name}[{gw[name]}]"))
        for name in vw.keys() & gw.keys():
            if vw[name] != gw[name]:
                script.edits.append(("port", f"set {kind} {name} width {vw[name]} -> {gw[name]}"))
    inv = {g: v for v, g in smap.items()}
    v_outs = {p.name for p in vision.outputs}
    for g in gt.states:
        v = inv.get(g)
        for p in gt.outputs:
            want = gt.output_value(g, p.name)
            have = vision.output_value(v, p.name) if v is not None and p.name in v_outs else 0
            if want != have:
                script.edits.append(("output", f"set {g}.{p.name} = {want}"))


def _truth_of(cond: str, widths: dict[str, int], vecs: list[dict[str, int]]) -> frozenset:
    node = compile_expr(cond, widths)
    return frozenset(i for i, v in enumerate(vecs) if evaluate(node, {k: v.get(k, 0) for k in widths}))


def _cond_for(truth: frozenset, candidates: list[str], widths: dict[str, int], vecs: list[dict[str, int]]) -> str:
    """寫出「剛好在 truth 這些輸入下成立」的條件：先試 ground truth 的寫法，不行就用 minterm 的 OR。"""
    if len(truth) == len(vecs):
        return "1"
    for c in candidates:
        try:
            if _truth_of(c, widths, vecs) == truth:
                return c
        except ExprError:
            pass

    def lit(name: str, width: int, value: int) -> str:
        if width == 1:
            return name if value else f"!{name}"
        return f"{name} == {width}'d{value}"

    terms = [" && ".join(lit(k, w, vecs[i][k]) for k, w in widths.items()) for i in sorted(truth)]
    return " || ".join(f"({t})" for t in terms)


def apply_script(vision: DesignSpec, gt: DesignSpec, script: EditScript) -> DesignSpec:
    """照最少編輯的結果做出「人修正過」的 spec。

    沒有任何箭頭變動的 state：保留 vision 原本的寫法。有變動的 state：每條箭頭都寫成「實際生效的條件」，
    彼此不重疊，所以 first-match 的順序不影響結果（使用者在畫面上改條件時，也是寫這個 state 真正要的條件）。
    """
    smap = script.state_map
    vecs = _vectors(vision, gt)
    widths = gt.input_widths()
    gt_conds: dict[tuple[str, str], list[str]] = {}
    for t in gt.transitions:
        gt_conds.setdefault((t.from_, t.to), []).append(t.cond)
    changed_src = {g.src if g is not None else v.src for v, g, c in script.matched if c != 0}
    transitions = []
    for t in vision.transitions:  # 沒變動的 state：原樣保留
        a, b = smap.get(t.from_), smap.get(t.to)
        if a is not None and b is not None and a not in changed_src:
            transitions.append({"from": a, "to": b, "cond": t.cond})
    for v, g, c in script.matched:  # 有變動的 state：每條正確的箭頭寫成生效條件
        if g is not None and g.src in changed_src:
            transitions.append({"from": g.src, "to": g.dst,
                                "cond": _cond_for(g.truth, gt_conds.get((g.src, g.dst), []), widths, vecs)})
    return DesignSpec.model_validate({
        "name": vision.name, "kind": vision.kind,
        "inputs": [p.model_dump() for p in gt.inputs], "outputs": [p.model_dump() for p in gt.outputs],
        "states": list(gt.states), "reset_state": gt.reset_state, "transitions": transitions,
        "state_outputs": gt.state_outputs, "notes": "human-corrected (eval)",
    })
