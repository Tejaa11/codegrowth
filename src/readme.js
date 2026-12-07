import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fmtNum, fmtPct, pctChange } from './format.js';
import { sparklineSvg } from './sparkline.js';

export const START = '<!-- codegrowth:start -->';
export const END = '<!-- codegrowth:end -->';

export function summaryLine(snap) {
  const pts = snap.points;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const t = last.totals;
  const parts = [`**Code size:** ${fmtNum(t.total)} lines`];
  if (pts.length > 1) parts[0] += ` (${fmtPct(pctChange(first.totals.total, t.total))} since ${first.label})`;
  parts.push(`source ${fmtNum(t.source)}`, `tests ${fmtNum(t.tests)}`);
  if (last.deps) parts.push(`${last.deps} deps`);
  return parts.join(' · ');
}

// Renders the block that goes between the markers. Kept under ~15 lines:
// summary, optional notes, optional sparkline, and a table of the last rows.
export function renderBlock(snap, { rows = 5, sparkline = null, notes = [] } = {}) {
  const pts = snap.points;
  const shown = pts.slice(-rows);
  const offset = pts.length - shown.length;
  const label = snap.by === 'tag' ? 'Release' : ['ago', 'day', 'commit'].includes(snap.by) ? 'When' : 'Date';
  const lines = [START, summaryLine(snap)];
  for (const n of notes) lines.push(`> ${n}`);
  if (sparkline) {
    lines.push('');
    lines.push(`<picture><source media="(prefers-color-scheme: dark)" srcset="${sparkline.dark}"><img alt="Code size over time" src="${sparkline.light}" height="32"></picture>`);
  }
  lines.push('', `| ${label} | Source | Tests | Docs | Total |`, '|:--|--:|--:|--:|--:|');
  shown.forEach((p, i) => {
    const prev = pts[offset + i - 1];
    const delta = prev ? ` (${fmtPct(pctChange(prev.totals.total, p.totals.total))})` : '';
    lines.push(`| ${p.label} | ${fmtNum(p.totals.source)} | ${fmtNum(p.totals.tests)} | ${fmtNum(p.totals.docs)} | ${fmtNum(p.totals.total)}${delta} |`);
  });
  lines.push(END);
  return lines.join('\n');
}

// Finds a marker that sits on a line of its own, so markers quoted in prose
// or inline code are left alone. Returns [lineStart, lineEnd) or null.
function findMarker(text, marker, from = 0) {
  let i = text.indexOf(marker, from);
  while (i !== -1) {
    const lineStart = text.lastIndexOf('\n', i - 1) + 1;
    let lineEnd = text.indexOf('\n', i);
    if (lineEnd === -1) lineEnd = text.length;
    const before = text.slice(lineStart, i);
    const after = text.slice(i + marker.length, lineEnd).replace(/\r$/, '');
    if (!before.trim() && !after.trim()) return [i, i + marker.length];
    i = text.indexOf(marker, i + marker.length);
  }
  return null;
}

// Replaces the block between the markers, or appends it at the end.
export function upsertBlock(text, block) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const body = block.replace(/\r?\n/g, eol);
  const start = findMarker(text, START);
  const end = start ? findMarker(text, END, start[1]) : findMarker(text, END);
  if (!start && !end) {
    const trimmed = text.replace(/\s+$/, '');
    return (trimmed ? trimmed + eol + eol : '') + body + eol;
  }
  if (!start || !end) {
    throw new Error(`found only one of ${START} / ${END}, or they are out of order; fix the markers and re-run`);
  }
  return text.slice(0, start[0]) + body + text.slice(end[1]);
}

// Finds the README in the repo root regardless of case (README.md, Readme.md,
// readme.markdown), using the name as it is on disk so case-insensitive
// filesystems (macOS, Windows) report the real file.
export function findReadme(root, wanted) {
  if (/[\\/]/.test(wanted)) return wanted;
  const names = readdirSync(root);
  if (names.includes(wanted)) return wanted;
  const lower = wanted.toLowerCase();
  const sameName = names.find((n) => n.toLowerCase() === lower);
  if (sameName) return sameName;
  if (lower === 'readme.md') {
    const any = names.find((n) => /^readme\.(md|markdown)$/i.test(n));
    if (any) return any;
  }
  return wanted;
}

function toPosix(p) {
  return p.split('\\').join('/');
}

// Writes the README block (and sparkline SVGs). Returns what changed.
export function writeReadme(root, snap, config, { file, svg, check = false, notes = [] } = {}) {
  const rc = config.readme;
  const mdPath = join(root, file || findReadme(root, rc.file));
  const useSvg = svg ?? rc.sparkline;
  const changed = [];

  let sparkline = null;
  const svgFiles = {};
  if (useSvg && snap.points.length > 1) {
    const values = snap.points.map((p) => p.totals.total);
    for (const theme of ['light', 'dark']) {
      const abs = join(root, rc.svgDir, `growth-${theme}.svg`);
      svgFiles[theme] = { abs, content: sparklineSvg(values, theme) };
    }
    const rel = (abs) => toPosix(relative(dirname(mdPath), abs));
    sparkline = { light: rel(svgFiles.light.abs), dark: rel(svgFiles.dark.abs) };
  }

  const before = existsSync(mdPath) ? readFileSync(mdPath, 'utf8') : '';
  const after = upsertBlock(before, renderBlock(snap, { rows: rc.rows, sparkline, notes }));
  if (after !== before) changed.push(mdPath);
  for (const f of Object.values(svgFiles)) {
    const old = existsSync(f.abs) ? readFileSync(f.abs, 'utf8') : null;
    if (old !== f.content) changed.push(f.abs);
  }

  if (!check) {
    if (after !== before) writeFileSync(mdPath, after);
    for (const f of Object.values(svgFiles)) {
      mkdirSync(dirname(f.abs), { recursive: true });
      writeFileSync(f.abs, f.content);
    }
  }
  return { file: mdPath, changed };
}
