import { main } from '../src/cli.js';

// Runs the CLI in-process and captures its output.
export async function run(args, cwd = process.cwd()) {
  let stdout = '';
  let stderr = '';
  const io = {
    cwd,
    stdout: { write: (s) => { stdout += s; } },
    stderr: { write: (s) => { stderr += s; } },
  };
  const code = await main(args, io);
  return { code, stdout, stderr };
}
