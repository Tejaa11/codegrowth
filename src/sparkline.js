// Dependency-free SVG chart of code size over time for the README block.
// Two files are written (light and dark) and switched with <picture>,
// which GitHub renders according to the reader's color scheme.
import { fmtNum, fmtPct, pctChange } from './format.js';

// Series colors follow a validated categorical palette, stepped separately
// for light and dark backgrounds. Text uses neutral inks, never series colors.
export const THEMES = {
  light: { band: ['#f47230', '#00b894'], bandOpacity: 0.1, series: ['#257de0', '#f47230', '#00b894'], text: '#1f2328', muted: '#59636e', grid: '#d8dee4', axis: '#afb8c1' },
  dark: { band: ['#e76624', '#00a888'], bandOpacity: 0.16, series: ['#338ced', '#e76624', '#00a888'], text: '#f0f6fc', muted: '#9198a1', grid: '#30363d', axis: '#484f58' },
};

const SERIES = [
  { label: 'Source', pick: (t) => t.source },
  { label: 'Tests', pick: (t) => t.tests },
  { label: 'Docs + config', pick: (t) => t.docs + t.config },
];

const FONT = 'font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif"';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const r1 = (v) => Math.round(v * 10) / 10;

// A tick step of 1, 2 or 5 x 10^k giving about `count` ticks up to `max`.
function niceStep(max, count = 4) {
  const raw = Math.max(max, 1) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
}

// Point labels without the commit suffix added to keep table rows unique.
const shortLabel = (l) => String(l).replace(/ [0-9a-f]{7}$/, '');

// Spreads label positions apart by at least `gap`, keeping their order.
function spread(ys, gap, lo, hi) {
  const order = ys.map((y, i) => [y, i]).sort((a, b) => a[0] - b[0]);
  const out = order.map(([y]) => y);
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i], out[i - 1] + gap);
  const over = out.length ? out[out.length - 1] - hi : 0;
  if (over > 0) for (let i = out.length - 1; i >= 0; i--) out[i] = Math.max(lo, Math.min(out[i] - over, i < out.length - 1 ? out[i + 1] - gap : Infinity));
  const res = [];
  order.forEach(([, idx], k) => { res[idx] = out[k]; });
  return res;
}

// points: snapshot points ({ label, totals }), oldest first.
// bands: optional shaded spans [{ from, to, label, tone: 'warn' | 'good' }] by point index.
export function growthChartSvg(points, theme = 'light', { width = 720, height = 220, bands = [] } = {}) {
  const t = THEMES[theme] || THEMES.light;
  const n = points.length;
  const L = 44; const R = 120; const T = 34; const B = 28;
  const values = SERIES.map((s) => points.map((p) => s.pick(p.totals)));
  const max = Math.max(1, ...values.flat());
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const x = (i) => (n === 1 ? L + (width - L - R) / 2 : L + (i * (width - L - R)) / (n - 1));
  const y = (v) => T + (1 - v / top) * (height - T - B);
  const out = [];
  const first = points[0];
  const last = points[n - 1];
  const totals = points.map((p) => p.totals.total);
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" ${FONT}>`);
  out.push(`<title>Code size over time. ${esc(points.map((p) => `${shortLabel(p.label)}: ${p.totals.total} lines`).join('; '))}</title>`);

  // Legend, one row above the plot.
  let lx = L;
  SERIES.forEach((s, i) => {
    out.push(`<rect x="${lx}" y="8" width="12" height="3" rx="1.5" fill="${t.series[i]}"/>`);
    out.push(`<text x="${lx + 17}" y="13" font-size="12" fill="${t.muted}">${s.label}</text>`);
    lx += 17 + s.label.length * 7 + 18;
  });
  // Headline on the same row: total now and change over the window.
  const pct = n > 1 && totals[0] ? ` · ${fmtPct(pctChange(totals[0], totals[n - 1]))} since ${esc(shortLabel(first.label))}` : '';
  out.push(`<text x="${width - 4}" y="13" font-size="12" fill="${t.muted}" text-anchor="end"><tspan fill="${t.text}" font-weight="600">${fmtNum(last.totals.total)} lines</tspan>${pct}</text>`);

  // Shaded spans, e.g. "agent-heavy weeks", drawn under the grid and lines.
  const half = n > 1 ? (x(1) - x(0)) / 2 : 0;
  for (const b of bands) {
    const xa = Math.max(L, x(b.from) - (b.from > 0 ? half : 0));
    const xb = Math.min(width - R, x(b.to) + (b.to < n - 1 ? half : 0));
    const c = t.band[b.tone === 'good' ? 1 : 0];
    out.push(`<rect x="${r1(xa)}" y="${T}" width="${r1(Math.max(xb - xa, 2))}" height="${height - T - B}" fill="${c}" fill-opacity="${t.bandOpacity}"/>`);
    out.push(`<text x="${r1(xa + 5)}" y="${T + 13}" font-size="11" fill="${t.muted}">${esc(b.label)}</text>`);
  }

  // Grid and y ticks.
  for (let v = 0; v <= top + 1e-9; v += step) {
    const yy = r1(y(v));
    out.push(`<line x1="${L}" y1="${yy}" x2="${width - R + 8}" y2="${yy}" stroke="${v === 0 ? t.axis : t.grid}" stroke-width="1"/>`);
    out.push(`<text x="${L - 8}" y="${r1(yy + 4)}" font-size="11" fill="${t.muted}" text-anchor="end">${fmtNum(v)}</text>`);
  }

  // X labels: first, last, and one in the middle when there is room.
  const xl = n > 4 ? [0, Math.floor((n - 1) / 2), n - 1] : [...Array(n).keys()];
  for (const i of [...new Set(xl)]) {
    const anchor = n > 1 && i === 0 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle';
    out.push(`<text x="${r1(x(i))}" y="${height - 8}" font-size="11" fill="${t.muted}" text-anchor="${anchor}">${esc(shortLabel(points[i].label))}</text>`);
  }

  // Lines (2px) with a dot on the latest point.
  values.forEach((vals, i) => {
    const pts = n === 1 ? [[x(0) - 20, y(vals[0])], [x(0) + 20, y(vals[0])]] : vals.map((v, j) => [x(j), y(v)]);
    out.push(`<polyline points="${pts.map(([a, b]) => `${r1(a)},${r1(b)}`).join(' ')}" fill="none" stroke="${t.series[i]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
    out.push(`<circle cx="${r1(x(n - 1))}" cy="${r1(y(vals[n - 1]))}" r="3.5" fill="${t.series[i]}"/>`);
  });

  // Direct labels at the line ends, nudged apart so they don't overlap.
  const ends = spread(values.map((v) => y(v[n - 1])), 15, T, height - B);
  values.forEach((v, i) => {
    out.push(`<text x="${r1(x(n - 1) + 10)}" y="${r1(ends[i] + 4)}" font-size="12" fill="${t.text}">${SERIES[i].label} <tspan fill="${t.muted}">${fmtNum(v[n - 1])}</tspan></text>`);
  });

  out.push('</svg>', '');
  return out.join('\n');
}

// Kept for callers that only have totals.
export function sparklineSvg(values, theme = 'light', opts = {}) {
  return growthChartSvg(values.map((v, i) => ({ label: String(i + 1), totals: { source: v, tests: 0, docs: 0, config: 0, total: v } })), theme, opts);
}
