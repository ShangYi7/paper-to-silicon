"""極小的 Verilog 布林運算式 parser / evaluator。

用途：把 DesignSpec 的 transition `cond`（例如 `go && !stop`、`mode == 2'b01`）
在 Python 裡算出真假，讓我們能「決定性地 (deterministically)」產生 testbench 與 golden model。
支援：識別字、bit-select `x[1]`、sized/unsized 數字、! ~ & | ^ && || == != < > <= >= 與括號。
"""
from __future__ import annotations

import re
from dataclasses import dataclass

_TOKEN_RE = re.compile(
    r"""
    (?P<ws>\s+)
  | (?P<num>\d*'[sS]?[bBhHdDoO][0-9a-fA-F_xXzZ]+|\d+)
  | (?P<op>&&|\|\||==|!=|<=|>=|[()!~&|^<>\[\]])
  | (?P<id>[A-Za-z_][A-Za-z0-9_]*)
    """,
    re.VERBOSE,
)

# 視覺模型常寫出自然語言版本，先正規化成 Verilog 運算子
_WORD_OPS = {"and": "&&", "or": "||", "not": "!", "true": "1", "false": "0"}


class ExprError(ValueError):
    pass


def parse_literal(text: str) -> tuple[int, int | None]:
    """解析 Verilog 數字常數，回傳 (value, width)；width=None 代表 unsized。"""
    t = text.strip().replace("_", "")
    if re.fullmatch(r"\d+", t):
        return int(t), None
    m = re.fullmatch(r"(\d*)'[sS]?([bBhHdDoO])([0-9a-fA-F]+)", t)
    if not m:
        raise ExprError(f"bad literal {text!r}")
    width = int(m.group(1)) if m.group(1) else None
    base = {"b": 2, "h": 16, "d": 10, "o": 8}[m.group(2).lower()]
    return int(m.group(3), base), width


def tokenize(src: str) -> list[str]:
    tokens: list[str] = []
    pos = 0
    while pos < len(src):
        m = _TOKEN_RE.match(src, pos)
        if not m:
            raise ExprError(f"unexpected character {src[pos]!r} in {src!r}")
        pos = m.end()
        if m.lastgroup == "ws":
            continue
        tok = m.group()
        if m.lastgroup == "id" and tok.lower() in _WORD_OPS:
            tok = _WORD_OPS[tok.lower()]
        tokens.append(tok)
    return tokens


# precedence：數字越大越緊
_BINOPS = {
    "||": 1,
    "&&": 2,
    "|": 3,
    "^": 4,
    "&": 5,
    "==": 6,
    "!=": 6,
    "<": 7,
    ">": 7,
    "<=": 7,
    ">=": 7,
}


@dataclass
class Node:
    op: str
    args: tuple
    width: int = 1


class _Parser:
    def __init__(self, tokens: list[str], widths: dict[str, int]):
        self.toks = tokens
        self.i = 0
        self.widths = widths

    def peek(self) -> str | None:
        return self.toks[self.i] if self.i < len(self.toks) else None

    def take(self, expect: str | None = None) -> str:
        tok = self.peek()
        if tok is None or (expect is not None and tok != expect):
            raise ExprError(f"expected {expect or 'token'}, got {tok!r}")
        self.i += 1
        return tok

    def parse(self) -> Node:
        node = self.binary(1)
        if self.peek() is not None:
            raise ExprError(f"trailing token {self.peek()!r}")
        return node

    def binary(self, min_prec: int) -> Node:
        left = self.unary()
        while True:
            op = self.peek()
            prec = _BINOPS.get(op or "")
            if prec is None or prec < min_prec:
                return left
            self.take()
            right = self.binary(prec + 1)
            if op in ("&", "|", "^"):
                width = max(left.width, right.width)
            else:
                width = 1
            left = Node(op, (left, right), width)

    def unary(self) -> Node:
        tok = self.peek()
        if tok in ("!", "~"):
            self.take()
            inner = self.unary()
            return Node(tok, (inner,), 1 if tok == "!" else inner.width)
        return self.atom()

    def atom(self) -> Node:
        tok = self.take()
        if tok == "(":
            node = self.binary(1)
            self.take(")")
            return node
        if tok[0].isdigit() or tok.startswith("'"):
            value, width = parse_literal(tok)
            return Node("lit", (value,), width or max(1, value.bit_length()))
        if re.fullmatch(r"[A-Za-z_]\w*", tok):
            if tok not in self.widths:
                raise ExprError(f"unknown signal {tok!r}")
            if self.peek() == "[":
                self.take("[")
                hi = int(self.take())
                lo = hi
                if self.peek() == ":":  # 不在 token 表，保留給未來
                    raise ExprError("part-select not supported")
                self.take("]")
                return Node("bit", (tok, hi, lo), 1)
            return Node("id", (tok,), self.widths[tok])
        raise ExprError(f"unexpected token {tok!r}")


def compile_expr(src: str, widths: dict[str, int]) -> Node:
    """把 cond 字串編譯成 AST；空字串 / else / always 視為恆真。"""
    s = (src or "").strip()
    if s.lower() in ("", "1", "else", "always", "otherwise", "default", "true", "-", "1'b1"):
        return Node("lit", (1,), 1)
    return _Parser(tokenize(s), widths).parse()


def evaluate(node: Node, env: dict[str, int]) -> int:
    op = node.op
    if op == "lit":
        return node.args[0]
    if op == "id":
        return env[node.args[0]] & ((1 << node.width) - 1)
    if op == "bit":
        name, hi, _ = node.args
        return (env[name] >> hi) & 1
    if op == "!":
        return int(evaluate(node.args[0], env) == 0)
    if op == "~":
        return (~evaluate(node.args[0], env)) & ((1 << node.width) - 1)
    a = evaluate(node.args[0], env)
    if op == "&&":
        return int(bool(a) and bool(evaluate(node.args[1], env)))
    if op == "||":
        return int(bool(a) or bool(evaluate(node.args[1], env)))
    b = evaluate(node.args[1], env)
    return {
        "&": lambda: a & b,
        "|": lambda: a | b,
        "^": lambda: a ^ b,
        "==": lambda: int(a == b),
        "!=": lambda: int(a != b),
        "<": lambda: int(a < b),
        ">": lambda: int(a > b),
        "<=": lambda: int(a <= b),
        ">=": lambda: int(a >= b),
    }[op]()


def to_verilog(node: Node) -> str:
    """把 AST 印回乾淨的 Verilog（加滿括號，避免 precedence 歧義）。"""
    op = node.op
    if op == "lit":
        return f"{node.width}'d{node.args[0]}"
    if op == "id":
        return node.args[0]
    if op == "bit":
        return f"{node.args[0]}[{node.args[1]}]"
    if op in ("!", "~"):
        return f"{op}({to_verilog(node.args[0])})"
    return f"({to_verilog(node.args[0])} {op} {to_verilog(node.args[1])})"
