#!/usr/bin/env node
import { main } from '../src/cli.js';

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code ?? 0; },
  (err) => {
    process.stderr.write(`codegrowth: ${err && err.message ? err.message : err}\n`);
    if (process.env.CODEGROWTH_DEBUG && err && err.stack) process.stderr.write(err.stack + '\n');
    process.exitCode = 2;
  },
);
