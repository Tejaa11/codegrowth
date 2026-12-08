#!/usr/bin/env node
// Builds docs/index.html, the demo page served on GitHub Pages.
// Every number on the page is real codegrowth output on the scripted demo
// repo from scripts/demo-repo.js, so re-running this keeps the page honest.
//
//   node scripts/build-demo.js [out.html]

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDemoRepo } from './demo-repo.js';
import { loadConfig } from '../src/config.js';
import { snapshot } from '../src/snapshot.js';
import { computeAlerts } from '../src/alerts.js';
import { pruneReport } from '../src/prune.js';
import { diffCommits } from '../src/diff.js';
import { startSession, measureSession, sessionSummary } from '../src/session.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fmtNum, fmtSigned, fmtPct, pctChange } from '../src/format.js';
import { version } from '../src/cli.js';
import { growthChartSvg } from '../src/sparkline.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OPTS = { by: 'week', points: 10 };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function collectDemoData() {
  const repo = buildDemoRepo();
  try {
    const config = loadConfig(repo.dir);
    const full = snapshot(repo.dir, config, OPTS);
    repo.checkout(repo.commits.beforePrune);
    const peak = snapshot(repo.dir, config, OPTS);
    const alerts = computeAlerts(peak, config.alerts);
    const prune = pruneReport(repo.dir, config, { snapshot: peak, limit: 6 });
    // The session hook's message for one agent session spanning the two burst weeks.
    const stateDir = mkdtempSync(join(tmpdir(), 'codegrowth-demo-state-'));
    let session;
    try {
      repo.checkout(repo.commits.beforeBurst);
      const state = startSession(repo.dir, config, 'demo', stateDir);
      repo.checkout(repo.commits.beforePrune);
      session = sessionSummary(measureSession(state, config), config.session.maxLines);
    } finally {
      rmSync(stateDir, { recursive: true, force: true });
    }
    repo.checkout('main');
    const pruneAfter = pruneReport(repo.dir, config, { snapshot: full, limit: 6 });
    const burst = diffCommits(repo.dir, config, repo.commits.beforeBurst, repo.commits.beforePrune);
    const cleanup = diffCommits(repo.dir, config, repo.commits.beforePrune, repo.commits.afterPrune);
    return { full, peak, alerts, prune, pruneAfter, burst, cleanup, session };
  } finally {
    repo.cleanup();
  }
}

// ---------- chart ----------

const SERIES = [
  { key: 'source', label: 'Source', pick: (t) => t.source },
  { key: 'tests', label: 'Tests', pick: (t) => t.tests },
  { key: 'other', label: 'Docs + config', pick: (t) => t.docs + t.config },
];

function chart(points, { burstFrom, burstTo, pruneAt }) {
  const W = 720; const H = 280; const L = 48; const R = 112; const T = 16; const B = 32;
  const n = points.length;
  const max = Math.max(...points.flatMap((p) => SERIES.map((s) => s.pick(p.totals))));
  const step = max > 1000 ? 500 : 250;
  const top = Math.ceil(max / step) * step;
  const x = (i) => L + (i * (W - L - R)) / (n - 1);
  const y = (v) => T + (1 - v / top) * (H - T - B);
  const r1 = (v) => Math.round(v * 10) / 10;
  const out = [];
  out.push(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="chart-title" class="chart">`);
  out.push('<title id="chart-title">Lines of source, tests, and docs plus config per week in the demo repo</title>');
  const band = (a, b, cls, label) => {
    const xa = x(a) - (a > 0 ? (x(1) - x(0)) / 2 : 0);
    const xb = Math.min(x(b) + (x(1) - x(0)) / 2, W - R);
    out.push(`<rect class="${cls}" x="${r1(xa)}" y="${T}" width="${r1(xb - xa)}" height="${H - T - B}"/>`);
    out.push(`<text class="band-label" x="${r1(xa + 6)}" y="${T + 14}">${label}</text>`);
  };
  band(burstFrom, burstTo, 'band-burst', 'agent-heavy weeks');
  band(pruneAt, pruneAt, 'band-prune', 'pruned');
  for (let v = 0; v <= top; v += step) {
    out.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${r1(y(v))}" y2="${r1(y(v))}"/>`);
    out.push(`<text class="tick" x="${L - 8}" y="${r1(y(v) + 4)}" text-anchor="end">${fmtNum(v)}</text>`);
  }
  points.forEach((p, i) => {
    if (i % 2 === 0 || i === n - 1) out.push(`<text class="tick" x="${r1(x(i))}" y="${H - 10}" text-anchor="middle">${esc(p.label.slice(5))}</text>`);
  });
  const ends = [];
  SERIES.forEach((s, si) => {
    const pts = points.map((p, i) => `${r1(x(i))},${r1(y(s.pick(p.totals)))}`).join(' ');
    out.push(`<polyline class="line s${si + 1}" points="${pts}"/>`);
    ends.push({ si, v: s.pick(points[n - 1].totals), label: s.label });
  });
  // Direct labels at the right end, nudged apart so they never overlap.
  ends.sort((a, b) => y(a.v) - y(b.v));
  let last = -Infinity;
  for (const e of ends) {
    const yy = Math.max(y(e.v) + 4, last + 16);
    last = yy;
    out.push(`<circle class="dot s${e.si + 1}" cx="${r1(x(n - 1))}" cy="${r1(y(e.v))}" r="4"/>`);
    out.push(`<text class="end-label" x="${r1(x(n - 1) + 10)}" y="${r1(yy)}">${esc(e.label)} ${fmtNum(e.v)}</text>`);
  }
  out.push(`<line class="crosshair" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>`);
  points.forEach((p, i) => {
    const w = (W - L - R) / (n - 1);
    const data = SERIES.map((s) => `${s.label}: ${fmtNum(s.pick(p.totals))}`).join('|');
    out.push(`<rect class="hit" x="${r1(x(i) - w / 2)}" y="${T}" width="${r1(w)}" height="${H - T - B}" data-x="${r1(x(i))}" data-title="Week ending ${esc(p.label)}" data-rows="${esc(data)}|Total: ${fmtNum(p.totals.total)}|Dependencies: ${p.deps}"/>`);
  });
  out.push('</svg>');
  return out.join('\n');
}

