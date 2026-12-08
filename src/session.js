// Tracks how many lines a Claude Code session adds, for the session hooks.
//
// At session start we record HEAD and the current size of every file that is
// already modified or untracked. Later we compare each changed file's size on
// disk against that record (or against HEAD at start for files that were
// clean), so pre-existing local edits are not blamed on the session.

import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, readdirSync, rmSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, sep } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { classify, countLines, CATEGORIES } from './classify.js';
import { lsTree, readBlobs } from './git.js';
import { fmtNum, fmtSigned } from './format.js';

function gitOut(args, cwd) {
  const r = spawnSync('git', args, { cwd, maxBuffer: 1 << 30, windowsHide: true });
  if (r.status !== 0) return null;
  return r.stdout.toString('utf8');
}

function headCommit(root) {
  const out = gitOut(['rev-parse', '--verify', '-q', 'HEAD'], root);
  return out ? out.trim() : null;
}

function splitZ(out) {
  return out ? out.split('\0').filter(Boolean) : [];
}

// Files that differ from `base` in the working tree, plus untracked files.
export function changedFiles(root, base) {
  const tracked = base ? splitZ(gitOut(['diff', '--name-only', '-z', '--no-renames', base], root)) : splitZ(gitOut(['ls-files', '-z'], root));
  const untracked = splitZ(gitOut(['ls-files', '--others', '--exclude-standard', '-z'], root));
  return [...new Set([...tracked, ...untracked])];
}

function linesOnDisk(root, path, maxBytes) {
  const full = join(root, path);
  try {
    const st = statSync(full);
    if (!st.isFile() || st.size > maxBytes) return null;
    return countLines(readFileSync(full));
  } catch {
    return 0; // deleted
  }
}

function linesAtCommit(root, commit, path) {
  if (!commit) return 0;
  const r = spawnSync('git', ['cat-file', 'blob', `${commit}:${path}`], { cwd: root, maxBuffer: 1 << 30, windowsHide: true });
  if (r.status !== 0) return 0;
  return countLines(r.stdout);
}

export function stateDir() {
  return join(process.env.CLAUDE_PLUGIN_DATA || join(tmpdir(), 'codegrowth'), 'sessions');
}

function statePath(dir, sessionId) {
  return join(dir, `${String(sessionId).replace(/[^A-Za-z0-9_-]/g, '_')}.json`);
}

export function startSession(root, config, sessionId, dir = stateDir()) {
  const head = headCommit(root);
  const files = {};
  for (const p of changedFiles(root, head)) {
    if (!classify(p, config)) continue;
    files[p] = linesOnDisk(root, p, config.maxFileBytes);
  }
  mkdirSync(dir, { recursive: true });
  // Forget sessions older than a week.
  const weekAgo = Date.now() - 7 * 86400 * 1000;
  for (const f of readdirSync(dir)) {
    try { if (statSync(join(dir, f)).mtimeMs < weekAgo) rmSync(join(dir, f), { force: true }); } catch { /* ignore */ }
  }
  const state = { root, head, startedAt: new Date().toISOString(), files, warnedLevel: 0 };
  // Only measure the whole codebase when a percentage limit asks for it.
  if (config.session.maxPct > 0 && head) state.baseLines = linesAtHead(root, head, config);
  writeFileSync(statePath(dir, sessionId), JSON.stringify(state));
  return state;
}

// Lines in the counted files at `commit`, as snapshot counts them.
function linesAtHead(root, commit, config) {
  const shas = [];
  for (const e of lsTree(root, commit)) {
    if (classify(e.path, config) && e.size <= config.maxFileBytes) shas.push(e.sha);
  }
  const per = new Map();
  readBlobs(root, [...new Set(shas)], (sha, buf) => per.set(sha, countLines(buf)));
  return shas.reduce((sum, sha) => sum + (per.get(sha) || 0), 0);
}

export function loadSession(sessionId, dir = stateDir()) {
  const p = statePath(dir, sessionId);
  if (!existsSync(p)) return null;
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
}

