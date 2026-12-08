import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collectDemoData, renderPage, demoFiles } from '../scripts/build-demo.js';

test('demo page is built from real output and tells the intended story', () => {
  const data = collectDemoData();
  const ids = data.alerts.map((a) => a.id);
  assert.ok(ids.includes('growth-spike'), `alerts: ${ids}`);
  for (const k of ['duplicateFiles', 'duplicateBlocks', 'unreferencedFiles', 'unusedDependencies']) {
    assert.ok(data.prune[k].length > 0, `peak should have ${k}`);
    assert.equal(data.pruneAfter[k].length, 0, `after pruning ${k} should be empty`);
  }
  assert.ok(data.prune.unusedDependencies.join(' ').includes('left-pad') || JSON.stringify(data.prune.unusedDependencies).includes('left-pad'));
  assert.ok(data.cleanup.after.total < data.cleanup.before.total, 'pruning shrinks the code');
  assert.match(data.session, /over the 500-line limit/);

  const html = renderPage(data);
  for (const s of ['<svg', 'What it flagged', 'What it suggested cutting', 'After pruning', 'Try it', 'Show the numbers']) {
    assert.ok(html.includes(s), `missing ${s}`);
  }
  assert.ok(!/NaN|undefined|\[object Object\]/.test(html), 'no broken values on the page');
  assert.match(html, /Running prune again finds nothing left to flag/);

  for (const [name, content] of Object.entries(demoFiles(data))) {
    const committed = readFileSync(new URL(`../docs/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(committed, content, `docs/${name} is stale: run \`node scripts/build-demo.js\``);
  }
  assert.match(demoFiles(data)['hero-light.svg'], /agent-heavy weeks/);
});
