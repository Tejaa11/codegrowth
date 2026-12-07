import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, starterConfig, CONFIG_FILE } from './config.js';

const HELP = `codegrowth - notice when your codebase grows too fast, and prune it

Usage: codegrowth <command> [options]

Commands:
  init                 Write a starter ${CONFIG_FILE}
  config               Print the resolved configuration
  help                 Show this help
  version              Print the version

Common options:
  -C, --cwd <dir>      Run in <dir> instead of the current directory
  -c, --config <file>  Use this config file instead of ${CONFIG_FILE}
`;

// Parses "--flag value", "--flag=value", "-f value" and boolean "--flag".
// `spec` maps option names (and short aliases) to "string" | "boolean" | "number".
export function parseArgs(argv, spec) {
  const opts = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') { positional.push(...argv.slice(i + 1)); break; }
    if (!arg.startsWith('-') || arg === '-') { positional.push(arg); continue; }
    let name = arg.replace(/^--?/, '');
    let value;
    const eq = name.indexOf('=');
    if (eq !== -1) { value = name.slice(eq + 1); name = name.slice(0, eq); }
    let negate = false;
    if (!(name in spec) && name.startsWith('no-') && spec[name.slice(3)] === 'boolean') {
      name = name.slice(3); negate = true;
    }
    const type = spec[name];
    if (!type) throw new Error(`unknown option ${arg}`);
    const key = spec.alias?.[name] ?? name;
    if (type === 'boolean') {
      opts[key] = negate ? false : value === undefined ? true : value !== 'false';
    } else {
      if (value === undefined) {
        value = argv[++i];
        if (value === undefined) throw new Error(`option ${arg} needs a value`);
      }
      if (type === 'number') {
        const n = Number(value);
        if (!Number.isFinite(n)) throw new Error(`option ${arg} needs a number`);
        value = n;
      }
      opts[key] = value;
    }
  }
  return { opts, positional };
}

export const COMMON = {
  cwd: 'string', C: 'string',
  config: 'string', c: 'string',
  help: 'boolean', h: 'boolean',
  alias: { C: 'cwd', c: 'config', h: 'help' },
};

export function version() {
  const pkg = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'));
  return pkg.version;
}

function out(io, text) {
  io.stdout.write(text.endsWith('\n') ? text : text + '\n');
}

const commands = {
  async init(argv, io) {
    const { opts } = parseArgs(argv, { ...COMMON, force: 'boolean' });
    const cwd = opts.cwd || io.cwd;
    const path = join(cwd, CONFIG_FILE);
    if (existsSync(path) && !opts.force) {
      out(io, `${CONFIG_FILE} already exists (use --force to overwrite)`);
      return 1;
    }
    writeFileSync(path, JSON.stringify(starterConfig(), null, 2) + '\n');
    out(io, `wrote ${CONFIG_FILE}`);
    return 0;
  },

  async config(argv, io) {
    const { opts } = parseArgs(argv, COMMON);
    const cwd = opts.cwd || io.cwd;
    out(io, JSON.stringify(loadConfig(cwd, opts.config), null, 2));
    return 0;
  },

  async help(_argv, io) {
    out(io, HELP);
    return 0;
  },

  async version(_argv, io) {
    out(io, version());
    return 0;
  },
};

export function registerCommand(name, fn) {
  commands[name] = fn;
}

export async function main(argv, io = { stdout: process.stdout, stderr: process.stderr, cwd: process.cwd() }) {
  const [cmd = 'help', ...rest] = argv;
  if (cmd === '--help' || cmd === '-h') return commands.help(rest, io);
  if (cmd === '--version' || cmd === '-v') return commands.version(rest, io);
  const fn = commands[cmd];
  if (!fn) {
    io.stderr.write(`codegrowth: unknown command "${cmd}"\n\n${HELP}`);
    return 2;
  }
  if (rest.includes('--help') || rest.includes('-h')) return commands.help(rest, io);
  return fn(rest, io);
}
