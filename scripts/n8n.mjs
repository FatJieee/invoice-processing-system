// Starts n8n for the email intake, reachable from this computer only.
import { spawn } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';
import { launch } from './n8n-launch.mjs';

const options = launch(process.versions.node, process.env);
if (options.error) {
  console.error(options.error);
  process.exit(1);
}
// A shell is needed to find npx on Windows. The command is a fixed string.
const { command, cwd, env } = options;
spawn(command, { shell: true, stdio: 'inherit', cwd, env }).on('exit', (code) => process.exit(code ?? 1));
