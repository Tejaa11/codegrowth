import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { releaseNotes, checkVersions } from '../scripts/release-notes.js';

const CL = `# Changelog

## [Unreleased]

- next thing

## [0.2.0] - 2027-01-02

### Added

- feature

## [0.1.0] - 2026-12-08

First release.

[Unreleased]: https://example.com
`;

test('release notes are the CHANGELOG section for the version', () => {
  assert.equal(releaseNotes(CL, '0.2.0'), '### Added\n\n- feature');
  assert.equal(releaseNotes(CL, '0.1.0'), 'First release.');
  assert.equal(releaseNotes(CL, '9.9.9'), null);
});

test('the current version has a CHANGELOG section and matching manifests', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(checkVersions(version), []);
  assert.ok(releaseNotes(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'), version));
  assert.deepEqual(checkVersions('0.0.0-not-this').length, 2);
});
