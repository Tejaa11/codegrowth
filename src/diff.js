// Line growth between two commits, for PR comments and CI gates.
import { lsTree, readBlobs, git } from './git.js';
import { classify, countLines, CATEGORIES } from './classify.js';
import { isManifest, countDeps } from './deps.js';
import { fmtNum, fmtSigned, fmtPct, pctChange } from './format.js';

function measureTree(root, commit, config, cache, manifests) {
  const entries = lsTree(root, commit);
  const files = new Map();
  const need = [];
  for (const e of entries) {
    const category = classify(e.path, config);
    if (!category || e.size > config.maxFileBytes) continue;
    files.set(e.path, { sha: e.sha, category });
    if (!cache.has(e.sha)) need.push(e.sha);
    if (isManifest(e.path)) manifests.add(e.sha);
  }
  return { files, need };
}

export function resolveCommit(root, rev) {
  return git(['rev-parse', '--verify', `${rev}^{commit}`], root).trim();
}

export function diffCommits(root, config, baseRev, headRev = 'HEAD') {
  const base = resolveCommit(root, baseRev);
  const head = resolveCommit(root, headRev);
  const cache = new Map();
  const texts = new Map();
  const manifests = new Set();
  const a = measureTree(root, base, config, cache, manifests);
  const b = measureTree(root, head, config, cache, manifests);
  readBlobs(root, [...new Set([...a.need, ...b.need])], (sha, buf) => {
    cache.set(sha, countLines(buf));
    if (manifests.has(sha)) texts.set(sha, buf.toString('utf8'));
  });

  const total = (side) => {
    const t = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
    let deps = 0;
    for (const [path, f] of side.files) {
      const n = cache.get(f.sha);
      if (n === null || n === undefined) continue;
      t[f.category] += n;
      if (texts.has(f.sha)) deps += countDeps(path, texts.get(f.sha));
    }
    t.total = CATEGORIES.reduce((s, c) => s + t[c], 0);
    return { totals: t, deps };
  };

  const files = [];
  for (const path of new Set([...a.files.keys(), ...b.files.keys()])) {
    const fa = a.files.get(path);
    const fb = b.files.get(path);
    if (fa && fb && fa.sha === fb.sha) continue;
    const before = fa ? cache.get(fa.sha) ?? 0 : 0;
    const after = fb ? cache.get(fb.sha) ?? 0 : 0;
    if (before === after) continue;
    files.push({ path, category: (fb || fa).category, before, after, delta: after - before, isNew: !fa, removed: !fb });
  }
  files.sort((x, y) => y.delta - x.delta || x.path.localeCompare(y.path));

  const A = total(a);
  const B = total(b);
  const delta = Object.fromEntries([...CATEGORIES, 'total'].map((c) => [c, B.totals[c] - A.totals[c]]));
  const added = files.filter((f) => f.delta > 0).reduce((s, f) => s + f.delta, 0);
  const removed = -files.filter((f) => f.delta < 0).reduce((s, f) => s + f.delta, 0);
  return { base, head, before: A.totals, after: B.totals, delta, added, removed, depsBefore: A.deps, depsAfter: B.deps, files };
}

export const PR_MARKER = '<!-- codegrowth:pr -->';

export function diffMarkdown(d, { threshold = 0, top = 5 } = {}) {
  const over = threshold && d.delta.total >= threshold;
  const head = over
    ? `**codegrowth:** this PR grows the code by **${fmtSigned(d.delta.total)} lines** (${fmtPct(pctChange(d.before.total, d.after.total))}), over the ${fmtNum(threshold)}-line threshold.`
    : `**codegrowth:** this PR changes the code by ${fmtSigned(d.delta.total)} lines (${fmtPct(pctChange(d.before.total, d.after.total))}).`;
  const lines = [PR_MARKER, head, '', '| | Source | Tests | Docs | Config | Total |', '|:--|--:|--:|--:|--:|--:|'];
  const row = (label, t) => `| ${label} | ${CATEGORIES.map((c) => fmtNum(t[c])).join(' | ')} | ${fmtNum(t.total)} |`;
  lines.push(row('Before', d.before), row('After', d.after));
  lines.push(`| Change | ${CATEGORIES.map((c) => fmtSigned(d.delta[c])).join(' | ')} | ${fmtSigned(d.delta.total)} |`);
  const grown = d.files.filter((f) => f.delta > 0).slice(0, top);
  if (grown.length) {
    lines.push('', 'Biggest additions: ' + grown.map((f) => `\`${f.path}\` ${fmtSigned(f.delta)}${f.isNew ? ' (new)' : ''}`).join(', '));
  }
  const dDeps = d.depsAfter - d.depsBefore;
  if (dDeps) lines.push('', `Dependencies: ${d.depsBefore} → ${d.depsAfter} (${fmtSigned(dDeps)}).`);
  if (over) lines.push('', 'Before merging, check for duplicated helpers, dead code and unused dependencies (`npx codegrowth prune`, or `/codegrowth:prune` in Claude Code).');
  return lines.join('\n');
}
