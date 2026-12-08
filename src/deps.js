// Counts declared dependencies in common manifest files. Rough on purpose:
// the aim is to show the trend, not to resolve the dependency graph.

const MANIFESTS = [
  [/(^|\/)package\.json$/, countPackageJson],
  [/(^|\/)requirements[^/]*\.txt$/, countRequirements],
  [/(^|\/)pyproject\.toml$/, countPyproject],
  [/(^|\/)Pipfile$/, (t) => countTomlSections(t, /^\[(dev-)?packages\]$/)],
  [/(^|\/)go\.mod$/, countGoMod],
  [/(^|\/)Cargo\.toml$/, (t) => countTomlSections(t, /^\[(dev-|build-)?dependencies\]$|^\[target\..*dependencies\]$/)],
  [/(^|\/)Gemfile$/, (t) => (t.match(/^\s*gem\s+['"]/gm) || []).length],
  [/(^|\/)composer\.json$/, (t) => countJsonKeys(t, ['require', 'require-dev'], (k) => k !== 'php' && !k.startsWith('ext-'))],
  [/(^|\/)pubspec\.yaml$/, countPubspec],
];

export function isManifest(path) {
  return MANIFESTS.some(([rx]) => rx.test(path));
}

export function countDeps(path, text) {
  for (const [rx, fn] of MANIFESTS) {
    if (rx.test(path)) {
      try { return fn(text); } catch { return 0; }
    }
  }
  return 0;
}

function countJsonKeys(text, fields, keep = () => true) {
  const json = JSON.parse(text);
  let n = 0;
  for (const f of fields) {
    if (json[f] && typeof json[f] === 'object') n += Object.keys(json[f]).filter(keep).length;
  }
  return n;
}

function countPackageJson(text) {
  return countJsonKeys(text, ['dependencies', 'devDependencies', 'optionalDependencies']);
}

function countRequirements(text) {
  return text.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim())
    .filter((l) => l && !l.startsWith('-')).length;
}

function countGoMod(text) {
  let n = 0;
  let inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
    if (/\/\/\s*indirect\b/.test(raw)) continue; // transitive, not chosen by the project
    const l = raw.replace(/\/\/.*/, '').trim();
    if (inBlock) {
      if (l === ')') inBlock = false;
      else if (l) n++;
    } else if (/^require\s*\($/.test(l)) inBlock = true;
    else if (/^require\s+\S/.test(l)) n++;
  }
  return n;
}

function countTomlSections(text, header) {
  let n = 0;
  let inSection = false;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.replace(/#.*/, '').trim();
    if (l.startsWith('[')) inSection = header.test(l);
    else if (inSection && /^[A-Za-z0-9_.-]+\s*=/.test(l)) n++;
  }
  return n;
}

function countPyproject(text) {
  // PEP 621 arrays: dependencies = [...] and optional-dependencies groups.
  let n = 0;
  const arrays = text.matchAll(/^\s*(?:dependencies|[A-Za-z0-9_-]+)\s*=\s*\[([\s\S]*?)\]/gm);
  let section = '';
  const sectionAt = (idx) => {
    const before = text.slice(0, idx);
    const m = [...before.matchAll(/^\[([^\]]+)\]\s*$/gm)].pop();
    return m ? m[1] : '';
  };
  for (const m of arrays) {
    section = sectionAt(m.index);
    const isDeps = (section === 'project' && /^\s*dependencies\s*=/.test(m[0]))
      || section === 'project.optional-dependencies'
      || section === 'dependency-groups';
    if (isDeps) n += (m[1].match(/["'][^"']+["']/g) || []).length;
  }
  n += countTomlSections(text, /^\[tool\.poetry\.(dev-)?dependencies\]$|^\[tool\.poetry\.group\..*\.dependencies\]$/);
  return n - (/^\[tool\.poetry\.dependencies\][\s\S]*?^python\s*=/m.test(text) ? 1 : 0);
}

function countPubspec(text) {
  let n = 0;
  let inSection = false;
  for (const raw of text.split(/\r?\n/)) {
    if (/^\S/.test(raw)) inSection = /^(dev_)?dependencies:/.test(raw);
    else if (inSection && /^ {2}[A-Za-z0-9_]+:/.test(raw)) n++;
  }
  return n;
}
