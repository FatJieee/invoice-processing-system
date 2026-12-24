import path from 'node:path';
import { createDb, loadDotEnv, repoRoot } from '@ips/db';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { deepseekExtractor } from './llm/deepseek.js';
import { localStorage } from './storage/local.js';
import { startWorker } from './worker.js';

loadDotEnv();
const config = loadConfig(process.env);
const connection = await createDb(config.databaseUrl);
const storage = localStorage(config.storageDir);

const worker = startWorker({
  db: connection.db,
  storage,
  extractor: deepseekExtractor(config.llm),
  model: config.llm.model,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => new Date(),
});

// There is no login yet, so the server must not be reachable from other machines.
const server = createApp({
  db: connection.db,
  storage,
  onUploaded: worker.kick,
  webDir: path.join(repoRoot, 'apps/web/dist'),
}).listen(config.port, '127.0.0.1', () => {
  console.log(`API on http://127.0.0.1:${config.port}`);
  worker.kick();
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    server.close();
    await worker.stop();
    await connection.close();
    process.exit(0);
  });
}