// ---------- page ----------

function pruneSection(r) {
  const li = (items) => items.map((x) => `<li>${x}</li>`).join('');
  const blocks = r.duplicateBlocks.slice(0, 4).map((b) => `<code>${esc(b.occurrences[0].path)}:${b.occurrences[0].start}</code> ≈ <code>${esc(b.occurrences[1].path)}:${b.occurrences[1].start}</code> <span class="muted">${b.lines} lines</span>`);
  const groups = [
    ['Duplicate files', r.duplicateFiles.map((d) => `${d.paths.map((p) => `<code>${esc(p)}</code>`).join(' = ')} <span class="muted">${d.lines} lines each</span>`)],
    ['Copy-pasted blocks', blocks],
    ['Files nothing imports', r.unreferencedFiles.map((f) => `<code>${esc(f.path)}</code> <span class="muted">${f.lines} lines</span>`)],
    ['Dependencies nothing imports', r.unusedDependencies.length ? [r.unusedDependencies.map((d) => `<code>${esc(d.name)}</code>`).join(', ')] : []],
  ];
  return groups.map(([title, items]) => `<div class="card"><h4>${title}</h4>${items.length ? `<ul>${li(items)}</ul>` : '<p class="muted">none found</p>'}</div>`).join('\n');
}

function totalsTable(rows) {
  const head = '<tr><th scope="col">Week ending</th><th scope="col">Source</th><th scope="col">Tests</th><th scope="col">Docs</th><th scope="col">Config</th><th scope="col">Total</th><th scope="col">Deps</th></tr>';
  const body = rows.map((p) => `<tr><th scope="row">${esc(p.label)}</th>${['source', 'tests', 'docs', 'config', 'total'].map((c) => `<td>${fmtNum(p.totals[c])}</td>`).join('')}<td>${p.deps}</td></tr>`).join('');
  return `<table class="data"><thead>${head}</thead><tbody>${body}</tbody></table>`;
}

function diffTable(d) {
  const cats = ['source', 'tests', 'docs', 'config', 'total'];
  const row = (label, f) => `<tr><th scope="row">${label}</th>${cats.map((c) => `<td>${f(c)}</td>`).join('')}</tr>`;
  return `<table class="data"><thead><tr><th></th><th scope="col">Source</th><th scope="col">Tests</th><th scope="col">Docs</th><th scope="col">Config</th><th scope="col">Total</th></tr></thead><tbody>${
    row('Before', (c) => fmtNum(d.before[c]))}${row('After', (c) => fmtNum(d.after[c]))}${row('Change', (c) => fmtSigned(d.delta[c]))}</tbody></table>`;
}

