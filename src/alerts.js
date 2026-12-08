import { fmtPct, pctChange, fmtSigned } from './format.js';

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Per-file line changes between the last two points, biggest growth first.
export function fileGrowth(snap) {
  const pts = snap.points;
  if (pts.length < 2) return [];
  const a = pts[pts.length - 2].fileLines;
  const b = pts[pts.length - 1].fileLines;
  if (!a || !b) return [];
  const out = [];
  for (const [path, { lines, category }] of b) {
    const before = a.get(path)?.lines ?? 0;
    if (lines !== before) out.push({ path, category, before, after: lines, delta: lines - before });
  }
  for (const [path, { lines, category }] of a) {
    if (!b.has(path)) out.push({ path, category, before: lines, after: 0, delta: -lines });
  }
  return out.sort((x, y) => y.delta - x.delta || x.path.localeCompare(y.path));
}

// Returns [{ id, message, data }]. Thresholds come from config.alerts.
export function computeAlerts(snap, t) {
  const pts = snap.points;
  const alerts = [];
  if (pts.length < 2) return alerts;
  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  const first = pts[0];
  const since = `since ${prev.label}`;
  const delta = last.totals.total - prev.totals.total;
  const pct = pctChange(prev.totals.total, last.totals.total);
  // A change is "material" when it is at least minLines and minPct of the codebase.
  const material = (d, base) => d >= t.minLines && (!base || (d / base) * 100 >= t.minPct);

  // 1. A big jump in the latest interval.
  if (delta >= t.minLines && pct !== null && pct > t.maxGrowthPct) {
    alerts.push({
      id: 'growth-spike',
      message: `Code grew ${fmtPct(pct)} (${fmtSigned(delta)} lines) ${since}, above the ${t.maxGrowthPct}% limit.`,
      data: { delta, pct },
    });
  }

  // 2. The latest interval grew much faster than the usual interval. Releases,
  // weeks and months are compared per interval; relative points ("1 week ago",
  // "1 month ago") are unevenly spaced, so they are compared per day.
  if (pts.length >= 4) {
    const perDay = ['ago', 'day', 'commit'].includes(snap.by) && pts.every((p) => Number.isFinite(p.time));
    const span = (a, b) => Math.max(b.time - a.time, 3600) / 86400;
    const rate = (i) => (pts[i].totals.total - pts[i - 1].totals.total) / (perDay ? span(pts[i - 1], pts[i]) : 1);
    const earlier = [];
    for (let i = 1; i < pts.length - 1; i++) earlier.push(rate(i));
    const base = median(earlier);
    const latest = rate(pts.length - 1);
    if (material(delta, prev.totals.total) && base > 0 && latest > t.baselineFactor * base) {
      const x = Math.round((latest / base) * 10) / 10;
      const message = perDay
        ? `Latest growth (${fmtSigned(delta)} lines ${since}, about ${fmtSigned(Math.round(latest))} a day) is ${x}x the usual pace (about ${fmtSigned(Math.round(base))} a day).`
        : `Latest growth (${fmtSigned(delta)} lines ${since}) is ${x}x the typical interval (${fmtSigned(Math.round(base))}).`;
      alerts.push({ id: 'above-baseline', message, data: { delta, baseline: base, factor: x, perDay } });
    }
  }

  // 3. Tests growing faster than source over the whole window.
  const dTests = last.totals.tests - first.totals.tests;
  const dSource = last.totals.source - first.totals.source;
  const pTests = pctChange(first.totals.tests, last.totals.tests);
  const pSource = pctChange(first.totals.source, last.totals.source);
  if (material(dTests, first.totals.total) && first.totals.source > 0 && first.totals.tests > 0 && pTests > 0) {
    if (pSource <= 0 || pTests > t.testsVsSourceFactor * pSource) {
      alerts.push({
        id: 'tests-outpace-source',
        message: `Tests grew ${fmtPct(pTests)} since ${first.label} while source grew ${fmtPct(pSource)}. Look for duplicated or oversized tests.`,
        data: { testsPct: pTests, sourcePct: pSource, testsDelta: dTests, sourceDelta: dSource },
      });
    }
  }

  // 4. One directory accounts for most of the latest growth.
  const dirDeltas = new Map();
  for (const k of new Set([...Object.keys(prev.dirs || {}), ...Object.keys(last.dirs || {})])) {
    const d = (last.dirs?.[k] || 0) - (prev.dirs?.[k] || 0);
    if (d > 0) dirDeltas.set(k, d);
  }
  const grown = [...dirDeltas.values()].reduce((s, d) => s + d, 0);
  if (material(grown, prev.totals.total) && dirDeltas.size > 0) {
    const [dir, d] = [...dirDeltas.entries()].sort((a, b) => b[1] - a[1])[0];
    const share = (d / grown) * 100;
    if (share >= t.concentrationPct) {
      const files = fileGrowth(snap).filter((f) => f.delta > 0 && (dir === '(root)' ? !f.path.includes('/') : f.path.startsWith(dir + '/'))).slice(0, 3);
      const top = files.length ? ` Biggest: ${files.map((f) => `${f.path} (${fmtSigned(f.delta)})`).join(', ')}.` : '';
      alerts.push({
        id: 'concentrated-growth',
        message: `${dir}/ accounts for ${Math.round(share)}% of new lines ${since} (${fmtSigned(d)} of ${fmtSigned(grown)}).${top}`,
        data: { dir, share, delta: d, files },
      });
    }
  }

  // 5. A burst of new dependencies.
  const dDeps = last.deps - prev.deps;
  if (dDeps > t.maxNewDeps) {
    alerts.push({
      id: 'deps-jump',
      message: `${dDeps} dependencies added ${since} (now ${last.deps}). Check for unused or overlapping packages.`,
      data: { delta: dDeps, deps: last.deps },
    });
  }

  const off = new Set(t.disable || []);
  return alerts.filter((a) => !off.has(a.id));
}

export function formatAlerts(alerts) {
  if (!alerts.length) return 'No growth alerts.';
  return alerts.map((a) => `! ${a.message}`).join('\n');
}

