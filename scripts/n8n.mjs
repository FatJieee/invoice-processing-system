// Starts n8n for the email intake, reachable from this computer only.
import { spawn } from 'node:child_process';
import process from 'node:process';

const env = {
  ...process.env,
  // Its default is every network interface, which would offer the editor to the local network.
  N8N_LISTEN_ADDRESS: '127.0.0.1',
  N8N_PORT: '5678',
  N8N_DIAGNOSTICS_ENABLED: 'false',
};
// npm 12 runs no install scripts unless named. n8n needs these two native modules (its
// database and its expression sandbox); the other packages that ask are left blocked.
// A shell is needed to find npx on Windows. The command is a fixed string.
spawn('npx --yes --allow-scripts=sqlite3,isolated-vm n8n@2.50.20 start', { shell: true, stdio: 'inherit', env }).on('exit', (code) => process.exit(code ?? 1));
