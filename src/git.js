import { execFileSync, spawnSync } from 'node:child_process';

const MAX_BUFFER = 1024 * 1024 * 1024;

export function git(args, cwd) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: MAX_BUFFER,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
  } catch (err) {
    const msg = (err.stderr ? String(err.stderr) : err.message).trim();
    throw new Error(`git ${args[0]} failed: ${msg}`);
  }
}

export function isGitRepo(cwd) {
  const r = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd, encoding: 'utf8', windowsHide: true });
  return r.status === 0 && r.stdout.trim() === 'true';
}

export function repoRoot(cwd) {
  return git(['rev-parse', '--show-toplevel'], cwd).trim();
}

export function hasCommits(cwd) {
  const r = spawnSync('git', ['rev-parse', '--verify', '-q', 'HEAD'], { cwd, windowsHide: true });
  return r.status === 0;
}

// First-parent history of HEAD, newest first: [{ commit, time }] with time in seconds.
export function firstParentLog(cwd, rev = 'HEAD') {
  const text = git(['log', '--first-parent', '--format=%H %ct', rev], cwd);
  return text.split('\n').filter(Boolean).map((line) => {
    const [commit, t] = line.split(' ');
    return { commit, time: Number(t) };
  });
}

// Tags reachable from HEAD, in release order: [{ name, commit, time }].
// Semver-looking tags are ordered by version (so a v5.0.1 backport released
// after v5.1.0 still sorts before it); other tags by commit time.
export function tagsOnHead(cwd) {
  const text = git([
    'for-each-ref', '--merged', 'HEAD',
    '--format=%(refname:short)%09%(objectname)%09%(*objectname)',
    'refs/tags',
  ], cwd);
  const tags = text.split('\n').filter(Boolean).map((line) => {
    const [name, obj, peeled] = line.split('\t');
    return { name, commit: peeled || obj, time: 0 };
  });
  if (tags.length === 0) return tags;
  const commits = [...new Set(tags.map((t) => t.commit))];
  const times = new Map();
  for (let i = 0; i < commits.length; i += 500) {
    const out = git(['show', '-s', '--no-walk', '--format=%H %ct', ...commits.slice(i, i + 500)], cwd);
    for (const l of out.split('\n').filter(Boolean)) {
      const [c, t] = l.split(' ');
      times.set(c, Number(t));
    }
  }
  for (const t of tags) t.time = times.get(t.commit) ?? 0;
  const semver = tags.filter((t) => parseSemver(t.name));
  if (semver.length >= tags.length * 0.8) {
    // Prereleases (v6.0.0-alpha.3) crowd out real releases; drop them when
    // there are enough stable ones. HEAD still shows the newest code.
    const stable = semver.filter((t) => parseSemver(t.name)[3] === null);
    if (stable.length >= 4) return stable.sort((a, b) => compareSemver(parseSemver(a.name), parseSemver(b.name)) || a.time - b.time);
    return semver.sort((a, b) => compareSemver(parseSemver(a.name), parseSemver(b.name)) || a.time - b.time);
  }
  return tags.sort((a, b) => a.time - b.time || a.name.localeCompare(b.name));
}

export function parseSemver(name) {
  const m = /^(?:.*[^0-9.])?v?(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/.exec(name);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3] || 0), m[4] || null];
}

function compareSemver(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  if (a[3] === b[3]) return 0;
  if (a[3] === null) return 1; // release sorts after its prereleases
  if (b[3] === null) return -1;
  return a[3].localeCompare(b[3], undefined, { numeric: true });
}

// All blobs in a commit's tree: [{ path, sha, size }]. Submodules and symlinks are skipped.
export function lsTree(cwd, commit) {
  const out = execFileSync('git', ['ls-tree', '-r', '-l', '-z', '--full-tree', commit], {
    cwd, maxBuffer: MAX_BUFFER, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  }).toString('utf8');
  const entries = [];
  for (const rec of out.split('\0')) {
    if (!rec) continue;
    const tab = rec.indexOf('\t');
    const [mode, type, sha, size] = rec.slice(0, tab).trim().split(/\s+/);
    if (type !== 'blob' || mode === '120000') continue;
    entries.push({ path: rec.slice(tab + 1), sha, size: Number(size) });
  }
  return entries;
}

// Reads many blobs in one `git cat-file --batch` call per chunk.
// Calls onBlob(sha, buffer) for each.
export function readBlobs(cwd, shas, onBlob, chunkSize = 2000) {
  for (let i = 0; i < shas.length; i += chunkSize) {
    const chunk = shas.slice(i, i + chunkSize);
    const r = spawnSync('git', ['cat-file', '--batch'], {
      cwd, input: chunk.join('\n') + '\n', maxBuffer: MAX_BUFFER, windowsHide: true,
    });
    if (r.status !== 0) throw new Error(`git cat-file failed: ${String(r.stderr).trim()}`);
    const buf = r.stdout;
    let pos = 0;
    while (pos < buf.length) {
      const nl = buf.indexOf(10, pos);
      if (nl === -1) break;
      const header = buf.toString('utf8', pos, nl).split(' ');
      pos = nl + 1;
      if (header[1] === 'missing') continue;
      const size = Number(header[2]);
      onBlob(header[0], buf.subarray(pos, pos + size));
      pos += size + 1; // content is followed by a newline
    }
  }
}
