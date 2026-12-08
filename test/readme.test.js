import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FixtureRepo, lines, T0, DAY } from './fixture.js';
import { renderBlock, upsertBlock, START, END } from '../src/readme.js';
import { sparklineSvg, growthChartSvg } from '../src/sparkline.js';
import { countLines } from '../src/classify.js';
import { run } from './helpers.js';

function fakeSnap(n, by = 'week') {
  return {
    by,
    points: Array.from({ length: n }, (_, i) => ({
      label: `2026-01-${String(i + 1).padStart(2, '0')}`,
      totals: { source: 1000 + i * 100, tests: 200 + i * 50, docs: 50, config: 10, total: 1260 + i * 150 },
      deps: 12,
    })),
  };
}

test('block stays compact: at most 15 lines and 5 columns', () => {
  const block = renderBlock(fakeSnap(8), { rows: 5, sparkline: { light: 'a.svg', dark: 'b.svg' } });
  const ls = block.split('\n');
  assert.ok(ls.length <= 15, `${ls.length} lines`);
  assert.equal(ls[0], START);
  assert.equal(ls[ls.length - 1], END);
  for (const l of ls.filter((x) => x.startsWith('|'))) assert.equal(l.split('|').length - 2, 5);
  assert.match(ls[1], /^\*\*Code size:\*\* 2\.3k lines \(\+83%? since 2026-01-01\) · source 1\.7k · tests 550 · 12 deps$/);
  assert.match(block, /prefers-color-scheme: dark/);
});

test('upsert appends, then replaces in place, preserving surrounding text and CRLF', () => {
  const a = upsertBlock('# Title\n\nIntro.\n', `${START}\nv1\n${END}`);
  assert.equal(a, `# Title\n\nIntro.\n\n${START}\nv1\n${END}\n`);
  const withTail = a + '\n## More\n';
  const b = upsertBlock(withTail, `${START}\nv2\n${END}`);
  assert.equal(b, `# Title\n\nIntro.\n\n${START}\nv2\n${END}\n\n## More\n`);
  const crlf = upsertBlock('# T\r\n', `${START}\nx\n${END}`);
  assert.equal(crlf, `# T\r\n\r\n${START}\r\nx\r\n${END}\r\n`);
  assert.equal(upsertBlock('', 'B'), 'B\n');
  assert.throws(() => upsertBlock(`${START}\n`, 'B'), /only one of/);
  // Markers quoted in prose are not treated as the block.
  const prose = `Writes between \`${START}\` and \`${END}\`.\n\n## Stats\n\n${START}\nold\n${END}\n`;
  assert.equal(upsertBlock(prose, `${START}\nnew\n${END}`), prose.replace('old', 'new'));
  assert.equal(countLines(Buffer.from(prose)), 3, 'only the real block (and its separator line) is excluded');
});

test('the block itself is not counted as docs', () => {
  const text = `# T\n${START}\n1\n2\n3\n${END}\nend\n`;
  assert.equal(countLines(Buffer.from(text)), 2);
  assert.equal(countLines(Buffer.from(`# T\n\n${START}\n1\n${END}\n`)), 1, 'separator line too');
  assert.equal(countLines(Buffer.from(`# T\r\n\r\n${START}\r\n1\r\n${END}\r\n`)), 1, 'CRLF');
});

test('growth chart svg is deterministic, themed and labelled', () => {
  const pts = [
    { label: '1 month ago', totals: { source: 100, tests: 50, docs: 10, config: 5, total: 165 } },
    { label: '1 week ago 1234567', totals: { source: 200, tests: 60, docs: 10, config: 5, total: 275 } },
    { label: 'now', totals: { source: 400, tests: 300, docs: 12, config: 6, total: 718 } },
  ];
  const light = growthChartSvg(pts, 'light');
  assert.equal(light, growthChartSvg(pts, 'light'));
  assert.match(light, /#257de0/);
  assert.match(growthChartSvg(pts, 'dark'), /#338ced/);
  for (const s of ['Source', 'Tests', 'Docs + config', '718 lines', '+335% since 1 month ago', '1 week ago<']) assert.ok(light.includes(s), s);
  assert.doesNotMatch(light, /1234567/, 'commit suffix is dropped from axis labels');
  assert.doesNotMatch(light, /NaN|undefined/);
  assert.doesNotMatch(sparklineSvg([5], 'light'), /NaN/);
  assert.match(light, /^<svg[^>]+width="720" height="220"/);
});

test('readme command writes the block and svgs, and is idempotent', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'Readme.md': '# Demo\n', 'src/a.ts': lines(100) });
    r.commit(T0 + 7 * DAY, { 'src/b.ts': lines(80), 'src/b.test.ts': lines(40) });
    r.commit(T0 + 14 * DAY, { 'src/c.ts': lines(60) });
    const first = await run(['readme', '--by', 'week'], r.dir);
    assert.equal(first.code, 0, first.stderr);
    assert.match(first.stdout, /updated Readme\.md/);
    const md = readFileSync(join(r.dir, 'Readme.md'), 'utf8');
    assert.ok(md.startsWith('# Demo\n\n' + START));
    assert.ok(existsSync(join(r.dir, '.codegrowth', 'growth-light.svg')));
    assert.ok(existsSync(join(r.dir, '.codegrowth', 'growth-dark.svg')));
    assert.equal((await run(['readme', '--check', '--by', 'week'], r.dir)).code, 0);

    // Committing the block must not change the numbers it reports.
    r.commit(T0 + 14 * DAY + 60, {}, 'add block');
    const again = await run(['readme', '--by', 'week'], r.dir);
    assert.match(again.stdout, /already up to date/, again.stdout);

    writeFileSync(join(r.dir, 'Readme.md'), md.replace(/source \S+/, 'source 0'));
    assert.equal((await run(['readme', '--check', '--by', 'week'], r.dir)).code, 1);
  } finally { r.cleanup(); }
});

test('readme --file targets another markdown file and --no-svg skips images', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'docs/STATS.md': '# Stats\n', 'a.py': lines(10) });
    r.commit(T0 + 7 * DAY, { 'b.py': lines(10) });
    const res = await run(['readme', '--file', 'docs/STATS.md', '--no-svg'], r.dir);
    assert.equal(res.code, 0, res.stderr);
    const md = readFileSync(join(r.dir, 'docs', 'STATS.md'), 'utf8');
    assert.match(md, /codegrowth:start/);
    assert.doesNotMatch(md, /<picture>/);
    assert.ok(!existsSync(join(r.dir, '.codegrowth')));
  } finally { r.cleanup(); }
});

test('svg paths are relative to the markdown file', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'docs/STATS.md': '# Stats\n', 'a.py': lines(10) });
    r.commit(T0 + 7 * DAY, { 'b.py': lines(10) });
    await run(['readme', '--file', 'docs/STATS.md'], r.dir);
    assert.match(readFileSync(join(r.dir, 'docs', 'STATS.md'), 'utf8'), /src="\.\.\/\.codegrowth\/growth-light\.svg"/);
  } finally { r.cleanup(); }
});
