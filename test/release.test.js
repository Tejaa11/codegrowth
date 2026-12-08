import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

for (const [name, pkg, plugin, changelog, error] of [
  ['package version mismatch', '0.1.0', '0.2.0', CL, 'package.json has version 0.1.0, tag is 0.2.0'],
  ['plugin version mismatch', '0.2.0', '0.1.0', CL, '.claude-plugin/plugin.json has version 0.1.0, tag is 0.2.0'],
  ['missing changelog section', '0.2.0', '0.2.0', '# Changelog\n', 'CHANGELOG.md has no "## [0.2.0]" section'],
]) {
  test(`release command rejects ${name}`, (t) => {
    const root = mkdtempSync(join(tmpdir(), 'codegrowth-release-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, 'scripts'));
    mkdirSync(join(root, '.claude-plugin'));
    const script = join(root, 'scripts/release-notes.js');
    copyFileSync(new URL('../scripts/release-notes.js', import.meta.url), script);
    writeFileSync(join(root, 'package.json'), JSON.stringify({ type: 'module', version: pkg }));
    writeFileSync(join(root, '.claude-plugin/plugin.json'), JSON.stringify({ version: plugin }));
    writeFileSync(join(root, 'CHANGELOG.md'), changelog);

    const result = spawnSync(process.execPath, ['scripts/release-notes.js', 'v0.2.0'], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.trim(), `release: ${error}`);
  });
}
