export function fmtNum(n) {
  const a = Math.abs(n);
  if (a >= 1e6) return `${trim(n / 1e6)}M`;
  if (a >= 1e4) return `${trim(n / 1e3, 0)}k`;
  if (a >= 1e3) return `${trim(n / 1e3)}k`;
  return String(n);
}

function trim(x, digits = 1) {
  return x.toFixed(digits).replace(/\.0+$/, '');
}

export function fmtSigned(n) {
  return (n > 0 ? '+' : n < 0 ? '-' : '±') + fmtNum(Math.abs(n));
}

// Percent change from a to b, or null when a is 0.
export function pctChange(a, b) {
  if (!a) return null;
  return ((b - a) / a) * 100;
}

export function fmtPct(p) {
  if (p === null || p === undefined || !Number.isFinite(p)) return 'new';
  const r = Math.abs(p) >= 10 ? Math.round(p) : Math.round(p * 10) / 10;
  return `${r > 0 ? '+' : ''}${r}%`;
}

export function isoDate(seconds) {
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

// Plain-text table with right-aligned numeric columns.
export function textTable(headers, rows) {
  const all = [headers, ...rows].map((r) => r.map(String));
  const widths = headers.map((_, i) => Math.max(...all.map((r) => r[i].length)));
  const line = (r) => r.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ');
  return [line(all[0]), widths.map((w) => '-'.repeat(w)).join('  '), ...all.slice(1).map(line)].join('\n');
}

const BARS = '▁▂▃▄▅▆▇█';

// One-line text sparkline, e.g. "▁▂▃▅▇". Scaled from min to max; a flat
// series is drawn at the middle height so it doesn't read as zero.
export function sparkText(values) {
  if (!values.length) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (max === min) return BARS[3].repeat(values.length);
  return values.map((v) => BARS[Math.round(((v - min) / (max - min)) * (BARS.length - 1))]).join('');
}
