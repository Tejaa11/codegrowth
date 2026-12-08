// Builds a throwaway git repo that tells a typical story: a small TypeScript
// API grows steadily for six weeks, two agent-heavy weeks pile on duplicated
// helpers, copy-pasted validation, unused dependencies and orphan files, and
// a final week prunes it back. Used by scripts/build-demo.js and its tests.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

const DAY = 86400;
export const START = Date.UTC(2026, 8, 11, 15) / 1000; // Friday 2026-09-11

function fn(name, body) {
  return `export function ${name}(input: Input): Output {\n${body.map((l) => `  ${l}`).join('\n')}\n}\n`;
}

function handler(entity, n) {
  const out = [`import { Router } from 'express';`, `import { db } from '../db';`, `import { log } from '../log';`, '', `export const ${entity}Router = Router();`, ''];
  for (let i = 0; i < n; i++) {
    out.push(`${entity}Router.get('/${entity}/${i}', async (req, res) => {`);
    out.push(`  const rows = await db.query('select * from ${entity} where kind = $1', [${i}]);`);
    out.push(`  log.info('${entity} list ${i}', { count: rows.length });`);
    out.push(`  res.json(rows.map((r) => ({ id: r.id, name: r.name, kind: ${i} })));`);
    out.push('});', '');
  }
  return out.join('\n');
}

function tests(entity, n) {
  const out = [`import { describe, it, expect } from 'vitest';`, `import { app } from '../src/app';`, '', `describe('${entity}', () => {`];
  for (let i = 0; i < n; i++) {
    out.push(`  it('lists ${entity} of kind ${i}', async () => {`);
    out.push(`    const res = await app.inject({ method: 'GET', url: '/${entity}/${i}' });`);
    out.push(`    expect(res.statusCode).toBe(200);`);
    out.push(`    expect(res.json().every((r) => r.kind === ${i})).toBe(true);`);
    out.push('  });');
  }
  out.push('});', '');
  return out.join('\n');
}

const DATE_HELPER = [
  'const d = new Date(input.value);',
  'const year = d.getUTCFullYear();',
  "const month = String(d.getUTCMonth() + 1).padStart(2, '0');",
  "const day = String(d.getUTCDate()).padStart(2, '0');",
  "const hours = String(d.getUTCHours()).padStart(2, '0');",
  "const minutes = String(d.getUTCMinutes()).padStart(2, '0');",
  'const iso = `${year}-${month}-${day}T${hours}:${minutes}Z`;',
  "const label = input.short ? `${month}/${day}` : `${year}-${month}-${day}`;",
  'const relative = Math.round((Date.now() - d.getTime()) / 86400000);',
  "const ago = relative === 0 ? 'today' : `${relative} days ago`;",
  'return { iso, label, ago, timestamp: d.getTime() };',
];

const VALIDATE = [
  "if (typeof input.email !== 'string' || !input.email.includes('@')) {",
  "  throw new ValidationError('email', 'must be an email address');",
  '}',
  "if (typeof input.name !== 'string' || input.name.trim().length < 2) {",
  "  throw new ValidationError('name', 'must be at least 2 characters');",
  '}',
  'if (input.age !== undefined && (!Number.isInteger(input.age) || input.age < 0)) {',
  "  throw new ValidationError('age', 'must be a positive integer');",
  '}',
  'if (input.tags && !Array.isArray(input.tags)) {',
  "  throw new ValidationError('tags', 'must be a list');",
  '}',
  'return { ...input, name: input.name.trim(), email: input.email.toLowerCase() };',
];

function pkg(deps, dev) {
  return JSON.stringify({ name: 'todo-api', version: '1.0.0', main: 'src/index.ts', scripts: { test: 'vitest run', dev: 'tsx src/index.ts' }, dependencies: deps, devDependencies: dev }, null, 2) + '\n';
}

function app(routers, extra = []) {
  const lines = ["import express from 'express';", "import { z } from 'zod';"];
  for (const r of routers) lines.push(`import { ${r}Router } from './routes/${r}';`);
  for (const [name, from] of extra) lines.push(`import { ${name} } from '${from}';`);
  lines.push('export const app = express();', 'export const Id = z.string().uuid();');
  for (const r of routers) lines.push(`app.use(${r}Router);`);
  for (const [name] of extra) lines.push(`app.use(${name});`);
  return lines.join('\n') + '\n';
}

const BASE_DEPS = { express: '^5.1.0', pg: '^8.13.0', zod: '^3.24.0' };
const DEV = { typescript: '^5.7.0', vitest: '^3.0.0', tsx: '^4.19.0' };

