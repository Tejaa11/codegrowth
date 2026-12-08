import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sparkText } from '../src/format.js';

test('sparkText: scales from lowest to highest', () => {
  assert.equal(sparkText([0, 7]), '▁█');
  assert.equal(sparkText([1, 2, 3, 4, 5, 6, 7, 8]), '▁▂▃▄▅▆▇█');
  assert.equal(sparkText([8, 1]), '█▁');
});

test('sparkText: flat, single and empty series', () => {
  assert.equal(sparkText([5, 5, 5]), '▄▄▄');
  assert.equal(sparkText([5]), '▄');
  assert.equal(sparkText([]), '');
});
