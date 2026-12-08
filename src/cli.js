import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { startSession, loadSession, saveSession, endSession, measureSession, sessionSummary, sessionLimit, sessionWarningsOff, trackingOff } from './session.js';
import { isGitRepo } from './git.js';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, starterConfig, CONFIG_FILE } from './config.js';
import { snapshot } from './snapshot.js';
import { writeReadme } from './readme.js';
import { computeAlerts, formatAlerts } from './alerts.js';
import { pruneReport } from './prune.js';
import { diffCommits, diffMarkdown } from './diff.js';
import { repoRoot } from './git.js';
import { relative } from 'node:path';
import { fmtNum, fmtPct, pctChange, textTable, sparkText } from './format.js';

const HELP = `codegrowth - notice when your codebase grows too fast, and prune it

Usage: codegrowth <command> [options]

Commands:
  snapshot             Measure code size over git history
                         --by auto|ago|day|tag|week|month|commit
                                                    how to space points
                         --points <n>               how many points (default 8)
                         --json                     print JSON
  readme               Write the codegrowth block into README.md (between markers)
                         --file <path>              markdown file (default README.md)
                         --no-svg                   skip the chart images
                         --check                    exit 1 if the block is out of date
  check                Report growth alerts
                         --fail                     exit 1 when there are alerts
                         --json                     print JSON
  prune                Suggest what to cut: duplicates, unreferenced files, unused
                       dependencies, biggest recent additions (never deletes)
                         --limit <n>                items per section (default 10)
                         --json                     print JSON
  diff <base> [<head>] Line growth between two commits (default head: HEAD)
                         --markdown                 PR-comment markdown
                         --threshold <lines>        flag growth at or above this
                         --fail                     exit 1 when over the threshold
                         --json                     print JSON
  hook <event>         Claude Code hook entry point (session-start, stop, session-end);
                         reads the hook's JSON on stdin
  init                 Write a starter ${CONFIG_FILE}
  config               Print the resolved configuration
  help                 Show this help
  version              Print the version

Common options:
  -C, --cwd <dir>      Run in <dir> instead of the current directory
  -c, --config <file>  Use this config file instead of ${CONFIG_FILE}
`;

// Parses "--flag value", "--flag=value", "-f value" and boolean "--flag".
// `spec` maps option names (and short aliases) to "string" | "boolean" | "number".
export function parseArgs(argv, spec) {
  const opts = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') { positional.push(...argv.slice(i + 1)); break; }
    if (!arg.startsWith('-') || arg === '-') { positional.push(arg); continue; }
    let name = arg.replace(/^--?/, '');
    let value;
    const eq = name.indexOf('=');
    if (eq !== -1) { value = name.slice(eq + 1); name = name.slice(0, eq); }
    let negate = false;
    if (!(name in spec) && name.startsWith('no-') && spec[name.slice(3)] === 'boolean') {
      name = name.slice(3); negate = true;
    }
    const type = spec[name];
    if (!type) throw new Error(`unknown option ${arg}`);
    const key = spec.alias?.[name] ?? name;
    if (type === 'boolean') {
      opts[key] = negate ? false : value === undefined ? true : value !== 'false';
    } else {
      if (value === undefined) {
        value = argv[++i];
        if (value === undefined) throw new Error(`option ${arg} needs a value`);
      }
      if (type === 'number') {
        const n = Number(value);
        if (!Number.isFinite(n)) throw new Error(`option ${arg} needs a number`);
        value = n;
      }
      opts[key] = value;
    }
  }
  return { opts, positional };
}

export const COMMON = {
  cwd: 'string', C: 'string',
  config: 'string', c: 'string',
  help: 'boolean', h: 'boolean',
  alias: { C: 'cwd', c: 'config', h: 'help' },
};

export function version() {
  const pkg = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'));
  return pkg.version;
}

function out(io, text) {
  io.stdout.write(text.endsWith('\n') ? text : text + '\n');
}

const SNAPSHOT_OPTS = { ...COMMON, by: 'string', points: 'number', json: 'boolean' };

export function takeSnapshot(argv, io, extra = {}) {
  const { opts, positional } = parseArgs(argv, { ...SNAPSHOT_OPTS, ...extra });
  const cwd = opts.cwd || io.cwd;
  const config = loadConfig(cwd, opts.config);
  if (opts.by && !['auto', 'ago', 'day', 'tag', 'week', 'month', 'commit'].includes(opts.by)) throw new Error('--by must be auto, ago, day, tag, week, month or commit');
  // A short status line on interactive terminals, erased once the numbers are in.
  const tty = !opts.json && io.stderr && io.stderr.isTTY;
  let shown = false;
  const onProgress = tty ? (msg) => { io.stderr.write(msg); shown = true; } : undefined;
  try {
    const snap = snapshot(cwd, config, { by: opts.by, points: opts.points, onProgress });
    return { snap, config, opts, positional, cwd };
  } finally {
    if (shown) io.stderr.write('\r\x1b[K');
  }
}