export function renderPage(data, { version: v = version() } = {}) {
  const pts = data.full.points;
  const iBurst = pts.findIndex((p) => p.deps > pts[0].deps);
  const iPeak = pts.length - 2;
  const iPrune = pts.length - 1;
  const calm = pts[iBurst - 1];
  const peak = pts[iPeak];
  const after = pts[iPrune];
  const weeks = iBurst - 1;
  const steady = Math.round((calm.totals.total - pts[0].totals.total) / weeks);
  const burstWeekly = Math.round((peak.totals.total - calm.totals.total) / (iPeak - iBurst + 1));
  const cleanupFiles = data.cleanup.files.filter((f) => f.removed).length;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>codegrowth: see how fast AI coding grows your codebase, and prune it</title>
<meta name="description" content="A Claude Code plugin, CLI and GitHub Action that tracks code growth over git history, flags spikes, and suggests what to prune.">
<style>
:root {
  color-scheme: light;
  --surface-0: #f7f7f5; --surface-1: #ffffff; --border: #e3e3e0;
  --text-primary: #191919; --text-secondary: #666666; --accent: #d97757;
  --series-1: #257de0; --series-2: #f47230; --series-3: #00b894;
  --grid: #ececea; --band-burst: rgba(244, 114, 48, 0.09); --band-prune: rgba(0, 184, 148, 0.12);
  --code-bg: #f1f1ee;
}
@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
    --surface-0: #121212; --surface-1: #191919; --border: #2c2c2c;
    --text-primary: #efefef; --text-secondary: #9c9c9c; --accent: #e08a6d;
    --series-1: #338ced; --series-2: #e76624; --series-3: #00a888;
    --grid: #262626; --band-burst: rgba(231, 102, 36, 0.13); --band-prune: rgba(0, 168, 136, 0.16);
    --code-bg: #222222;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--surface-0); color: var(--text-primary); font: 16px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
main { max-width: 880px; margin: 0 auto; padding: 48px 20px 64px; }
h1 { font-size: 2.4rem; line-height: 1.15; margin: 0 0 12px; letter-spacing: -0.02em; }
h2 { font-size: 1.45rem; margin: 56px 0 8px; letter-spacing: -0.01em; }
h3 { font-size: 1.05rem; margin: 24px 0 8px; }
h4 { font-size: 0.95rem; margin: 0 0 8px; }
p { margin: 0 0 12px; }
a { color: var(--series-1); }
.lede { font-size: 1.15rem; color: var(--text-secondary); max-width: 640px; }
.muted { color: var(--text-secondary); font-size: 0.9em; }
code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.86em; }
code { background: var(--code-bg); padding: 1px 5px; border-radius: 4px; }
pre { background: var(--code-bg); padding: 14px 16px; border-radius: 8px; overflow-x: auto; margin: 0 0 12px; }
pre.wrap { white-space: pre-wrap; }
pre code { background: none; padding: 0; }
.actions { display: flex; gap: 12px; flex-wrap: wrap; margin: 24px 0 0; align-items: center; }
.button { display: inline-block; padding: 9px 16px; border-radius: 8px; background: var(--text-primary); color: var(--surface-1); text-decoration: none; font-weight: 600; }
.button.secondary { background: transparent; color: var(--text-primary); border: 1px solid var(--border); }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin: 20px 0; }
.tile, .card, .figure { background: var(--surface-1); border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; }
.tile .label { color: var(--text-secondary); font-size: 0.85rem; }
.tile .value { font-size: 1.9rem; font-weight: 650; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.tile .note { color: var(--text-secondary); font-size: 0.85rem; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
.card ul { margin: 0; padding-left: 18px; }
.card li { margin: 4px 0; overflow-wrap: anywhere; }
.figure { position: relative; padding: 12px 8px 4px; }
.legend { display: flex; gap: 16px; padding: 0 10px 6px; font-size: 0.85rem; color: var(--text-secondary); flex-wrap: wrap; }
.legend span::before { content: ""; display: inline-block; width: 14px; height: 2px; vertical-align: middle; margin-right: 6px; background: var(--c); }
.chart { width: 100%; height: auto; display: block; }
.chart .grid { stroke: var(--grid); stroke-width: 1; }
.chart .tick, .chart .band-label { fill: var(--text-secondary); font-size: 11px; }
.chart .end-label { fill: var(--text-primary); font-size: 12px; }
.chart .line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.chart .s1 { stroke: var(--series-1); fill: var(--series-1); }
.chart .s2 { stroke: var(--series-2); fill: var(--series-2); }
.chart .s3 { stroke: var(--series-3); fill: var(--series-3); }
.chart .line.s1, .chart .line.s2, .chart .line.s3 { fill: none; }
.chart .dot { stroke: var(--surface-1); stroke-width: 2; }
.chart .band-burst { fill: var(--band-burst); }
.chart .band-prune { fill: var(--band-prune); }
.chart .crosshair { stroke: var(--text-secondary); stroke-width: 1; stroke-dasharray: 3 3; }
.chart .hit { fill: transparent; cursor: crosshair; }
.tooltip { position: absolute; pointer-events: none; background: var(--surface-1); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; font-size: 0.82rem; box-shadow: 0 4px 16px rgba(0,0,0,0.12); white-space: nowrap; }
.tooltip strong { display: block; margin-bottom: 2px; }
details { margin-top: 8px; }
summary { cursor: pointer; color: var(--text-secondary); font-size: 0.9rem; padding: 4px 10px; }
table.data { border-collapse: collapse; width: 100%; font-size: 0.9rem; font-variant-numeric: tabular-nums; }
table.data th, table.data td { padding: 6px 10px; border-bottom: 1px solid var(--border); text-align: right; }
table.data th:first-child { text-align: left; font-weight: 500; }
table.data thead th { color: var(--text-secondary); font-weight: 500; }
.alerts { list-style: none; padding: 0; margin: 0; }
.alerts li { background: var(--surface-1); border: 1px solid var(--border); border-left: 3px solid #c47a00; border-radius: 8px; padding: 10px 14px; margin: 8px 0; }
.alerts li::before { content: "Alert · "; font-weight: 600; }
.comment { background: var(--surface-1); border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; }
.comment .who { color: var(--text-secondary); font-size: 0.85rem; margin-bottom: 8px; }
footer { margin-top: 64px; color: var(--text-secondary); font-size: 0.85rem; border-top: 1px solid var(--border); padding-top: 16px; }
</style>
</head>
<body>
<main>
<header>
<h1>See how fast your codebase is growing.<br>Then prune it.</h1>
<p class="lede">codegrowth is a Claude Code plugin, CLI and GitHub Action. It tracks code size over git history, flags growth that runs ahead of your normal pace, and suggests what to cut. It never deletes anything on its own.</p>
<div class="actions">
<a class="button" href="https://github.com/nolawi/codegrowth#install">Install</a>
<a class="button secondary" href="https://github.com/nolawi/codegrowth">GitHub</a>
<code>/plugin install codegrowth --marketplace nolawi/codegrowth</code>
</div>
</header>

<section>
<h2>A typical story, measured</h2>
<p>This page runs codegrowth on a small TypeScript API with a scripted history. For ${weeks} weeks it grows steadily. Then come two agent-heavy weeks: date helpers written three times, the same validation pasted into four routes, a second copy of a service, a duplicated test file and seven new dependencies. Finally, one week of pruning. Every number below is real codegrowth output.</p>
<div class="tiles">
<div class="tile"><div class="label">Steady weeks</div><div class="value">+${fmtNum(steady)}</div><div class="note">lines per week on average</div></div>
<div class="tile"><div class="label">Agent-heavy weeks</div><div class="value">+${fmtNum(burstWeekly)}</div><div class="note">lines per week, ${Math.round(burstWeekly / steady)}x the usual pace</div></div>
<div class="tile"><div class="label">After pruning</div><div class="value">${fmtPct(pctChange(peak.totals.total, after.totals.total))}</div><div class="note">${fmtNum(peak.totals.total)} → ${fmtNum(after.totals.total)} lines, ${peak.deps} → ${after.deps} deps</div></div>
</div>
<div class="figure">
<div class="legend"><span style="--c: var(--series-1)">Source</span><span style="--c: var(--series-2)">Tests</span><span style="--c: var(--series-3)">Docs + config</span></div>
${chart(pts, { burstFrom: iBurst, burstTo: iPeak, pruneAt: iPrune })}
<div class="tooltip" hidden></div>
<details><summary>Show the numbers</summary>${totalsTable(pts)}</details>
</div>
<p class="muted">Lock files (4,000 lines here) are not counted, and neither are vendored or generated files. This is <code>codegrowth snapshot --by week</code>.</p>
</section>

<section>
<h2>What it flagged at the peak</h2>
<p>Run <code>codegrowth check</code> (or let the GitHub Action do it) right after the agent-heavy weeks:</p>
<ul class="alerts">
${data.alerts.map((a) => `<li>${esc(a.message)}</li>`).join('\n')}
</ul>
<p>In Claude Code, the session hook says it as it happens, once a session passes your line limit (500 by default):</p>
<pre class="wrap"><code>${esc(data.session)} Consider /codegrowth:prune before adding more.</code></pre>
</section>

<section>
<h2>What it suggested cutting</h2>
<p><code>/codegrowth:prune</code> (or <code>codegrowth prune</code>) on the peak commit. These are candidates to check, not deletions:</p>
<div class="cards">
${pruneSection(data.prune)}
</div>
<p class="muted">It also points to knip, depcheck, ts-prune and jscpd for a deeper pass when they're installed.</p>
</section>

<section>
<h2>After pruning</h2>
<p>The pruning commit deleted ${cleanupFiles} files, pulled the pasted validation into one helper, and dropped ${peak.deps - after.deps} dependencies. This is the comment the GitHub Action posts on that pull request:</p>
<div class="comment">
<div class="who">github-actions commented</div>
<p><strong>codegrowth:</strong> this PR changes the code by ${fmtSigned(data.cleanup.delta.total)} lines (${fmtPct(pctChange(data.cleanup.before.total, data.cleanup.after.total))}).</p>
${diffTable(data.cleanup)}
<p class="muted" style="margin-top:10px">Dependencies: ${data.cleanup.depsBefore} → ${data.cleanup.depsAfter} (${fmtSigned(data.cleanup.depsAfter - data.cleanup.depsBefore)}).</p>
</div>
<p style="margin-top:12px">Running prune again finds ${data.pruneAfter.duplicateFiles.length + data.pruneAfter.duplicateBlocks.length + data.pruneAfter.unreferencedFiles.length + data.pruneAfter.unusedDependencies.length === 0 ? 'nothing left to flag' : 'only a few remaining candidates'}.</p>
</section>

<section>
<h2>Try it</h2>
<h3>In Claude Code</h3>
<pre><code>/plugin install codegrowth --marketplace nolawi/codegrowth
/codegrowth:snapshot readme
/codegrowth:prune</code></pre>
<h3>From a terminal or CI</h3>
<pre><code>git clone https://github.com/nolawi/codegrowth
node codegrowth/cli/codegrowth.js snapshot
node codegrowth/cli/codegrowth.js prune</code></pre>
<p>See the <a href="https://github.com/nolawi/codegrowth#readme">README</a> for configuration and the GitHub Action.</p>
</section>

<footer>
codegrowth ${esc(v)} · MIT · Generated by <code>scripts/build-demo.js</code> from a scripted demo repo, so the numbers are real codegrowth output.
</footer>
</main>
<script>
(() => {
  const fig = document.querySelector('.figure');
  const svg = fig.querySelector('svg');
  const tip = fig.querySelector('.tooltip');
  const cross = svg.querySelector('.crosshair');
  const show = (hit) => {
    const x = hit.dataset.x;
    cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('visibility', 'visible');
    tip.innerHTML = '<strong></strong>';
    tip.firstChild.textContent = hit.dataset.title;
    for (const row of hit.dataset.rows.split('|')) { const d = document.createElement('div'); d.textContent = row; tip.appendChild(d); }
    tip.hidden = false;
    const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    const left = Number(x) * scale + 8 + svg.offsetLeft;
    tip.style.left = Math.min(left, fig.clientWidth - tip.offsetWidth - 8) + 'px';
    tip.style.top = '40px';
  };
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
  svg.querySelectorAll('.hit').forEach((h) => {
    h.addEventListener('mouseenter', () => show(h));
    h.addEventListener('focus', () => show(h));
  });
  svg.addEventListener('mouseleave', hide);
})();
</script>
</body>
</html>
`;
}

// The README's top image: the same chart codegrowth writes into READMEs,
// drawn from the demo story, with the agent-heavy and pruning weeks shaded.
export function heroSvg(data, theme) {
  const pts = data.full.points;
  const iBurst = pts.findIndex((p) => p.deps > pts[0].deps);
  const labelled = pts.map((p) => ({ ...p, label: p.label.slice(5) }));
  return growthChartSvg(labelled, theme, {
    height: 240,
    bands: [
      { from: iBurst, to: pts.length - 2, label: 'agent-heavy weeks', tone: 'warn' },
      { from: pts.length - 1, to: pts.length - 1, label: 'pruned', tone: 'good' },
    ],
  });
}

export function demoFiles(data) {
  return {
    'index.html': renderPage(data),
    'hero-light.svg': heroSvg(data, 'light'),
    'hero-dark.svg': heroSvg(data, 'dark'),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = process.argv[2] || join(ROOT, 'docs');
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(demoFiles(collectDemoData()))) {
    writeFileSync(join(dir, name), content);
    process.stdout.write(`wrote ${join(dir, name)}\n`);
  }
}
