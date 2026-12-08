import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const CONFIG_FILE = '.codegrowth.json';

export const ALERT_IDS = ['growth-spike', 'above-baseline', 'tests-outpace-source', 'concentrated-growth', 'deps-jump'];

export const DEFAULT_CONFIG = Object.freeze({
  // How many points to sample from history, and how to space them:
  // "auto" (tags if there are enough, else weeks, months, or evenly spaced commits
  // for young repos), "tag", "week", "month", "commit".
  points: 8,
  by: 'auto',
  // Extra paths to skip, gitignore-style globs. Vendored, generated and lock
  // files are already skipped by default.
  ignore: [],
  // Extra globs that force a file into a category. Checked before the built-in rules.
  categories: { source: [], tests: [], docs: [], config: [] },
  // Files bigger than this are treated as data dumps and skipped.
  maxFileBytes: 1_000_000,
  readme: {
    file: 'README.md',
    sparkline: true,
    svgDir: '.codegrowth',
    rows: 5,
    // Show the most important growth alert as a note under the summary.
    alerts: true,
  },
  alerts: {
    // Lines grew more than this % in the latest interval.
    maxGrowthPct: 25,
    // Latest interval grew more than this many times the typical interval.
    baselineFactor: 2,
    // Tests grew this many times faster than source over the window.
    testsVsSourceFactor: 1.5,
    // One directory accounts for at least this % of the latest growth.
    concentrationPct: 60,
    // Ignore changes smaller than this many lines...
    minLines: 200,
    // ...or smaller than this % of the codebase.
    minPct: 5,
    // More than this many new dependencies in the latest interval.
    maxNewDeps: 5,
    // Alert ids to turn off, e.g. ["tests-outpace-source"].
    disable: [],
  },
  session: {
    // Set to false to turn the Claude Code session hook off for this repo.
    enabled: true,
    // Warn at the end of a Claude Code session that added more than this many lines.
    maxLines: 500,
    // Also warn past this % of the codebase, when that is lower (0 = off).
    maxPct: 0,
  },
});

export function loadConfig(cwd, explicitPath) {
  const path = explicitPath || join(cwd, CONFIG_FILE);
  let user = {};
  if (existsSync(path)) {
    let text;
    try {
      text = readFileSync(path, 'utf8');
      user = JSON.parse(text);
    } catch (err) {
      throw new Error(`could not read ${path}: ${err.message}`);
    }
  } else if (explicitPath) {
    throw new Error(`config file not found: ${explicitPath}`);
  }
  const config = merge(DEFAULT_CONFIG, user);
  validate(config);
  return config;
}

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function merge(base, over) {
  if (!isObject(over)) return structuredClone(base);
  const out = structuredClone(base);
  for (const [k, v] of Object.entries(over)) {
    if (k.startsWith('$')) continue; // allow "$schema" and comments like "$comment"
    if (isObject(v) && isObject(out[k])) out[k] = merge(out[k], v);
    else out[k] = v;
  }
  return out;
}

function validate(c) {
  const problems = [];
  if (!Number.isInteger(c.points) || c.points < 2 || c.points > 52) problems.push('"points" must be an integer from 2 to 52');
  if (!['auto', 'ago', 'day', 'tag', 'week', 'month', 'commit'].includes(c.by)) problems.push('"by" must be one of auto, ago, day, tag, week, month, commit');
  if (!Array.isArray(c.ignore)) problems.push('"ignore" must be an array of globs');
  for (const [k, v] of Object.entries(c.categories || {})) {
    if (!['source', 'tests', 'docs', 'config'].includes(k)) problems.push(`unknown category "${k}" (use source, tests, docs, config)`);
    else if (!Array.isArray(v)) problems.push(`"categories.${k}" must be an array of globs`);
  }
  for (const [k, v] of Object.entries(c.alerts || {})) {
    if (k === 'disable') {
      if (!Array.isArray(v)) problems.push('"alerts.disable" must be an array of alert ids');
      else for (const id of v) if (!ALERT_IDS.includes(id)) problems.push(`unknown alert "${id}" in "alerts.disable" (use ${ALERT_IDS.join(', ')})`);
    } else if (typeof v !== 'number' || v < 0) problems.push(`"alerts.${k}" must be a non-negative number`);
  }
  if (c.session && (typeof c.session.maxPct !== 'number' || c.session.maxPct < 0 || c.session.maxPct > 100)) problems.push('"session.maxPct" must be a number from 0 to 100');
  if (problems.length) throw new Error(`invalid ${CONFIG_FILE}:\n  - ${problems.join('\n  - ')}`);
}

export function starterConfig() {
  const { points, by, ignore, categories, readme, alerts, session } = DEFAULT_CONFIG;
  return { points, by, ignore, categories, readme, alerts, session };
}
