// A tiny, dependency-free SVG sparkline of total lines over time.
// Two files are written (light and dark) and switched with <picture>,
// which GitHub renders according to the reader's color scheme.

export const THEMES = {
  light: { line: '#0969da', fill: '#0969da', fillOpacity: 0.12, dot: '#0969da', base: '#d0d7de' },
  dark: { line: '#4493f8', fill: '#4493f8', fillOpacity: 0.18, dot: '#4493f8', base: '#3d444d' },
};

export function sparklineSvg(values, theme = 'light', { width = 240, height = 40, pad = 4 } = {}) {
  const t = THEMES[theme] || THEMES.light;
  const n = values.length;
  const max = Math.max(...values, 1);
  const min = Math.min(...values);
  // Keep some headroom so small changes are not exaggerated into cliffs.
  const lo = Math.max(0, min - (max - min) * 0.5 - max * 0.05);
  const span = max - lo || 1;
  const x = (i) => (n === 1 ? width / 2 : pad + (i * (width - 2 * pad)) / (n - 1));
  const y = (v) => height - pad - ((v - lo) / span) * (height - 2 * pad);
  const r = (v) => Math.round(v * 10) / 10;
  const pts = (n === 1 ? [[pad, y(values[0])], [width - pad, y(values[0])]] : values.map((v, i) => [x(i), y(v)]))
    .map(([a, b]) => `${r(a)},${r(b)}`);
  const first = pts[0].split(',')[0];
  const last = pts[pts.length - 1].split(',')[0];
  const base = height - pad;
  const [lx, ly] = pts[pts.length - 1].split(',');
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">`,
    `<title>Code size over time: ${values.join(', ')} lines</title>`,
    `<line x1="${pad}" y1="${base}" x2="${width - pad}" y2="${base}" stroke="${t.base}" stroke-width="1"/>`,
    `<polygon points="${first},${base} ${pts.join(' ')} ${last},${base}" fill="${t.fill}" fill-opacity="${t.fillOpacity}"/>`,
    `<polyline points="${pts.join(' ')}" fill="none" stroke="${t.line}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`,
    `<circle cx="${lx}" cy="${ly}" r="3" fill="${t.dot}"/>`,
    '</svg>',
    '',
  ].join('\n');
}
