import { firstParentLog, tagsOnHead, lsTree, readBlobs, isGitRepo, hasCommits, repoRoot } from './git.js';
import { classify, countLines, CATEGORIES } from './classify.js';
import { isManifest, countDeps } from './deps.js';
import { isoDate } from './format.js';

const DAY = 86400;
const GROUPING_DIRS = new Set(['src', 'lib', 'libs', 'packages', 'apps', 'app', 'services', 'modules', 'crates', 'cmd', 'internal', 'pkg', 'plugins']);

// The directory a file's growth is attributed to in alerts and reports.
export function dirKey(path) {
  const parts = path.split('/');
  if (parts.length === 1) return '(root)';
  if (parts.length > 2 && GROUPING_DIRS.has(parts[0])) return `${parts[0]}/${parts[1]}`;
  return parts[0];
}

// Relative points for --by ago: [label, days before now]. A point is the code as
// it stood at that moment, i.e. the last commit at or before it.
export const AGO_ANCHORS = [
  ['now', 0], ['1 day ago', 1], ['2 days ago', 2], ['3 days ago', 3], ['1 week ago', 7], ['2 weeks ago', 14],
  ['1 month ago', 30], ['2 months ago', 61], ['3 months ago', 91], ['6 months ago', 182],
  ['1 year ago', 365], ['2 years ago', 730], ['3 years ago', 1095], ['5 years ago', 1826],
];
// Which anchors survive when there are more than --points of them.
const AGO_PRIORITY = ['now', 'first commit', '1 week ago', '1 month ago', '1 day ago', '3 months ago', '1 year ago',
  '2 weeks ago', '6 months ago', '3 days ago', '2 years ago', '2 months ago', '5 years ago', '2 days ago', '3 years ago'];

