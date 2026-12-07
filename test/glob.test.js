import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globToRegExp, matchesAny } from '../src/glob.js';

const m = (glob, path) => globToRegExp(glob).test(path);

test('patterns without a slash match at any depth', () => {
  assert.ok(m('*.min.js', 'a/b/c.min.js'));
  assert.ok(m('node_modules', 'pkg/node_modules/x/index.js'));
  assert.ok(!m('*.js', 'a/b.ts'));
});

test('patterns with a slash are anchored at the root', () => {
  assert.ok(m('src/gen/', 'src/gen/a.ts'));
  assert.ok(!m('src/gen/', 'lib/src/gen/a.ts'));
  assert.ok(m('/build', 'build/out.js'));
  assert.ok(!m('/build', 'x/build/out.js'));
});

test('** crosses directories, * does not', () => {
  assert.ok(m('src/**/*.snap', 'src/a/b/c.snap'));
  assert.ok(m('src/**/*.snap', 'src/c.snap'));
  assert.ok(!m('src/*.snap', 'src/a/c.snap'));
});

test('braces and question marks', () => {
  assert.ok(m('*.{yml,yaml}', 'ci/x.yaml'));
  assert.ok(m('file?.txt', 'file1.txt'));
  assert.ok(!m('file?.txt', 'file12.txt'));
});

test('matchesAny', () => {
  assert.ok(matchesAny('a/b.py', ['*.js', '*.py']));
  assert.ok(!matchesAny('a/b.py', []));
});
