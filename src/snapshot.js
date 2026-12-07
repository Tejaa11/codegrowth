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

// Picks up to n commits from first-parent history, oldest first.
export function selectPoints(cwd, { by = 'auto', points: n = 8 } = {}) {
  const log = firstParentLog(cwd);
  const head = log[0];
  const oldest = log[log.length - 1];

  let mode = by;
  let tags = [];
  if (mode === 'auto' || mode === 'tag') tags = tagsOnHead(cwd);
  if (mode === 'auto') {
    const span = head.time - oldest.time;
    if (tags.length >= 4) mode = 'tag';
    else if (span < (n - 1) * 7 * DAY) mode = 'commit';
    else if (span <= (n - 1) * 28 * DAY) mode = 'week';
    else mode = 'month';
  }

  let points;
  if (mode === 'tag') {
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
    points = [...idx].sort((a, b) => a - b).map((i) => ({ label: isoDate(chrono[i].time), commit: chrono[i].commit, time: chrono[i].time }));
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
  // Make labels unique when several points fall on the same day.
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
  const opts = { by: overrides.by || config.by, points: overrides.points || config.points };
  const { by, points } = selectPoints(root, opts);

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
    const point = { label: p.label, date: isoDate(p.time), commit: p.commit, totals, deps, files, skipped, dirs };
    if (i === 0 || i >= points.length - 2) Object.defineProperty(point, 'fileLines', { value: fileLines, enumerable: false });
    return point;
  });

  return { version: 1, generatedAt: new Date().toISOString(), by, points: result };
}