export function buildDemoRepo(dir = mkdtempSync(join(tmpdir(), 'codegrowth-demo-'))) {
  const env = (t) => ({
    ...process.env,
    GIT_AUTHOR_NAME: 'Demo', GIT_AUTHOR_EMAIL: 'demo@example.com', GIT_COMMITTER_NAME: 'Demo', GIT_COMMITTER_EMAIL: 'demo@example.com',
    GIT_AUTHOR_DATE: `@${t} +0000`, GIT_COMMITTER_DATE: `@${t} +0000`,
  });
  const git = (args, t) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, env: env(t), stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  const write = (files) => {
    for (const [p, c] of Object.entries(files)) {
      const full = join(dir, p);
      if (c === null) { rmSync(full, { force: true }); continue; }
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, c);
    }
  };
  const commit = (t, files, msg) => { write(files); git(['add', '-A'], t); git(['commit', '-q', '--allow-empty', '-m', msg], t); return git(['rev-parse', 'HEAD'], t).trim(); };

  git(['init', '-q', '-b', 'main'], START);
  const commits = {};
  commit(START, {
    'README.md': '# todo-api\n\nA small TypeScript API for todo lists.\n',
    'package.json': pkg(BASE_DEPS, DEV),
    'package-lock.json': 'x\n'.repeat(4000),
    'tsconfig.json': '{\n  "compilerOptions": { "strict": true, "target": "es2022" }\n}\n',
    'src/index.ts': "import { app } from './app';\napp.listen(3000);\n",
    'src/app.ts': app(['todo']),
    'src/db.ts': "import pg from 'pg';\nexport const db = new pg.Pool();\n",
    'src/log.ts': 'export const log = { info: (...a: unknown[]) => console.log(...a) };\n',
    'src/routes/todo.ts': handler('todo', 8),
    'test/todo.test.ts': tests('todo', 8),
  }, 'Initial API');

  // Six steady weeks.
  const entities = ['list', 'user', 'tag', 'share', 'comment', 'reminder'];
  entities.forEach((e, w) => {
    const t = START + (w + 1) * 7 * DAY;
    commit(t, {
      [`src/routes/${e}.ts`]: handler(e, 6 + w),
      [`test/${e}.test.ts`]: tests(e, 5 + w),
      'src/routes/todo.ts': handler('todo', 8 + w),
      'src/app.ts': app(['todo', ...entities.slice(0, w + 1)]),
    }, `Add ${e} endpoints`);
  });
  commits.beforeBurst = git(['rev-parse', 'HEAD'], 0).trim();

  // Two agent-heavy weeks.
  const burst1 = START + 7 * 7 * DAY;
  commit(burst1, {
    'package.json': pkg({ ...BASE_DEPS, moment: '^2.30.0', lodash: '^4.17.21', 'date-fns': '^4.1.0', axios: '^1.7.0', uuid: '^11.0.0', 'left-pad': '^1.3.0', chalk: '^5.4.0' }, DEV),
    'src/utils/date.ts': "import { format } from 'date-fns';\n" + fn('formatDate', DATE_HELPER),
    'src/routes/todo.ts': "import { formatDate } from '../utils/date';\n" + handler('todo', 13),
    'src/app.ts': app(['todo', ...entities], [['notifications', './services/notifications']]),
    'src/utils/formatDate.ts': fn('formatDate', DATE_HELPER),
    'src/lib/dates.ts': fn('formatTimestamp', DATE_HELPER),
    'src/routes/user.ts': handler('user', 18) + fn('validateUser', VALIDATE),
    'src/routes/share.ts': handler('share', 16) + fn('validateShare', VALIDATE),
    'src/routes/comment.ts': handler('comment', 18) + fn('validateComment', VALIDATE),
    'src/services/notifications.ts': handler('notification', 20),
    'src/services/notifications.v2.ts': handler('notification', 20),
  }, 'Add notifications, validation and date formatting');
  commit(burst1 + 7 * DAY, {
    'src/routes/reminder.ts': handler('reminder', 26) + fn('validateReminder', VALIDATE),
    'src/helpers/legacyExport.ts': handler('export', 24),
    'test/user.test.ts': tests('user', 30),
    'test/user.more.test.ts': tests('user', 30),
    'test/share.test.ts': tests('share', 24),
    'test/notifications.test.ts': tests('notification', 30),
  }, 'Add reminders and more tests');
  commits.beforePrune = git(['rev-parse', 'HEAD'], 0).trim();

  // One pruning week.
  const prune = START + 9 * 7 * DAY;
  commit(prune, {
    'package.json': pkg({ ...BASE_DEPS, 'date-fns': '^4.1.0' }, DEV),
    'src/utils/formatDate.ts': null,
    'src/lib/dates.ts': null,
    'src/services/notifications.v2.ts': null,
    'src/helpers/legacyExport.ts': null,
    'test/user.more.test.ts': null,
    'src/routes/user.ts': "import { validateContact } from '../validate';\n" + handler('user', 18),
    'src/validate.ts': "export class ValidationError extends Error { constructor(public field: string, msg: string) { super(msg); } }\n" + fn('validateContact', VALIDATE),
    'src/routes/share.ts': handler('share', 16),
    'src/routes/comment.ts': handler('comment', 18),
    'src/routes/reminder.ts': handler('reminder', 26),
  }, 'Prune duplicate helpers, dead files and unused dependencies');
  commits.afterPrune = git(['rev-parse', 'HEAD'], 0).trim();

  return { dir, commits, checkout: (rev) => git(['checkout', '-q', rev], 0), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