function relDay(days) {
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

// "now", "40 min ago", "5 hours ago", "3 days ago": for commit-spaced points.
function relTime(secs) {
  if (secs < 60) return 'now';
  if (secs < 3600) return `${Math.round(secs / 60)} min ago`;
  if (secs < DAY) { const h = Math.round(secs / 3600); return h === 1 ? '1 hour ago' : `${h} hours ago`; }
  const d = Math.round(secs / DAY);
  return d === 1 ? '1 day ago' : `${d} days ago`;
}

// A finer label, used only when relTime gives two points the same label.
function relTimeFine(secs) {
  if (secs < 3600) return relTime(secs);
  if (secs < DAY) {
    const m = Math.round(secs / 60);
    const h = Math.floor(m / 60);
    return m % 60 ? `${h} h ${m % 60} min ago` : `${h} h ago`;
  }
  const h = Math.round(secs / 3600);
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} d ${h % 24} h ago` : `${d} d ago`;
}

function agoPoints(log, n, now) {
  const oldest = log[log.length - 1];
  const rank = (p) => AGO_PRIORITY.indexOf(p.label);
  const cands = [];
  const byCommit = new Map();
  for (const [label, days] of AGO_ANCHORS) {
    const t = now - days * DAY;
    const entry = days === 0 ? log[0] : log.find((e) => e.time <= t);
    if (!entry) break; // before the first commit
    const same = byCommit.get(entry.commit);
    if (same) {
      // Nothing changed in between, so both labels are true: keep the more useful one.
      if (rank({ label }) < rank(same)) same.label = label;
      continue;
    }
    const p = { label, commit: entry.commit, time: entry.time };
    byCommit.set(entry.commit, p);
    cands.push(p);
  }
  if (!byCommit.has(oldest.commit)) cands.push({ label: 'first commit', commit: oldest.commit, time: oldest.time });
  const keep = new Set([...cands].sort((a, b) => rank(a) - rank(b)).slice(0, n));
  return cands.filter((p) => keep.has(p)).reverse();
}

// The last commit of each of the last n days that have commits (UTC days).
function dayPoints(log, n, now) {
  const points = [];
  const today = Math.floor(now / DAY);
  let lastDay = null;
  for (const e of log) {
    const d = Math.floor(e.time / DAY);
    if (d === lastDay) continue;
    lastDay = d;
    points.push({ label: relDay(today - d), commit: e.commit, time: e.time });
    if (points.length === n) break;
  }
  if (points.length) points[0].label = 'now';
  return points.reverse();
}

// Picks up to n commits from first-parent history, oldest first.
// `now` (unix seconds) anchors the relative modes; it defaults to the clock.
export function selectPoints(cwd, { by = 'auto', points: n = 8, now = Math.floor(Date.now() / 1000) } = {}) {
  const log = firstParentLog(cwd);
  const head = log[0];
  now = Math.max(now, head.time);

  let mode = by;
  let tags = [];
  if (mode === 'auto' || mode === 'tag') tags = tagsOnHead(cwd);
  let points;
  if (mode === 'auto') {
    // Releases when there are enough of them; otherwise "now, 1 week ago,
    // 1 month ago, ...". A repo with fewer than 3 distinct moments (say, made
    // today) falls back to evenly spaced commits.
    if (tags.length >= 4) mode = 'tag';
    else {
      points = agoPoints(log, n, now);
      mode = points.length >= 3 ? 'ago' : 'commit';
    }
  }

  if (mode === 'ago') points = agoPoints(log, n, now);
  else if (mode === 'day') points = dayPoints(log, n, now);
  else if (mode === 'tag') {
    if (tags.length === 0) throw new Error('no tags reachable from HEAD; use --by week or --by month');
    const seen = new Set();
    const uniq = [];
    for (let i = tags.length - 1; i >= 0; i--) {
      if (seen.has(tags[i].commit)) continue;
      seen.add(tags[i].commit);
      uniq.unshift(tags[i]);
    }
    const timeOf = new Map(log.map((e) => [e.commit, e.time]));
    const atHead = uniq.length && uniq[uniq.length - 1].commit === head.commit;
    const picked = uniq.slice(-(atHead ? n : n - 1));
    points = picked.map((t) => ({ label: t.name, commit: t.commit, time: timeOf.get(t.commit) ?? t.time }));
    if (!atHead) points.push({ label: 'HEAD', commit: head.commit, time: head.time });
  } else if (mode === 'commit') {
    // Young repos: evenly spaced commits along first-parent history.
    const chrono = [...log].reverse();
    const idx = new Set();
    const k = Math.min(n, chrono.length);
    for (let i = 0; i < k; i++) idx.add(k === 1 ? chrono.length - 1 : Math.round((i * (chrono.length - 1)) / (k - 1)));
    points = [...idx].sort((a, b) => a - b).map((i) => ({ label: relTime(now - chrono[i].time), commit: chrono[i].commit, time: chrono[i].time }));
    const seen = new Map();
    for (const p of points) seen.set(p.label, (seen.get(p.label) || 0) + 1);
    for (const p of points) if (seen.get(p.label) > 1) p.label = relTimeFine(now - p.time);
    points[points.length - 1].label = 'now';
  } else {
    const boundaries = [head.time];
    if (mode === 'week') {
      // Calendar weeks (Monday 00:00 UTC), so labels stay put between runs.
      const d = new Date(head.time * 1000);
      const monday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000 - ((d.getUTCDay() + 6) % 7) * DAY;
      for (let i = 0; i < n - 1; i++) boundaries.push(monday - i * 7 * DAY - 1); // end of the previous week
    } else {
      const d = new Date(head.time * 1000);
      let y = d.getUTCFullYear();
      let m = d.getUTCMonth();
      for (let i = 1; i < n; i++) {
        boundaries.push(Date.UTC(y, m, 1) / 1000 - 1); // end of the previous month
        m -= 1;
        if (m < 0) { m = 11; y -= 1; }
      }
    }
    points = [];
    for (const b of boundaries) {
      const entry = log.find((e) => e.time <= b);
      if (!entry) break;
      points.push({ label: isoDate(b), commit: entry.commit, time: entry.time });
    }
    points.reverse();
  }
  // Last resort: make labels unique with the commit's short SHA.
  const counts = new Map();
  for (const p of points) counts.set(p.label, (counts.get(p.label) || 0) + 1);
  for (const p of points) if (counts.get(p.label) > 1) p.label = `${p.label} ${p.commit.slice(0, 7)}`;
  return { by: mode, points };
}

// Measures each point. Returns the snapshot; the first and last two points carry
// a non-enumerable `fileLines` Map(path -> { lines, category }) for alerts.
export function snapshot(cwd, config, overrides = {}) {
  if (!isGitRepo(cwd)) throw new Error(`not a git repository: ${cwd}`);
  if (!hasCommits(cwd)) throw new Error('the repository has no commits yet');
  const root = repoRoot(cwd);
  const opts = { by: overrides.by || config.by, points: overrides.points || config.points, now: overrides.now };
  if (opts.now === undefined) delete opts.now;
  const { by, points } = selectPoints(root, opts);
  if (overrides.onProgress) overrides.onProgress(`measuring ${points.length} point${points.length === 1 ? '' : 's'} (by ${by})...`);

  const lineCache = new Map(); // sha -> lines | null
  const manifestText = new Map(); // sha -> text
  const trees = points.map((p) => lsTree(root, p.commit));

  const want = new Set();
  const manifestShas = new Set();
  const classified = trees.map((entries) => entries.map((e) => {
    const category = classify(e.path, config);
    if (category && e.size <= config.maxFileBytes && !lineCache.has(e.sha)) want.add(e.sha);
    if (category && isManifest(e.path)) manifestShas.add(e.sha);
    return { ...e, category };
  }));

  readBlobs(root, [...want], (sha, buf) => {
    lineCache.set(sha, countLines(buf));
    if (manifestShas.has(sha)) manifestText.set(sha, buf.toString('utf8'));
  });

  const result = points.map((p, i) => {
    const totals = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
    const dirs = {};
    const fileLines = new Map();
    let files = 0;
    let skipped = 0;
    let deps = 0;
    for (const e of classified[i]) {
      const lines = e.category ? lineCache.get(e.sha) : null;
      if (lines === null || lines === undefined) { skipped++; continue; }
      files++;
      totals[e.category] += lines;
      const dk = dirKey(e.path);
      dirs[dk] = (dirs[dk] || 0) + lines;
      if (manifestText.has(e.sha)) deps += countDeps(e.path, manifestText.get(e.sha));
      fileLines.set(e.path, { lines, category: e.category });
    }
    totals.total = CATEGORIES.reduce((s, c) => s + totals[c], 0);
    const point = { label: p.label, date: isoDate(p.time), time: p.time, commit: p.commit, totals, deps, files, skipped, dirs };
    if (i === 0 || i >= points.length - 2) Object.defineProperty(point, 'fileLines', { value: fileLines, enumerable: false });
    return point;
  });

  return { version: 1, generatedAt: new Date().toISOString(), by, points: result };
}
