// Minimal gitignore-style glob matching, with no dependencies.
//
//   *      any characters except "/"
//   **     any characters including "/"
//   ?      one character except "/"
//   {a,b}  alternatives
//
// A pattern without "/" (other than a trailing one) matches at any depth,
// like .gitignore. A leading "/" anchors the pattern at the repo root.
// Every pattern also matches everything below a matching directory.

const cache = new Map();

export function globToRegExp(pattern) {
  const hit = cache.get(pattern);
  if (hit) return hit;

  let p = pattern.trim().replace(/\\/g, '/');
  let anchored = false;
  if (p.startsWith('./')) { p = p.slice(2); anchored = true; }
  if (p.startsWith('/')) { p = p.slice(1); anchored = true; }
  if (p.endsWith('/')) p = p.slice(0, -1);
  if (p.includes('/')) anchored = true;

  let re = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '*') {
      if (p[i + 1] === '*') {
        if (p[i + 2] === '/') { re += '(?:.*/)?'; i += 2; }
        else { re += '.*'; i += 1; }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '{') {
      const end = p.indexOf('}', i);
      if (end === -1) { re += '\\{'; continue; }
      const alts = p.slice(i + 1, end).split(',').map(escape);
      re += `(?:${alts.join('|')})`;
      i = end;
    } else {
      re += escape(c);
    }
  }

  const rx = new RegExp(`^${anchored ? '' : '(?:.*/)?'}${re}(?:/.*)?$`);
  cache.set(pattern, rx);
  return rx;
}

function escape(s) {
  return s.replace(/[.+^${}()|[\]\\]/g, '\\$&');
}

export function matchesAny(path, patterns) {
  if (!patterns || patterns.length === 0) return false;
  for (const p of patterns) if (globToRegExp(p).test(path)) return true;
  return false;
}
