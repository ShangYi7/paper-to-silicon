// 輕量 Verilog tokenizer：取代 highlight.js 的 HTML 輸出，讓程式碼可以用 React 元素渲染
// （不需要 dangerouslySetInnerHTML）。只分辨上色需要的幾類 token。

export type TokKind = 'kw' | 'type' | 'num' | 'str' | 'com' | 'sys' | 'dir' | 'txt';
export interface Tok {
  k: TokKind;
  t: string;
}

const KEYWORDS = new Set(
  'module endmodule input output inout parameter localparam always always_ff always_comb initial begin end if else case casez casex endcase default assign posedge negedge or and not for while repeat forever function endfunction task endtask generate endgenerate genvar typedef enum'.split(
    ' ',
  ),
);
const TYPES = new Set('wire reg logic integer bit signed unsigned'.split(' '));

// 依序嘗試；第一個符合的規則決定 token 類型
const RULES: [TokKind, RegExp][] = [
  ['com', /\/\/[^\n]*/y],
  ['com', /\/\*[\s\S]*?\*\//y],
  ['str', /"(?:[^"\\\n]|\\.)*"/y],
  ['num', /\d*'[sS]?[bBoOdDhH][0-9a-fA-FxXzZ_?]+/y],
  ['num', /\d[\d_]*(?:\.\d+)?/y],
  ['sys', /\$[A-Za-z_]\w*/y],
  ['dir', /`[A-Za-z_]\w*/y],
  ['txt', /[A-Za-z_]\w*/y],
  ['txt', /\s+/y],
  ['txt', /./y],
];

/** 把一行 Verilog 切成 token；多行註解在單行內處理即可（逐行顯示） */
export function tokenizeLine(line: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < line.length) {
    for (const [kind, re] of RULES) {
      re.lastIndex = i;
      const m = re.exec(line);
      if (!m) continue;
      let k = kind;
      if (kind === 'txt' && KEYWORDS.has(m[0])) k = 'kw';
      else if (kind === 'txt' && TYPES.has(m[0])) k = 'type';
      // 相鄰的純文字合併，減少 DOM 節點
      const prev = out[out.length - 1];
      if (k === 'txt' && prev?.k === 'txt') prev.t += m[0];
      else out.push({ k, t: m[0] });
      i += m[0].length;
      break;
    }
  }
  return out;
}
