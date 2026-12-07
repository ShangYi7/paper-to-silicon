// 產生 public/examples/*.png 的手繪風 sketch。用法：npm i --no-save @resvg/resvg-js && node scripts/make-example-sketches.cjs（輸出到目前目錄）
const { Resvg } = require('@resvg/resvg-js');
const fs = require('fs');
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const j = (a) => (rnd() - 0.5) * 2 * a;
const W = 1200, H = 900;
const INK = '#23324f';

function circle(cx, cy, r, extra = '') {
  // 手繪圓：半徑抖動、起訖點稍微超出
  const n = 28, pts = [];
  const start = rnd() * Math.PI * 2;
  for (let i = 0; i <= n + 2; i++) {
    const a = start + (i / n) * Math.PI * 2;
    const rr = r + j(4) + (i > n ? 6 : 0);
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a) * 0.95]);
  }
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += ` Q${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  return `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${4 + j(0.6)}" stroke-linecap="round" ${extra}/>`;
}
function arrow(x1, y1, x2, y2, bend, op = 1) {
  const mx = (x1 + x2) / 2 - (y2 - y1) * bend + j(8), my = (y1 + y2) / 2 + (x2 - x1) * bend + j(8);
  const a = Math.atan2(y2 - my, x2 - mx);
  const h1 = [x2 - 26 * Math.cos(a - 0.45), y2 - 26 * Math.sin(a - 0.45)];
  const h2 = [x2 - 26 * Math.cos(a + 0.45), y2 - 26 * Math.sin(a + 0.45)];
  return { svg: `<g opacity="${op}"><path d="M${x1} ${y1} Q${mx} ${my} ${x2 + j(3)} ${y2 + j(3)}" fill="none" stroke="${INK}" stroke-width="3.6" stroke-linecap="round"/>
  <path d="M${h1[0]} ${h1[1]} L${x2} ${y2} L${h2[0]} ${h2[1]}" fill="none" stroke="${INK}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></g>`, mx, my };
}
function loop(cx, cy, r, ang) {
  const p1 = [cx + r * Math.cos(ang - 0.5), cy + r * Math.sin(ang - 0.5)];
  const p2 = [cx + r * Math.cos(ang + 0.5), cy + r * Math.sin(ang + 0.5)];
  const c1 = [cx + (r + 110) * Math.cos(ang - 0.75), cy + (r + 110) * Math.sin(ang - 0.75)];
  const c2 = [cx + (r + 110) * Math.cos(ang + 0.75), cy + (r + 110) * Math.sin(ang + 0.75)];
  const a = Math.atan2(p2[1] - c2[1], p2[0] - c2[0]);
  const h1 = [p2[0] - 24 * Math.cos(a - 0.45), p2[1] - 24 * Math.sin(a - 0.45)];
  const h2 = [p2[0] - 24 * Math.cos(a + 0.45), p2[1] - 24 * Math.sin(a + 0.45)];
  return { svg: `<path d="M${p1} C${c1} ${c2} ${p2}" fill="none" stroke="${INK}" stroke-width="3.6" stroke-linecap="round"/><path d="M${h1} L${p2} L${h2}" fill="none" stroke="${INK}" stroke-width="3.6" stroke-linecap="round"/>`,
    lx: cx + (r + 105) * Math.cos(ang), ly: cy + (r + 105) * Math.sin(ang) };
}
const text = (x, y, s, size = 40, rot = 0, fam = 'Ink Free', fill = INK, extra = '') =>
  `<text x="${x}" y="${y}" font-family="${fam}" font-size="${size}" fill="${fill}" text-anchor="middle" transform="rotate(${rot + j(1.5)} ${x} ${y})" ${extra}>${s}</text>`;

