#!/usr/bin/env node
// Prints the CHANGELOG.md section for a version, for the release workflow.
// Fails if the version is missing from CHANGELOG.md, package.json or plugin.json.
//
//   node scripts/release-notes.js v0.1.0

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function releaseNotes(changelog, version) {
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
  if (start === -1) return null;
  let end = lines.findIndex((l, i) => i > start && (l.startsWith('## [') || /^\[[^\]]+\]: /.test(l)));
  if (end === -1) end = lines.length;
  return lines.slice(start + 1, end).join('\n').trim();
}

export function checkVersions(version, root = ROOT) {
  const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8')).version;
  const problems = [];
  for (const p of ['package.json', '.claude-plugin/plugin.json']) {
    const v = read(p);
    if (v !== version) problems.push(`${p} has version ${v}, tag is ${version}`);
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const tag = process.argv[2] || '';
  const version = tag.replace(/^v/, '');
  const problems = checkVersions(version);
  const notes = releaseNotes(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'), version);
  if (!notes) problems.push(`CHANGELOG.md has no "## [${version}]" section`);
  if (problems.length) {
    for (const p of problems) process.stderr.write(`release: ${p}\n`);
    process.exit(1);
  }
  process.stdout.write(`${notes}\n`);
}