export function snapshotTable(snap) {
  const rows = snap.points.map((p) => [
    p.label, fmtNum(p.totals.source), fmtNum(p.totals.tests), fmtNum(p.totals.docs),
    fmtNum(p.totals.config), fmtNum(p.totals.total), String(p.deps),
  ]);
  const first = snap.points[0];
  const last = snap.points[snap.points.length - 1];
  const since = snap.points.length > 1 ? `, ${fmtPct(pctChange(first.totals.total, last.totals.total))} since ${first.label}` : '';
  const spark = snap.points.length > 1 ? `${sparkText(snap.points.map((p) => p.totals.total))}  ` : '';
  const summary = `${spark}${fmtNum(last.totals.total)} lines in ${last.files} files${since} (by ${snap.by})`;
  return `${textTable(['point', 'source', 'tests', 'docs', 'config', 'total', 'deps'], rows)}\n\n${summary}`;
}

function readStdin(io) {
  if (typeof io.stdinText === 'string') return io.stdinText;
  if (process.stdin.isTTY) return '';
  try { return readFileSync(0, 'utf8'); } catch { return ''; }
}

// Runs one Claude Code hook event. Hooks must never get in the user's way,
// so every failure is swallowed (set CODEGROWTH_DEBUG=1 to see it).
async function runHook(event, io) {
  let input = {};
  try { input = JSON.parse(readStdin(io) || '{}'); } catch { /* not JSON */ }
  const cwd = input.cwd || io.cwd;
  const sessionId = input.session_id || 'default';
  if (!isGitRepo(cwd)) return 0;
  const root = repoRoot(cwd);
  if (trackingOff(root)) return 0;
  const config = loadConfig(root);
  if (config.session.enabled === false || sessionWarningsOff()) return 0;
  if (event === 'session-start') {
    startSession(root, config, sessionId, io.stateDir);
    return 0; // SessionStart stdout becomes model context, so print nothing
  }
  const state = loadSession(sessionId, io.stateDir);
  if (!state) {
    if (event === 'stop') startSession(root, config, sessionId, io.stateDir); // plugin enabled mid-session
    return 0;
  }
  const limit = sessionLimit(config, state);
  const m = measureSession(state, config);
  if (event === 'stop') {
    const level = Math.floor(m.net / limit);
    if (m.net > limit && level > (state.warnedLevel || 0)) {
      out(io, JSON.stringify({ systemMessage: `${sessionSummary(m, limit)} Consider /codegrowth:prune before adding more.` }));
      saveSession(sessionId, { ...state, warnedLevel: level }, io.stateDir);
    }
    return 0;
  }
  if (event === 'session-end') {
    if (m.net > limit) out(io, JSON.stringify({ systemMessage: sessionSummary(m, limit) }));
    endSession(sessionId, io.stateDir);
    return 0;
  }
  throw new Error(`unknown hook event "${event}" (use session-start, stop or session-end)`);
}

export function formatPrune(r) {
  const lines = ['Prune suggestions (codegrowth only suggests; nothing was changed)'];
  const section = (title, items, fmt) => {
    lines.push('', title);
    if (!items.length) lines.push('  none found');
    else for (const it of items) lines.push(`  ${fmt(it)}`);
  };
  if (r.since) section(`Biggest additions since ${r.since}`, r.biggestAdditions, (a) => `+${fmtNum(a.delta).padEnd(5)} ${a.path}${a.isNew ? ' (new)' : ''}`);
  section(`Duplicate files (${fmtNum(r.totals.duplicateFileLines)} redundant lines)`, r.duplicateFiles, (d) => `${String(d.lines).padStart(5)} lines  ${d.paths.join(' = ')}`);
  section('Duplicated blocks', r.duplicateBlocks, (b) => `${String(b.lines).padStart(5)} lines  ${b.occurrences.map((o) => `${o.path}:${o.start}-${o.end}`).join('  ~  ')}`);
  section('Files nothing seems to import (verify before removing)', r.unreferencedFiles, (f) => `${String(f.lines).padStart(5)} lines  ${f.path}`);
  section('Dependencies nothing seems to import', r.unusedDependencies, (d) => `${d.name}  (${d.manifest} ${d.field})`);
  lines.push('', 'Dedicated tools for a deeper pass');
  if (!r.tools.length) lines.push('  none for this stack');
  for (const t of r.tools) lines.push(`  ${t.name}: ${t.why}. ${t.installed ? `Run: ${t.command}` : `Not installed (${t.install})`}`);
  return lines.join('\n');
}