function paper(body, tilt) {
  let lines = '';
  for (let y = 120; y < H + 200; y += 46) lines += `<line x1="-100" y1="${y}" x2="${W + 100}" y2="${y}" stroke="#9fb7d8" stroke-width="1.6" opacity="0.7"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs><radialGradient id="light" cx="35%" cy="30%" r="85%"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#5a5040" stop-opacity="0.28"/></radialGradient></defs>
  <rect width="${W}" height="${H}" fill="#8a8172"/>
  <g transform="rotate(${tilt} ${W / 2} ${H / 2})">
    <rect x="-40" y="-40" width="${W + 80}" height="${H + 80}" fill="#fbfaf4"/>
    ${lines}
    <line x1="110" y1="-60" x2="110" y2="${H + 60}" stroke="#e08a8a" stroke-width="2.2"/>
    ${body}
  </g>
  <rect width="${W}" height="${H}" fill="url(#light)"/>
</svg>`;
}
function render(name, svg) {
  fs.writeFileSync(name + '.svg', svg);
  const png = new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: 'Ink Free' }, fitTo: { mode: 'width', value: 1200 } }).render().asPng();
  fs.writeFileSync(name + '.png', png);
}

// ---- traffic light ----
{
  seed = 11;
  const R = 78, S = { RED: [330, 360], GREEN: [880, 340], YELLOW: [610, 690] };
  let b = text(600, 120, 'traffic light  (moore)', 52, -1.5) + `<path d="M380 136 q220 10 450 -4" stroke="${INK}" stroke-width="3" fill="none"/>`;
  for (const [k, [x, y]] of Object.entries(S)) b += circle(x, y, R) + text(x, y + 14, k, k.length > 4 ? 34 : 40);
  b += text(330, 475, 'light=100', 30, 2) + text(880, 455, 'light=001', 30, -2) + text(790, 790, 'light=010', 30, 1);
  let e = arrow(410, 330, 800, 320, 0.18); b += e.svg + text(e.mx, e.my - 14, 'go', 40);
  e = arrow(850, 415, 670, 630, -0.12); b += e.svg + text(e.mx + 55, e.my + 10, 'ped', 40);
  e = arrow(540, 660, 380, 430, -0.12); b += e.svg; // 故意沒標籤
  b += `<path d="M150 230 L270 300" stroke="${INK}" stroke-width="3.6" fill="none"/><path d="M244 302 L270 300 L258 279" stroke="${INK}" stroke-width="3.6" fill="none"/>` + text(150, 215, 'rst', 34);
  b += text(1010, 760, 'go = BTN0', 34, -3, 'Segoe Print') + text(1010, 810, 'ped = BTN1', 34, -3, 'Segoe Print');
  render('traffic_light', paper(b, -1.6));
}
// ---- 101 detector ----
{
  seed = 29;
  const R = 70, S = { IDLE: [300, 330], GOT1: [700, 270], GOT10: [960, 600], FOUND: [520, 680] };
  let b = text(600, 110, 'detect "101"', 54, -1) + text(990, 150, 'din = BTN0', 32, 2, 'Segoe Print') + text(990, 195, 'hit -> LED7', 30, 2, 'Segoe Print');
  for (const [k, [x, y]] of Object.entries(S)) b += circle(x, y, R) + text(x, y + 12, k, k.length > 4 ? 30 : 36);
  b += circle(520, 680, R - 12);
  b += text(520, 790, 'hit=1', 32, 1);
  let e = arrow(370, 310, 630, 260, 0.12); b += e.svg + text(e.mx, e.my - 14, '1', 40);
  e = arrow(750, 325, 915, 540, 0.1); b += e.svg + text(e.mx + 34, e.my, '0', 40);
  e = arrow(895, 630, 590, 680, 0.1); b += e.svg + text(e.mx, e.my + 44, '1', 40);
  e = arrow(910, 560, 365, 360, 0.08); b += e.svg + text(e.mx - 10, e.my - 18, '0', 40);
  e = arrow(500, 612, 650, 330, -0.15); b += e.svg + text(e.mx - 30, e.my, '1', 40);
  e = arrow(585, 660, 895, 580, 0.25, 0.42); b += e.svg + text(e.mx, e.my + 10, '0', 36, 0, 'Ink Free', INK, 'opacity="0.45"');
  let l = loop(300, 330, R, Math.PI * 1.1); b += l.svg + text(l.lx - 20, l.ly + 10, '0', 40);
  l = loop(700, 270, R, -Math.PI / 2); b += l.svg + text(l.lx + 34, l.ly + 6, '1', 40);
  b += `<path d="M160 470 L245 385" stroke="${INK}" stroke-width="3.6" fill="none"/><path d="M220 390 L245 385 L240 410" stroke="${INK}" stroke-width="3.6" fill="none"/>` + text(150, 505, 'rst', 34);
  render('seq_101', paper(b, 1.3));
}
