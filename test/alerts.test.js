import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { computeAlerts, fileGrowth } from '../src/alerts.js';
import { DEFAULT_CONFIG } from '../src/config.js';
import { FixtureRepo, lines, T0, DAY } from './fixture.js';
import { run } from './helpers.js';

const T = DEFAULT_CONFIG.alerts;

function pt(label, { source = 0, tests = 0, docs = 0, config = 0, deps = 0, dirs } = {}) {
  const total = source + tests + docs + config;
  return { label, totals: { source, tests, docs, config, total }, deps, dirs: dirs || { src: source, test: tests } };
}

const ids = (alerts) => alerts.map((a) => a.id).sort();

test('steady growth raises nothing', () => {
  const snap = { points: [0, 1, 2, 3, 4].map((i) => pt(`w${i}`, { source: 10000 + i * 300, tests: 3000 + i * 90 })) };
  assert.deepEqual(computeAlerts(snap, T), []);
});

test('a spike above the limit and above the baseline', () => {
  const points = [0, 1, 2, 3].map((i) => pt(`w${i}`, { source: 10000 + i * 200, tests: 3000 + i * 60 }));
  points.push(pt('w4', { source: 14000, tests: 3300 }));
  const a = computeAlerts({ points }, T);
  assert.deepEqual(ids(a), ['above-baseline', 'growth-spike', 'concentrated-growth'].sort());
  assert.match(a.find((x) => x.id === 'growth-spike').message, /Code grew \+26% \(\+3\.5k lines\) since w3, above the 25% limit/);
  assert.match(a.find((x) => x.id === 'concentrated-growth').message, /^src\/ accounts for 97% of new lines since w3/);
});

test('alerts.disable turns off alerts by id', () => {
  const points = [0, 1, 2, 3].map((i) => pt(`w${i}`, { source: 10000 + i * 200, tests: 3000 + i * 60 }));
  points.push(pt('w4', { source: 14000, tests: 3300 }));
  const a = computeAlerts({ points }, { ...T, disable: ['growth-spike', 'concentrated-growth'] });
  assert.deepEqual(ids(a), ['above-baseline']);
});

test('tests outpacing source', () => {
  const points = [pt('a', { source: 5000, tests: 2000 }), pt('b', { source: 5100, tests: 2600 }), pt('c', { source: 5200, tests: 3200 })];
  const a = computeAlerts({ points }, { ...T, maxGrowthPct: 100 });
  assert.ok(ids(a).includes('tests-outpace-source'));
  assert.match(a.find((x) => x.id === 'tests-outpace-source').message, /Tests grew \+60% since a while source grew \+4%/);
});

test('small changes in a big codebase are not material', () => {
  const points = [pt('a', { source: 100000, tests: 50000 }), pt('b', { source: 100000, tests: 51000 })];
  assert.deepEqual(computeAlerts({ points }, T), []);
});

test('dependency bursts', () => {
  const points = [pt('a', { source: 1000, deps: 10 }), pt('b', { source: 1000, deps: 17 })];
  const a = computeAlerts({ points }, T);
  assert.deepEqual(ids(a), ['deps-jump']);
  assert.match(a[0].message, /^7 dependencies added since a \(now 17\)/);
});

test('fixture repo: one directory and file dominate growth; check and readme surface it', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'README.md': '# X\n', 'src/core/a.ts': lines(400), 'src/ui/b.ts': lines(400), 'test/a.test.ts': lines(200) });
    r.commit(T0 + 7 * DAY, { 'src/core/a.ts': lines(420) });
    r.commit(T0 + 14 * DAY, { 'src/ui/b.ts': lines(430) });
    r.commit(T0 + 21 * DAY, { 'src/core/a.ts': lines(450) });
    r.commit(T0 + 28 * DAY, { 'src/gen/huge.ts': lines(900), 'src/ui/b.ts': lines(450) });

    const res = await run(['check', '--by', 'week', '--json'], r.dir);
    const alerts = JSON.parse(res.stdout).alerts;
    const conc = alerts.find((a) => a.id === 'concentrated-growth');
    assert.ok(conc, res.stdout);
    assert.equal(conc.data.dir, 'src/gen');
    assert.match(conc.message, /Biggest: src\/gen\/huge\.ts \(\+900\)/);
    assert.ok(alerts.some((a) => a.id === 'growth-spike'));

    assert.equal((await run(['check', '--by', 'week'], r.dir)).code, 0);
    assert.equal((await run(['check', '--by', 'week', '--fail'], r.dir)).code, 1);

    await run(['readme', '--by', 'week', '--no-svg'], r.dir);
    const md = readFileSync(join(r.dir, 'README.md'), 'utf8');
    assert.match(md, /\n> ⚠️ Code grew/);
    assert.ok(md.split('\n').length <= 18);
  } finally { r.cleanup(); }
});

test('fileGrowth lists added, grown and removed files', () => {
  const fl = (o) => new Map(Object.entries(o).map(([p, n]) => [p, { lines: n, category: 'source' }]));
  const a = { label: 'a' }; Object.defineProperty(a, 'fileLines', { value: fl({ 'x.js': 10, 'y.js': 5 }) });
  const b = { label: 'b' }; Object.defineProperty(b, 'fileLines', { value: fl({ 'x.js': 30, 'z.js': 7 }) });
  assert.deepEqual(fileGrowth({ points: [a, b] }).map((f) => [f.path, f.delta]), [['x.js', 20], ['z.js', 7], ['y.js', -5]]);
});
