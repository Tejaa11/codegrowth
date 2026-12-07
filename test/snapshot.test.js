import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FixtureRepo, lines, T0, DAY } from './fixture.js';
import { snapshot, selectPoints, dirKey } from '../src/snapshot.js';
import { DEFAULT_CONFIG, merge } from '../src/config.js';
import { run } from './helpers.js';

const cfg = merge(DEFAULT_CONFIG, {});

test('weekly snapshot counts lines per category at each point', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'src/a.js': lines(100), 'README.md': lines(10) });
    r.commit(T0 + 7 * DAY, { 'src/b.js': lines(50), 'test/a.test.js': lines(30) });
    r.commit(T0 + 14 * DAY, { 'package-lock.json': lines(5000), 'node_modules/x/i.js': lines(999), 'package.json': '{"dependencies":{"a":"1","b":"1"}}\n' });
    r.commit(T0 + 21 * DAY, { 'src/a.js': null });
    const snap = snapshot(r.dir, cfg, { by: 'week', points: 4 });
    assert.equal(snap.by, 'week');
    assert.equal(snap.points.length, 4);
    const totals = snap.points.map((p) => p.totals.total);
    assert.deepEqual(totals, [110, 190, 191, 91]);
    const p2 = snap.points[2];
    assert.deepEqual(p2.totals, { source: 150, tests: 30, docs: 10, config: 1, total: 191 });
    assert.equal(p2.deps, 2);
    assert.equal(p2.skipped, 2, 'lock file and node_modules');
    assert.deepEqual(snap.points[3].dirs, { src: 50, test: 30, '(root)': 11 });
    assert.ok(snap.points[3].fileLines instanceof Map);
    assert.equal(JSON.parse(JSON.stringify(snap)).points[3].fileLines, undefined);
  } finally { r.cleanup(); }
});

test('auto picks tags when there are enough, then appends HEAD', () => {
  const r = new FixtureRepo();
  try {
    for (let i = 0; i < 6; i++) r.commit(T0 + i * 30 * DAY, { [`src/f${i}.py`]: lines(10) }).tag(`v0.${i}.0`);
    r.commit(T0 + 200 * DAY, { 'src/late.py': lines(5) });
    const { by, points } = selectPoints(r.dir, { by: 'auto', points: 4 });
    assert.equal(by, 'tag');
    assert.deepEqual(points.map((p) => p.label), ['v0.3.0', 'v0.4.0', 'v0.5.0', 'HEAD']);
  } finally { r.cleanup(); }
});

test('auto uses evenly spaced commits for young repos and months for old ones', () => {
  const young = new FixtureRepo();
  const old = new FixtureRepo();
  try {
    for (let i = 0; i < 10; i++) young.commit(T0 + i * 3600, { 'a.js': lines(i + 1) });
    const y = selectPoints(young.dir, { by: 'auto', points: 4 });
    assert.equal(y.by, 'commit');
    assert.equal(y.points.length, 4);
    assert.equal(new Set(y.points.map((p) => p.label)).size, 4, 'labels are unique');

    for (let i = 0; i < 12; i++) old.commit(T0 + i * 30 * DAY, { 'a.js': lines(i + 1) });
    const o = selectPoints(old.dir, { by: 'auto', points: 8 });
    assert.equal(o.by, 'month');
    assert.equal(o.points.length, 8);
  } finally { young.cleanup(); old.cleanup(); }
});

test('history shorter than the window yields fewer points', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'a.js': lines(1) });
    r.commit(T0 + 8 * DAY, { 'a.js': lines(2) });
    const { points } = selectPoints(r.dir, { by: 'week', points: 8 });
    assert.equal(points.length, 2);
  } finally { r.cleanup(); }
});

test('dirKey groups monorepo packages', () => {
  assert.equal(dirKey('README.md'), '(root)');
  assert.equal(dirKey('server/api.go'), 'server');
  assert.equal(dirKey('packages/ui/src/button.tsx'), 'packages/ui');
  assert.equal(dirKey('src/main.rs'), 'src');
});

test('snapshot command prints a table or JSON, and fails clearly outside git', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'main.go': lines(20) });
    const t = await run(['snapshot'], r.dir);
    assert.equal(t.code, 0);
    assert.match(t.stdout, /point\s+source\s+tests/);
    const j = await run(['snapshot', '--json'], r.dir);
    assert.equal(JSON.parse(j.stdout).points[0].totals.source, 20);
  } finally { r.cleanup(); }
  const os = await import('node:os');
  await assert.rejects(run(['snapshot'], os.tmpdir()), /not a git repository/);
});

test('semver tags sort by version, not by date', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'a.js': lines(1) }).tag('v1.0.0');
    r.commit(T0 + DAY, { 'a.js': lines(2) }).tag('v1.1.0');
    r.commit(T0 + 2 * DAY, { 'a.js': lines(3) }).tag('v1.0.1');
    r.commit(T0 + 3 * DAY, { 'a.js': lines(4) }).tag('v2.0.0-rc.1');
    r.commit(T0 + 4 * DAY, { 'a.js': lines(5) }).tag('v2.0.0');
    const { points } = selectPoints(r.dir, { by: 'tag', points: 8 });
    assert.deepEqual(points.map((p) => p.label), ['v1.0.0', 'v1.0.1', 'v1.1.0', 'v2.0.0-rc.1', 'v2.0.0']);
  } finally { r.cleanup(); }
});
