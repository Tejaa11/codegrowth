// "Tree shake" suggestions: places where the codebase could likely shrink.
// Suggests only; nothing here deletes or edits files.
//
// Built-in checks are dependency-free heuristics that work on the working
// tree (so uncommitted agent output is included):
//   - duplicate files (identical content)
//   - duplicated code blocks (normalized, line-window hashing)
//   - files nothing seems to import (JS/TS and Python)
//   - declared dependencies nothing seems to import (npm and Python)
//   - the biggest recent additions (from the snapshot)
// It also lists dedicated tools (knip, depcheck, vulture, ...) that fit the
// repo and whether they are installed.

import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { classify, countLines, isCodeFile } from './classify.js';

function lsFiles(root) {
  const r = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, maxBuffer: 1 << 30, windowsHide: true });
  if (r.status !== 0) throw new Error(`git ls-files failed: ${String(r.stderr).trim()}`);
  return [...new Set(r.stdout.toString('utf8').split('\0').filter(Boolean))];
}

// Reads the counted text files in the working tree: [{ path, category, text, lines }].
export function readWorkingTree(root, config) {
  const files = [];
  for (const path of lsFiles(root)) {
    const category = classify(path, config);
    if (!category) continue;
    const full = join(root, path);
    let st;
    try { st = statSync(full); } catch { continue; } // deleted but still in the index
    if (!st.isFile() || st.size > config.maxFileBytes) continue;
    const buf = readFileSync(full);
    const lines = countLines(buf);
    if (lines === null) continue;
    files.push({ path, category, text: buf.toString('utf8'), lines });
  }
  return files;
}

