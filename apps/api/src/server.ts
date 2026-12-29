import path from 'node:path';
import { createDb, loadDotEnv, repoRoot } from '@ips/db';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { listen } from './listen.js';
import { deepseekExtractor } from './llm/deepseek.js';
import { telegramSender } from './notify/telegram.js';
import { startNotifier } from './notify/notifier.js';
import { databaseStorage } from './storage/database.js';
import { localStorage } from './storage/local.js';
import { startWorker } from './worker.js';

loadDotEnv();
const config = loadConfig(process.env);
const connection = await createDb(config.databaseUrl);
const storage = config.storageDir === null ? databaseStorage(connection.db) : localStorage(config.storageDir);

const worker = startWorker({
  db: connection.db,
  storage,
  extractor: deepseekExtractor(config.llm),
  model: config.llm.model,
  appBaseUrl: config.appBaseUrl,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => new Date(),
});

const app = createApp({
  db: connection.db,
  storage,
  onUploaded: worker.kick,
  webDir: path.join(repoRoot, 'apps/web/dist'),
  allowedOrigins: config.allowedOrigins,
  secureCookie: config.secureCookie,
  appBaseUrl: config.appBaseUrl,
  ingestKey: config.ingestKey,
  trustProxy: config.trustProxy,
});

const server = await listen(app, config.port, config.host).catch(async (error: NodeJS.ErrnoException) => {
  console.error(`Cannot listen on port ${config.port}: ${error.code ?? error.name}`);
  await worker.stop();
  await connection.close();
  process.exit(1);
});
console.log(`API on http://${config.host}:${config.port}`);
// Only once the port is ours, so that a second copy of the app never sends the same message.
const notifier = config.telegram ? startNotifier(connection.db, telegramSender(config.telegram)) : null;
if (!notifier) console.log('Telegram is not configured: notifications are kept until it is.');
worker.kick();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    server.close();
    await worker.stop();
    await notifier?.stop();
    await connection.close();
    process.exit(0);
  });
}
