import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FixtureRepo, lines, T0, DAY } from './fixture.js';
import { run } from './helpers.js';
import { duplicateBlocks, jsSpecifiers, pyImports } from '../src/prune.js';

function code(n, tag) {
  let s = '';
  for (let i = 0; i < n; i++) s += `  const value_${tag}_${i} = compute(${i}, "${tag}");\n`;
  return s;
}

const SHARED = Array.from({ length: 12 }, (_, i) => `  total = total + weights[${i}] * scores[${i}];`).join('\n') + '\n';

test('finds duplicates, unreferenced files, unused deps and biggest additions in a JS repo', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, {
      'package.json': JSON.stringify({ name: 'x', main: 'src/index.js', dependencies: { lodash: '1', express: '1', 'left-pad': '1' }, devDependencies: { eslint: '9', 'eslint-plugin-foo': '1', hbs: '1' } }),
      '.eslintrc.json': JSON.stringify({ plugins: ['eslint-plugin-foo'] }),
      'src/index.js': "import express from 'express';\nimport { a } from './a.js';\nconst load = (p) => require(p);\nload('./loaded');\napp.set('view engine', 'hbs');\n" + code(5, 'i'),
      'src/a.js': "import get from 'lodash/get';\nexport function a() {\n" + SHARED + '}\n',
      'src/loaded.js': code(10, 'l'),
    });
    r.commit(T0 + 7 * DAY, {
      'src/b.js': "export function b() {\n" + SHARED + '}\n',
      'src/orphan.js': code(30, 'o'),
      'src/copy1.js': code(20, 'c'),
      'src/copy2.js': code(20, 'c'),
    });
    const res = await run(['prune', '--json', '--by', 'week'], r.dir);
    assert.equal(res.code, 0, res.stderr);
    const rep = JSON.parse(res.stdout);

    assert.deepEqual(rep.duplicateFiles.map((d) => d.paths), [['src/copy1.js', 'src/copy2.js']]);
    assert.equal(rep.duplicateFiles[0].wasted, 20);

    const blk = rep.duplicateBlocks.find((b) => b.occurrences.some((o) => o.path === 'src/a.js'));
    assert.ok(blk, JSON.stringify(rep.duplicateBlocks));
    assert.deepEqual(blk.occurrences.map((o) => o.path).sort(), ['src/a.js', 'src/b.js']);
    assert.equal(blk.lines, 12);
    assert.ok(!rep.duplicateBlocks.some((b) => b.occurrences.some((o) => o.path === 'src/copy2.js')), 'whole-file dupes are not repeated as blocks');

    const unref = rep.unreferencedFiles.map((f) => f.path);
    assert.ok(unref.includes('src/orphan.js'));
    assert.ok(unref.includes('src/b.js'));
    assert.ok(!unref.includes('src/a.js') && !unref.includes('src/index.js') && !unref.includes('src/loaded.js'));

    assert.deepEqual(rep.unusedDependencies.map((d) => d.name), ['left-pad']);

    assert.equal(rep.since, '2026-01-11');
    assert.equal(rep.biggestAdditions[0].path, 'src/orphan.js');
    assert.ok(rep.biggestAdditions[0].isNew);
    assert.ok(rep.tools.some((t) => t.name === 'knip'));

    const text = await run(['prune', '--by', 'week'], r.dir);
    assert.match(text.stdout, /nothing was changed/);
    assert.match(text.stdout, /src\/copy1\.js = src\/copy2\.js/);
    assert.equal(r.git('status', '--porcelain'), '', 'prune never touches files');
  } finally { r.cleanup(); }
});

test('Python: unreferenced modules and unused requirements, with import-name aliases', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, {
      'requirements.txt': 'requests==2\nPyYAML>=6\nbeautifulsoup4\nnumpy\npytest\n',
      'app/__init__.py': '',
      'app/main.py': 'import requests\nimport yaml\nfrom bs4 import BeautifulSoup\nfrom app.util import helper\nfrom . import models\n' + lines(5),
      'app/util.py': 'def helper():\n    return 1\n',
      'app/models.py': lines(10),
      'app/legacy.py': lines(40),
      'tools/run.py': '#!/usr/bin/env python\nprint(1)\n',
    });
    const rep = JSON.parse((await run(['prune', '--json'], r.dir)).stdout);
    assert.deepEqual(rep.unusedDependencies.map((d) => d.name), ['numpy']);
    assert.deepEqual(rep.unreferencedFiles.map((f) => f.path), ['app/legacy.py']);
    assert.ok(rep.tools.some((t) => t.name === 'vulture'));
  } finally { r.cleanup(); }
});

test('import parsers', () => {
  assert.deepEqual(jsSpecifiers(`import a from 'x';\nimport {b} from "./y.js";\nconst c = require('z/sub');\nexport * from './w';\nimport('./lazy');\nimport './side.css';`),
    ['x', './y.js', 'z/sub', './w', './lazy', './side.css']);
  assert.deepEqual(pyImports('import os, sys as s\nfrom a.b import c, d as e\nfrom . import f\n'),
    ['os', 'sys', 'a.b', 'a.b.c', 'a.b.d', '.', '.f']);
});

test('duplicate blocks ignore trivial lines and report each run once', () => {
  const body = Array.from({ length: 10 }, (_, i) => `x${i} = call(${i})`).join('\n');
  const files = [
    { path: 'a.py', category: 'source', text: `def f():\n${body}\n` },
    { path: 'b.py', category: 'source', text: `def g():\n${body}\n` },
    { path: 'c.py', category: 'source', text: '}\n'.repeat(30) },
    { path: 'd.py', category: 'source', text: '}\n'.repeat(30) },
  ];
  const blocks = duplicateBlocks(files);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].lines, 10);
});

test('no false alarms seen on real OSS repos: examples, rc files, tsd tests, build scripts, dotfile copies', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, {
      'package.json': JSON.stringify({ name: 'x', main: 'lib/index.js', dependencies: { 'fast-json-stringify': '1' }, devDependencies: { '@stylistic/eslint-plugin': '1', tsd: '1' } }),
      'lib/index.js': "module.exports = require('./error-serializer');\n" + code(5, 'i'),
      // Generated file (skipped by codegrowth) is the only importer of the dependency.
      'lib/error-serializer.js': "// This file is autogenerated by build/build.js, do not edit\nconst S = require('fast-json-stringify/lib/serializer');\n" + code(5, 'g'),
      'build/build.js': "const FJS = require('fast-json-stringify');\n" + code(5, 'b'),
      'examples/hello.js': "const app = require('..');\n" + code(12, 'e'),
      'benchmarks/bench.js': code(12, 'm'),
      '.prettierrc.js': 'module.exports = { semi: false };\n',
      'types/index.test-d.ts': "import { expectType } from 'tsd';\n" + code(12, 't'),
      'a/.gitignore': lines(12, 'ignored'),
      'b/.gitignore': lines(12, 'ignored'),
    });
    const { stdout } = await run(['prune', '--json'], r.dir);
    const rep = JSON.parse(stdout);
    assert.deepEqual(rep.unreferencedFiles, []);
    assert.deepEqual(rep.unusedDependencies, []);
    assert.deepEqual(rep.duplicateFiles, []);
  } finally { r.cleanup(); }
});
