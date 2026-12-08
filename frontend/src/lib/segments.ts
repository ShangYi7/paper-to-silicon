// 七段顯示器編碼：bit0=a, bit1=b, ... bit6=g；1 = 亮（active-high）
// 與 docs/SPEC.md「Virtual board」段落的約定一致
const HEX_SEGMENTS = [
  0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0x77, 0x7c, 0x39, 0x5e, 0x79, 0x71,
];

export function digitToSegments(value: number): number {
  return HEX_SEGMENTS[value & 0xf];
}

export function isSegmentOn(pattern: number, seg: number): boolean {
  return ((pattern >> seg) & 1) === 1;
}