export function saveSession(sessionId, state, dir = stateDir()) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(statePath(dir, sessionId), JSON.stringify(state));
}

export function endSession(sessionId, dir = stateDir()) {
  rmSync(statePath(dir, sessionId), { force: true });
}

// Line changes since the session started: { net, added, removed, byCategory, files: [{path, delta}] }.
export function measureSession(state, config) {
  const { root, head } = state;
  const paths = new Set([...changedFiles(root, head), ...Object.keys(state.files)]);
  const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  const files = [];
  for (const path of paths) {
    const category = classify(path, config);
    if (!category) continue;
    const now = linesOnDisk(root, path, config.maxFileBytes);
    const before = path in state.files ? state.files[path] : linesAtCommit(root, head, path);
    if (now === null || before === null) continue;
    const delta = now - before;
    if (delta === 0) continue;
    byCategory[category] += delta;
    files.push({ path, category, delta });
  }
  files.sort((a, b) => b.delta - a.delta || a.path.localeCompare(b.path));
  const added = files.filter((f) => f.delta > 0).reduce((s, f) => s + f.delta, 0);
  const removed = -files.filter((f) => f.delta < 0).reduce((s, f) => s + f.delta, 0);
  return { net: added - removed, added, removed, byCategory, files };
}

export function sessionSummary(m, limit) {
  const parts = CATEGORIES.filter((c) => m.byCategory[c]).map((c) => `${c} ${fmtSigned(m.byCategory[c])}`);
  const grown = m.files.filter((f) => f.delta > 0);
  let s = `codegrowth: this session grew the code by ${fmtSigned(m.net)} lines`;
  if (parts.length) s += ` (${parts.join(', ')})`;
  s += ` across ${m.files.length} file${m.files.length === 1 ? '' : 's'}`;
  if (limit) s += `, over the ${fmtNum(limit)}-line limit`;
  s += '.';
  if (grown.length) s += ` Biggest: ${grown[0].path} (${fmtSigned(grown[0].delta)}).`;
  return s;
}

// The plugin's "Session warnings" option, when the user turned it off.
export function sessionWarningsOff() {
  return String(process.env.CLAUDE_PLUGIN_OPTION_SESSION_WARNINGS).toLowerCase() === 'false';
}

// Folders listed in the plugin's "Repos to skip" option, as absolute paths.
export function disabledRepos() {
  const raw = process.env.CLAUDE_PLUGIN_OPTION_DISABLED_REPOS || '';
  return raw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).map((p) => {
    if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) p = join(homedir(), p.slice(1));
    return resolve(p.replace(/[\\/]\*+$/, ''));
  });
}

// True when the session hooks should stay silent for this repo without a
// committed .codegrowth.json: CODEGROWTH_DISABLE=1, or the repo is inside a
// folder listed in the "Repos to skip" plugin option.
export function trackingOff(root) {
  if (/^(1|true|yes|on)$/i.test(process.env.CODEGROWTH_DISABLE || '')) return true;
  const real = (p) => { try { return realpathSync.native(p); } catch { return p; } };
  const norm = (p) => { const x = real(resolve(p)); return process.platform === 'win32' ? x.toLowerCase() : x; };
  const r = norm(root);
  return disabledRepos().some((d) => {
    const dir = norm(d);
    return r === dir || r.startsWith(dir.endsWith(sep) ? dir : dir + sep);
  });
}

// The line limit for a session: the plugin option or session.maxLines, or
// session.maxPct of the codebase at session start when that is lower.
export function sessionLimit(config, state = null) {
  const env = Number(process.env.CLAUDE_PLUGIN_OPTION_SESSION_MAX_LINES);
  const lines = Number.isFinite(env) && env > 0 ? env : config.session.maxLines;
  const pct = config.session.maxPct;
  if (!(pct > 0) || !state || !state.baseLines) return lines;
  return Math.min(lines, Math.max(1, Math.round((state.baseLines * pct) / 100)));
}

