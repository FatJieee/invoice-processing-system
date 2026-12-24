import { existsSync } from 'node:fs';
import path from 'node:path';
import { repoRoot } from './client.js';

/** Loads the repository's .env if there is one. Existing variables win. */
export function loadDotEnv(): void {
  const file = path.join(repoRoot, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}

export const databaseUrl = () => process.env.DATABASE_URL || 'pglite:./data/db';
