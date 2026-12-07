// End-to-end runs over scripted fixture repos in different ecosystems.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FixtureRepo, lines, T0, DAY } from './fixture.js';
import { run } from './helpers.js';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'cli', 'codegrowth.js');
const WEEK = 7 * DAY;

function pkg(deps, dev = {}) {
  return JSON.stringify({ name: 'app', dependencies: deps, devDependencies: dev }, null, 2) + '\n';
}

function depsOf(n, prefix = 'dep') {
  return Object.fromEntries(Array.from({ length: n }, (_, i) => [`${prefix}-${i}`, '^1.0.0']));
}

async function snap(dir, args = []) {
  const r = await run(['snapshot', '--json', ...args], dir);
  assert.equal(r.code, 0, r.stderr);
  return JSON.parse(r.stdout);
}

async function alertIds(dir, args = []) {
  const r = await run(['check', '--json', ...args], dir);
  return JSON.parse(r.stdout).alerts.map((a) => a.id);
}

test('JS/TS app: steady weeks, then an AI burst of duplicated helpers and new deps', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, {
      'README.md': '# app\n\nA small web app.\n',
      'package.json': pkg(depsOf(8), depsOf(4, 'dev')),
      'package-lock.json': lines(3000),
      'tsconfig.json': '{ "compilerOptions": {} }\n',
      'src/index.ts': lines(300),
      'src/routes/users.ts': lines(250),
      'src/__tests__/users.test.ts': lines(150),
    });
    for (let w = 1; w <= 6; w++) {
      r.commit(T0 + w * WEEK, {
        'src/index.ts': lines(300 + w * 20),
        'src/__tests__/users.test.ts': lines(150 + w * 10),
        'dist/bundle.js': lines(5000 + w * 100),
        'node_modules/left-pad/index.js': lines(40),
      });
    }
    r.commit(T0 + 7 * WEEK, {
      'package.json': pkg(depsOf(16), depsOf(5, 'dev')),
      'src/utils/format.ts': lines(400, 'helper'),
      'src/utils/formatting.ts': lines(400, 'helper'),
      'src/utils/format-helpers.ts': lines(380, 'helper'),
      'src/routes/users.ts': lines(260),
    });

    const s = await snap(r.dir, ['--by', 'week']);
    assert.equal(s.points.length, 8);
    const last = s.points.at(-1);
    assert.equal(last.totals.source, 1860);
    assert.equal(last.totals.tests, 210);
    assert.equal(last.deps, 21);
    assert.equal(s.points[0].deps, 12);
    assert.ok(!('dist' in last.dirs) && !('node_modules' in last.dirs), 'build output and deps are skipped');

    const ids = await alertIds(r.dir, ['--by', 'week']);
    for (const id of ['growth-spike', 'above-baseline', 'concentrated-growth', 'deps-jump']) assert.ok(ids.includes(id), `${id} in ${ids}`);
    const c = JSON.parse((await run(['check', '--json', '--by', 'week'], r.dir)).stdout).alerts.find((a) => a.id === 'concentrated-growth');
    assert.equal(c.data.dir, 'src/utils');
  } finally { r.cleanup(); }
});

test('Python service: tests balloon while source stays flat', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, {
      'pyproject.toml': '[project]\nname = "svc"\ndependencies = [\n  "fastapi",\n  "pydantic",\n]\n',
      'svc/__init__.py': '',
      'svc/api.py': lines(800),
      'svc/models.py': lines(400),
      'svc/proto/events_pb2.py': lines(2000),
      'tests/test_api.py': lines(300),
      '.venv/lib/site.py': lines(999),
      'docs/index.md': lines(50),
    });
    for (let m = 1; m <= 5; m++) {
      r.commit(T0 + m * 30 * DAY, {
        'svc/api.py': lines(800 + m * 10),
        [`tests/test_case_${m}.py`]: lines(350),
        [`tests/conftest_${m}.py`]: lines(20),
      });
    }
    const s = await snap(r.dir, ['--by', 'month', '--points', '6']);
    assert.equal(s.by, 'month');
    const first = s.points[0];
    const last = s.points.at(-1);
    assert.equal(first.totals.source, 1200, 'generated protobuf and .venv are skipped');
    assert.equal(last.deps, 2);
    assert.ok(last.totals.tests > first.totals.tests * 3);
    const ids = await alertIds(r.dir, ['--by', 'month', '--points', '6']);
    assert.ok(ids.includes('tests-outpace-source'), ids.join());
  } finally { r.cleanup(); }
});

test('Mixed Go + TypeScript monorepo with releases, config overrides and a docs file target', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, {
      '.codegrowth.json': JSON.stringify({ ignore: ['testdata/fixtures/'], categories: { tests: ['qa/'] }, readme: { file: 'docs/SIZE.md' } }),
      'go.mod': 'module example.com/x\n\nrequire (\n\tgithub.com/a/b v1.0.0\n)\n',
      'go.sum': lines(400),
      'cmd/server/main.go': lines(200),
      'internal/store/store.go': lines(300),
      'internal/store/store_test.go': lines(150),
      'packages/web/package.json': pkg({ react: '^19' }),
      'packages/web/src/App.tsx': lines(250),
      'docs/SIZE.md': '# Size\n',
    }).tag('v0.1.0');
    r.commit(T0 + 20 * DAY, { 'internal/store/cache.go': lines(120), 'qa/smoke.sh': lines(60) }).tag('v0.2.0');
    r.commit(T0 + 40 * DAY, { 'packages/web/src/Page.tsx': lines(180), 'testdata/fixtures/big.json': lines(9000) }).tag('v0.3.0');
    r.commit(T0 + 60 * DAY, { 'internal/store/cache.go': lines(140) }).tag('v0.3.1');
    r.commit(T0 + 70 * DAY, { 'cmd/server/main.go': lines(230) });

    const s = await snap(r.dir);
    assert.equal(s.by, 'tag');
    assert.deepEqual(s.points.map((p) => p.label), ['v0.1.0', 'v0.2.0', 'v0.3.0', 'v0.3.1', 'HEAD']);
    const last = s.points.at(-1);
    assert.equal(last.totals.tests, 150 + 60, 'qa/ counted as tests via config');
    assert.equal(last.deps, 2, 'go.mod + nested package.json');
    assert.ok(last.dirs['packages/web'] > 0 && last.dirs['cmd/server'] > 0);
    assert.ok(!Object.keys(last.dirs).includes('testdata'), 'ignored path');

    const res = await run(['readme'], r.dir);
    assert.equal(res.code, 0, res.stderr);
    const md = readFileSync(join(r.dir, 'docs', 'SIZE.md'), 'utf8');
    assert.match(md, /\| Release \| Source \| Tests \| Docs \| Total \|/);
    assert.match(md, /\| HEAD \|/);
  } finally { r.cleanup(); }
});

test('the installed bin runs as a real process', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'main.rs': lines(42) });
    const out = execFileSync(process.execPath, [BIN, 'snapshot', '--json'], { cwd: r.dir, encoding: 'utf8' });
    assert.equal(JSON.parse(out).points[0].totals.source, 42);
    let failed;
    try {
      execFileSync(process.execPath, [BIN, 'snapshot', '--by', 'year'], { cwd: r.dir, stdio: 'pipe' });
    } catch (err) { failed = err; }
    assert.equal(failed?.status, 2);
    assert.match(String(failed.stderr), /--by must be/);
  } finally { r.cleanup(); }
});