const commands = {
  async hook(argv, io) {
    const event = argv[0];
    if (!['session-start', 'stop', 'session-end'].includes(event)) {
      io.stderr.write(`codegrowth: unknown hook event "${event}" (use session-start, stop or session-end)\n`);
      return 2;
    }
    try {
      return await runHook(event, io);
    } catch (err) {
      if (process.env.CODEGROWTH_DEBUG) io.stderr.write(`codegrowth hook: ${err.stack || err}\n`);
      return 0;
    }
  },

  async snapshot(argv, io) {
    const { snap, opts } = takeSnapshot(argv, io);
    out(io, opts.json ? JSON.stringify(snap, null, 2) : snapshotTable(snap));
    return 0;
  },

  async readme(argv, io) {
    const { snap, config, opts, cwd } = takeSnapshot(argv, io, { file: 'string', svg: 'boolean', check: 'boolean' });
    const root = repoRoot(cwd);
    const notes = config.readme.alerts ? computeAlerts(snap, config.alerts).slice(0, 1).map((a) => `⚠️ ${a.message}`) : [];
    const res = writeReadme(root, snap, config, { file: opts.file, svg: opts.svg, check: opts.check, notes });
    const names = res.changed.map((f) => relative(root, f).split('\\').join('/'));
    if (opts.check) {
      if (names.length) { out(io, `out of date: ${names.join(', ')} (run: codegrowth readme)`); return 1; }
      out(io, 'up to date');
      return 0;
    }
    out(io, names.length ? `updated ${names.join(', ')}` : 'already up to date');
    return 0;
  },

  async check(argv, io) {
    const { snap, config, opts } = takeSnapshot(argv, io, { fail: 'boolean' });
    const alerts = computeAlerts(snap, config.alerts);
    if (opts.json) out(io, JSON.stringify({ alerts: alerts.map(({ id, message, data }) => ({ id, message, data })) }, null, 2));
    else out(io, formatAlerts(alerts));
    return opts.fail && alerts.length ? 1 : 0;
  },

  async prune(argv, io) {
    const { snap, config, opts, cwd } = takeSnapshot(argv, io, { limit: 'number' });
    const report = pruneReport(repoRoot(cwd), config, { snapshot: snap, limit: opts.limit || 10 });
    out(io, opts.json ? JSON.stringify(report, null, 2) : formatPrune(report));
    return 0;
  },

  async diff(argv, io) {
    const { opts, positional } = parseArgs(argv, { ...COMMON, markdown: 'boolean', json: 'boolean', threshold: 'number', fail: 'boolean' });
    const cwd = opts.cwd || io.cwd;
    if (!positional[0]) throw new Error('usage: codegrowth diff <base> [<head>]');
    const config = loadConfig(cwd, opts.config);
    const d = diffCommits(repoRoot(cwd), config, positional[0], positional[1] || 'HEAD');
    const over = Boolean(opts.threshold) && d.delta.total >= opts.threshold;
    if (opts.json) out(io, JSON.stringify({ ...d, threshold: opts.threshold ?? null, over }, null, 2));
    else if (opts.markdown) out(io, diffMarkdown(d, { threshold: opts.threshold }));
    else {
      const rows = ['source', 'tests', 'docs', 'config', 'total'].map((c) => [c, fmtNum(d.before[c]), fmtNum(d.after[c]), (d.delta[c] > 0 ? '+' : '') + fmtNum(d.delta[c])]);
      out(io, `${textTable(['', 'before', 'after', 'change'], rows)}\n\n+${fmtNum(d.added)} / -${fmtNum(d.removed)} lines in ${d.files.length} files`);
    }
    return opts.fail && over ? 1 : 0;
  },

  async init(argv, io) {
    const { opts } = parseArgs(argv, { ...COMMON, force: 'boolean' });
    const cwd = opts.cwd || io.cwd;
    const path = join(cwd, CONFIG_FILE);
    if (existsSync(path) && !opts.force) {
      out(io, `${CONFIG_FILE} already exists (use --force to overwrite)`);
      return 1;
    }
    writeFileSync(path, JSON.stringify(starterConfig(), null, 2) + '\n');
    out(io, `wrote ${CONFIG_FILE}`);
    return 0;
  },

  async config(argv, io) {
    const { opts } = parseArgs(argv, COMMON);
    const cwd = opts.cwd || io.cwd;
    out(io, JSON.stringify(loadConfig(cwd, opts.config), null, 2));
    return 0;
  },

  async help(_argv, io) {
    out(io, HELP);
    return 0;
  },

  async version(_argv, io) {
    out(io, version());
    return 0;
  },
};

export function registerCommand(name, fn) {
  commands[name] = fn;
}

export async function main(argv, io = { stdout: process.stdout, stderr: process.stderr, cwd: process.cwd() }) {
  const [cmd = 'help', ...rest] = argv;
  if (cmd === '--help' || cmd === '-h') return commands.help(rest, io);
  if (cmd === '--version' || cmd === '-v') return commands.version(rest, io);
  const fn = commands[cmd];
  if (!fn) {
    io.stderr.write(`codegrowth: unknown command "${cmd}"\n\n${HELP}`);
    return 2;
  }
  if (rest.includes('--help') || rest.includes('-h')) return commands.help(rest, io);
  return fn(rest, io);
}
