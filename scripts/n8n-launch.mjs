// How n8n is started for the email intake.
import { homedir } from 'node:os';

/** The options to start n8n with, or why it cannot start. */
export function launch(nodeVersion, env) {
  if (Number(nodeVersion.split('.')[0]) < 24) return { error: `n8n needs Node 24 or later; this is ${nodeVersion}.` };
  return {
    // npm 12 runs no install scripts unless named. n8n needs these two native modules (its
    // database and its expression sandbox); the other packages that ask are left blocked.
    command: 'npx --yes --allow-scripts=sqlite3,isolated-vm n8n@2.50.20 start',
    // Not the project folder: n8n loads a .env file from where it starts, and ours holds the app's keys.
    cwd: homedir(),
    env: {
      ...env,
      // Its default is every network interface, which would offer the editor to the local network.
      N8N_LISTEN_ADDRESS: '127.0.0.1',
      N8N_PORT: '5678',
      N8N_DIAGNOSTICS_ENABLED: 'false',
    },
  };
}
