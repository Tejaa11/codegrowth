// Builds throwaway git repos with scripted, dated commit histories.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

export const DAY = 86400;
export const T0 = Date.UTC(2026, 0, 5, 12) / 1000; // a Monday

export function lines(n, prefix = 'line') {
  let s = '';
  for (let i = 0; i < n; i++) s += `${prefix} ${i}\n`;
  return s;
}

export class FixtureRepo {
  constructor() {
    this.dir = mkdtempSync(join(tmpdir(), 'codegrowth-fx-'));
    this.git('init', '-q', '-b', 'main');
  }

  git(...args) {
    return execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], {
      cwd: this.dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...this.env },
    });
  }

  write(files) {
    for (const [path, content] of Object.entries(files)) {
      const full = join(this.dir, path);
      if (content === null) { rmSync(full, { force: true }); continue; }
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
    return this;
  }

  // Writes files and commits them at `time` (seconds since epoch).
  commit(time, files, message = 'change') {
    this.write(files);
    const date = `@${time} +0000`;
    this.env = {
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.com',
      GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.com',
      GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date,
    };
    this.git('add', '-A');
    this.git('commit', '-q', '--allow-empty', '-m', message);
    return this;
  }

  tag(name) {
    this.git('tag', name);
    return this;
  }

  cleanup() {
    rmSync(this.dir, { recursive: true, force: true });
  }
}