const ext = (p) => (p.match(/\.([^./]+)$/) || [])[1]?.toLowerCase() || '';
const JS_EXT = new Set(['js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'vue', 'svelte', 'astro']);
const PY_EXT = new Set(['py', 'pyi']);

// ---------- duplicate files ----------

export function duplicateFiles(files, { minLines = 10 } = {}) {
  const byHash = new Map();
  for (const f of files) {
    if (f.lines < minLines || f.category === 'docs' || posix.basename(f.path).startsWith('.')) continue; // .gitignore copies etc.
    const h = createHash('sha1').update(f.text.replace(/\r\n/g, '\n')).digest('hex');
    if (!byHash.has(h)) byHash.set(h, []);
    byHash.get(h).push(f);
  }
  return [...byHash.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({ paths: g.map((f) => f.path).sort(), lines: g[0].lines, wasted: g[0].lines * (g.length - 1) }))
    .sort((a, b) => b.wasted - a.wasted || a.paths[0].localeCompare(b.paths[0]));
}

// ---------- duplicated blocks ----------

function normalizeLine(l) {
  return l.trim().replace(/\s+/g, ' ');
}

// A line carries signal if it is more than punctuation or a lone keyword.
function meaningful(n) {
  return n.length >= 4 && /[A-Za-z0-9]/.test(n) && !/^(\/\/|#|\*|\/\*|\*\/)/.test(n) && !/^(import|from|export \{|\}|\)|\]|end|else|return;?|break;?|pass)\b/.test(n);
}

// Finds blocks of >= window meaningful lines that appear in more than one
// place. Returns [{ lines, occurrences: [{ path, start, end }] }], largest first.
export function duplicateBlocks(files, { window = 8, maxFiles = 5000, wholeFileDupes = new Set() } = {}) {
  const seqs = [];
  for (const f of files.slice(0, maxFiles)) {
    if (f.category !== 'source' && f.category !== 'tests') continue;
    if (!isCodeFile(f.path) || wholeFileDupes.has(f.path)) continue;
    const raw = f.text.split(/\r?\n/);
    const seq = [];
    raw.forEach((l, i) => {
      const n = normalizeLine(l);
      if (meaningful(n)) seq.push({ n, line: i + 1 });
    });
    if (seq.length >= window) seqs.push({ path: f.path, seq });
  }

  const index = new Map(); // hash -> [{ file, pos }]
  seqs.forEach((s, fi) => {
    for (let i = 0; i + window <= s.seq.length; i++) {
      const key = s.seq.slice(i, i + window).map((x) => x.n).join('\n');
      const h = createHash('sha1').update(key).digest('base64');
      let arr = index.get(h);
      if (!arr) { arr = []; index.set(h, arr); }
      if (arr.length < 50) arr.push({ fi, pos: i });
    }
  });

  // Grow each pair of matching windows into the longest common run.
  const seen = new Set();
  const blocks = [];
  for (const occ of index.values()) {
    if (occ.length < 2) continue;
    const a = occ[0];
    for (const b of occ.slice(1)) {
      if (a.fi === b.fi && Math.abs(a.pos - b.pos) < window) continue;
      const key = `${a.fi}:${a.pos}:${b.fi}:${b.pos}`;
      if (seen.has(key)) continue;
      const sa = seqs[a.fi].seq;
      const sb = seqs[b.fi].seq;
      let len = window;
      while (a.pos + len < sa.length && b.pos + len < sb.length && sa[a.pos + len].n === sb[b.pos + len].n) {
        if (a.fi === b.fi && a.pos + len >= b.pos) break;
        len++;
      }
      // Mark every window inside this run as seen so it is reported once.
      for (let k = 0; k + window <= len; k++) seen.add(`${a.fi}:${a.pos + k}:${b.fi}:${b.pos + k}`);
      blocks.push({
        lines: sb[b.pos + len - 1].line - sb[b.pos].line + 1,
        occurrences: [
          { path: seqs[a.fi].path, start: sa[a.pos].line, end: sa[a.pos + len - 1].line },
          { path: seqs[b.fi].path, start: sb[b.pos].line, end: sb[b.pos + len - 1].line },
        ],
      });
    }
  }
  // Drop blocks contained in a bigger reported block for the same pair of files.
  blocks.sort((x, y) => y.lines - x.lines);
  const kept = [];
  for (const b of blocks) {
    const inside = kept.some((k) => k.occurrences.every((o, i) => o.path === b.occurrences[i].path
      && o.start <= b.occurrences[i].start && o.end >= b.occurrences[i].end));
    if (!inside) kept.push(b);
  }
  return kept;
}

// ---------- imports ----------

const JS_IMPORT = /(?:import\s[^'"`;]*?from\s*|import\s*\(\s*|import\s+|require\s*\(\s*|export\s[^'"`;]*?from\s*)['"`]([^'"`]+)['"`]/g;
const PY_IMPORT = /^\s*(?:from\s+([.\w]+)\s+import\s+([\w*, ()]+)|import\s+([\w., ]+))/gm;

export function jsSpecifiers(text) {
  const out = [];
  for (const m of text.matchAll(JS_IMPORT)) out.push(m[1]);
  return out;
}

export function pyImports(text) {
  const out = [];
  for (const m of text.matchAll(PY_IMPORT)) {
    if (m[1]) {
      out.push(m[1]);
      for (const name of m[2].replace(/[()]/g, '').split(',')) {
        const n = name.trim().split(/\s+as\s+/)[0];
        if (n && n !== '*') out.push(`${m[1]}${m[1].endsWith('.') ? '' : '.'}${n}`);
      }
    } else {
      for (const part of m[3].split(',')) out.push(part.trim().split(/\s+as\s+/)[0]);
    }
  }
  return out.filter(Boolean);
}

function stripExt(p) {
  return p.replace(/\.[^./]+$/, '');
}

// Files under source dirs that no other file imports. Heuristic: a file
// counts as referenced if any import specifier resolves to it, or ends in its
// name. Entry points, configs, tests and package.json targets are exempt.
export function unreferencedFiles(root, files) {
  const pkgTargets = new Set();
  for (const f of files.filter((x) => posix.basename(x.path) === 'package.json')) {
    try {
      const j = JSON.parse(f.text);
      const dir = posix.dirname(f.path);
      const add = (v) => {
        if (typeof v === 'string') pkgTargets.add(stripExt(posix.normalize(posix.join(dir, v))));
        else if (v && typeof v === 'object') Object.values(v).forEach(add);
      };
      add(j.main); add(j.module); add(j.bin); add(j.exports); add(j.types); add(j.browser);
      for (const s of Object.values(j.scripts || {})) {
        for (const tok of String(s).split(/\s+/)) if (/\.[cm]?[jt]sx?$/.test(tok)) pkgTargets.add(stripExt(posix.normalize(posix.join(dir, tok))));
      }
    } catch { /* ignore */ }
  }

  const refs = new Set(); // normalized, extensionless paths and bare stems
  const stems = new Set();
  for (const f of files) {
    const e = ext(f.path);
    const dir = posix.dirname(f.path);
    if (JS_EXT.has(e) || ['html', 'json', 'yml', 'yaml', 'toml', 'md', 'mdx'].includes(e)) {
      for (const s of jsSpecifiers(f.text)) {
        if (s.startsWith('.')) refs.add(stripExt(posix.normalize(posix.join(dir, s))));
        stems.add(stripExt(s.split('/').pop()));
      }
      // Any relative-path string literal, e.g. loaders like format('./users').
      for (const m of f.text.matchAll(/['"`](\.{1,2}\/[^'"`\s]+)['"`]/g)) {
        refs.add(stripExt(posix.normalize(posix.join(dir, m[1]))));
      }
      // Paths mentioned in config/markup (e.g. vite entry, script src).
      for (const m of f.text.matchAll(/['"(=]\.?\/?([\w@./-]+\.[cm]?[jt]sx?)['")\s]/g)) stems.add(stripExt(m[1].split('/').pop()));
    }
    if (PY_EXT.has(e) || e === 'toml' || e === 'cfg' || e === 'ini') {
      for (const s of pyImports(f.text)) for (const part of s.split('.')) if (part) stems.add(part);
      for (const m of f.text.matchAll(/["'=\s]([A-Za-z_][\w.]*):[A-Za-z_]\w*/g)) for (const part of m[1].split('.')) stems.add(part); // entry points "pkg.mod:func"
    }
  }

  const ENTRY = /^(index|main|cli|app|server|setup|manage|conftest|__init__|__main__|wsgi|asgi|vite\.config|webpack\.config|rollup\.config|next\.config|jest\.config|vitest\.config|eslint\.config|tailwind\.config|postcss\.config|babel\.config|svelte\.config|astro\.config|nuxt\.config|tsup\.config|playwright\.config|global\.d|env\.d|vite-env\.d)$/;
  const out = [];
  for (const f of files) {
    if (f.category !== 'source') continue;
    const e = ext(f.path);
    const isJs = JS_EXT.has(e);
    const isPy = PY_EXT.has(e);
    if (!isJs && !isPy) continue;
    const noExt = stripExt(f.path);
    const base = posix.basename(noExt);
    if (ENTRY.test(base) || /\.d$/.test(base)) continue;
    if (/(^|\/)(bin|scripts|cli|migrations|\.github|examples?|benchmarks?|bench|demos?|tools)\//.test(f.path)) continue; // run directly
    if (/^\./.test(posix.basename(f.path)) || /rc\.[cm]?[jt]s$/.test(f.path)) continue; // .prettierrc.js, .eslintrc.cjs ...
    if (/\.test-d\.ts$/.test(f.path)) continue; // tsd type tests
    if (isJs && /(^|\/)(pages|app|routes|stories|\.storybook)\//.test(f.path)) continue; // filesystem-routed (Next, Remix, SvelteKit...)
    if (/\.(stories|config|setup)\./.test(f.path)) continue;
    if (pkgTargets.has(noExt)) continue;
    if (refs.has(noExt) || refs.has(`${noExt}/index`)) continue;
    if (isJs && base === 'index' && refs.has(posix.dirname(f.path))) continue;
    if (stems.has(base)) continue;
    if (isPy && /^#!/.test(f.text)) continue; // script
    if (isPy && /if __name__ == ['"]__main__['"]/.test(f.text)) continue;
    out.push({ path: f.path, lines: f.lines });
  }
  return out.sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path));
}

// ---------- unused dependencies ----------

const JS_TOOLING = /^(@types\/|eslint|(@[^/]+\/)?(eslint|prettier|stylelint)-(plugin|config)|neostandard$|standard$|tsd$|@eslint\/|prettier|typescript$|ts-node$|tsx$|tslib$|vitest$|jest$|@jest\/|ts-jest$|mocha$|chai$|nyc$|c8$|husky$|lint-staged$|@commitlint\/|commitlint|vite$|@vitejs\/|webpack|rollup|esbuild$|@swc\/|swc$|babel|@babel\/|postcss|autoprefixer$|tailwindcss$|@tailwindcss\/|nodemon$|concurrently$|rimraf$|cross-env$|npm-run-all|turbo$|lerna$|nx$|@nx\/|semantic-release|@changesets\/|playwright$|@playwright\/|cypress$|storybook$|@storybook\/|typedoc$|knip$|depcheck$|ts-prune$|jscpd$|@biomejs\/|biome$|oxlint$|tsup$|unbuild$)/;

const PY_IMPORT_NAMES = {
  beautifulsoup4: ['bs4'], pyyaml: ['yaml'], pillow: ['PIL'], 'scikit-learn': ['sklearn'], 'python-dateutil': ['dateutil'],
  'opencv-python': ['cv2'], 'opencv-python-headless': ['cv2'], protobuf: ['google'], 'python-dotenv': ['dotenv'],
  'pyjwt': ['jwt'], 'pymysql': ['pymysql'], 'psycopg2-binary': ['psycopg2'], 'psycopg-binary': ['psycopg'], 'attrs': ['attr', 'attrs'],
  'google-cloud-storage': ['google'], 'typing-extensions': ['typing_extensions'], 'msgpack-python': ['msgpack'],
};
const PY_TOOLING = /^(pytest|pytest-.*|black|ruff|flake8.*|mypy|pylint|isort|coverage|tox|nox|pre-commit|setuptools|wheel|build|twine|hatchling|hatch|poetry-core|uv|pip|ipython|ipykernel|jupyter.*|sphinx.*|mkdocs.*|vulture|deadcode|types-.*|gunicorn|uvicorn|celery|alembic)$/i;

function pyReqName(line) {
  const m = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(line);
  return m ? m[1] : null;
}

// Is `name` imported anywhere in the checkout, including files codegrowth
// skips (build scripts, generated code)? Used to double-check npm candidates.
function importedAnywhere(root, name) {
  const pats = [`'${name}'`, `"${name}"`, `'${name}/`, `"${name}/`, `\`${name}\``];
  const r = spawnSync('git', ['grep', '-q', '-F', ...pats.flatMap((p) => ['-e', p]), '--', '.', ':!*package.json', ':!*package-lock.json', ':!*npm-shrinkwrap.json', ':!*.lock', ':!*pnpm-lock.yaml'], { cwd: root, stdio: 'ignore' });
  return r.status === 0;
}

export function unusedDependencies(files, root = null) {
  const results = [];
  const specRoots = new Set();
  const configTexts = [];
  const literals = new Set(); // short string literals in JS, e.g. app.set('view engine', 'hbs')
  for (const f of files) {
    if (JS_EXT.has(ext(f.path))) {
      for (const m of f.text.matchAll(/['"`]([@\w./-]{1,80})['"`]/g)) literals.add(m[1]);
      for (const s of jsSpecifiers(f.text)) {
        if (s.startsWith('.') || s.startsWith('/')) continue;
        const parts = s.replace(/^node:/, '').split('/');
        specRoots.add(s.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]);
      }
    }
    // Plugins and presets are often named only in config files (.eslintrc, babel.config.json, ...).
    if (f.category === 'config' && posix.basename(f.path) !== 'package.json') configTexts.push(f.text);
  }
  const configText = configTexts.join('\n');

  for (const f of files.filter((x) => posix.basename(x.path) === 'package.json')) {
    let j;
    try { j = JSON.parse(f.text); } catch { continue; }
    const scripts = Object.values(j.scripts || {}).join('\n');
    for (const [field, deps] of [['dependencies', j.dependencies], ['devDependencies', j.devDependencies]]) {
      for (const name of Object.keys(deps || {})) {
        if (specRoots.has(name) || literals.has(name)) continue;
        if (JS_TOOLING.test(name)) continue;
        if (scripts.includes(name) || scripts.includes(name.split('/').pop())) continue;
        if (configText.includes(name)) continue;
        if (root && importedAnywhere(root, name)) continue;
        results.push({ ecosystem: 'npm', manifest: f.path, name, field });
      }
    }
  }

  // Python: requirements*.txt and pyproject [project] dependencies.
  const pyMods = new Set();
  for (const f of files) {
    if (!PY_EXT.has(ext(f.path))) continue;
    for (const s of pyImports(f.text)) if (!s.startsWith('.')) pyMods.add(s.split('.')[0].toLowerCase());
  }
  if (pyMods.size) {
    for (const f of files) {
      const b = posix.basename(f.path);
      let names = [];
      if (/^requirements[^/]*\.txt$/.test(b)) {
        names = f.text.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter((l) => l && !l.startsWith('-')).map(pyReqName);
      } else if (b === 'pyproject.toml') {
        const m = /^\s*dependencies\s*=\s*\[([\s\S]*?)\]/m.exec(f.text);
        if (m) names = (m[1].match(/["']([^"']+)["']/g) || []).map((s) => pyReqName(s.slice(1)));
      } else continue;
      for (const name of names.filter(Boolean)) {
        const lower = name.toLowerCase();
        if (PY_TOOLING.test(lower)) continue;
        const candidates = PY_IMPORT_NAMES[lower] || [lower.replace(/-/g, '_'), lower.replace(/^python-/, '').replace(/-/g, '_'), lower.replace(/-/g, '')];
        if (candidates.some((c) => pyMods.has(c.toLowerCase()))) continue;
        results.push({ ecosystem: 'python', manifest: f.path, name, field: 'dependencies' });
      }
    }
  }
  return results;
}

// ---------- external tools ----------

function onPath(cmd, root) {
  if (existsSync(join(root, 'node_modules', '.bin', cmd)) || existsSync(join(root, 'node_modules', '.bin', `${cmd}.cmd`))) return 'local';
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { windowsHide: true });
  return r.status === 0 ? 'path' : null;
}

export function suggestTools(root, files) {
  const has = (re) => files.some((f) => re.test(f.path));
  const js = has(/\.[cm]?[jt]sx?$/);
  const ts = has(/\.[cm]?tsx?$/);
  const py = has(/\.py$/);
  const tools = [];
  const add = (name, why, run, install) => {
    const where = onPath(name, root);
    tools.push({ name, why, installed: Boolean(where), command: where === 'local' ? `npx --no-install ${run}` : run, install });
  };
  if (js) {
    add('knip', 'unused files, exports and dependencies (JS/TS)', 'knip --no-progress', 'npx knip');
    if (!files.some((f) => posix.basename(f.path) === 'knip.json')) {
      add('depcheck', 'unused and missing npm dependencies', 'depcheck', 'npx depcheck');
    }
    if (ts) add('ts-prune', 'unused TypeScript exports', 'ts-prune', 'npx ts-prune');
  }
  if (py) {
    add('vulture', 'dead Python code', 'vulture .', 'pip install vulture');
    add('deadcode', 'unused Python code', 'deadcode .', 'pip install deadcode');
  }
  if (js || py || has(/\.(go|rs|java|kt|rb|php|cs|c|cpp|swift)$/)) {
    add('jscpd', 'copy-pasted code across many languages', 'jscpd --silent --reporters console .', 'npx jscpd');
  }
  return tools;
}

// ---------- report ----------

export function pruneReport(root, config, { snapshot: snap, limit = 10 } = {}) {
  const files = readWorkingTree(root, config);
  const dupFiles = duplicateFiles(files);
  const dupPaths = new Set(dupFiles.flatMap((d) => d.paths.slice(1)));
  const blocks = duplicateBlocks(files, { wholeFileDupes: dupPaths });
  const report = {
    duplicateFiles: dupFiles.slice(0, limit),
    duplicateBlocks: blocks.slice(0, limit),
    unreferencedFiles: unreferencedFiles(root, files).slice(0, limit),
    unusedDependencies: unusedDependencies(files, root).slice(0, limit * 2),
    biggestAdditions: [],
    tools: suggestTools(root, files),
    totals: {
      duplicateFileLines: dupFiles.reduce((s, d) => s + d.wasted, 0),
      duplicateBlockLines: blocks.reduce((s, b) => s + b.lines, 0),
    },
  };
  if (snap && snap.points.length > 1) {
    const first = snap.points[0].fileLines;
    const last = snap.points[snap.points.length - 1].fileLines;
    if (first && last) {
      const grown = [];
      for (const [path, { lines, category }] of last) {
        const before = first.get(path)?.lines ?? 0;
        if (lines - before > 0) grown.push({ path, category, delta: lines - before, isNew: !first.has(path) });
      }
      grown.sort((a, b) => b.delta - a.delta || a.path.localeCompare(b.path));
      report.biggestAdditions = grown.slice(0, limit);
      report.since = snap.points[0].label;
    }
  }
  return report;
}
