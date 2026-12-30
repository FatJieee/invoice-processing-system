import { existsSync } from 'node:fs';
import path from 'node:path';
import { repoRoot } from './client.js';

/** Loads the repository's .env if there is one. Existing variables win. */
export function loadDotEnv(): void {
  const file = path.join(repoRoot, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}

type Env = Record<string, string | undefined>;

/** A hosted server must not quietly fall back to a local stand-in. */
function setting(env: Env, name: string): string | undefined {
  if (!env[name] && env.NODE_ENV === 'production') throw new Error(`Missing environment variable ${name}`);
  return env[name] || undefined;
}

export const databaseUrl = (env: Env = process.env) => setting(env, 'DATABASE_URL') ?? 'pglite:./data/db';

export const seedPasswords = (env: Env = process.env) => ({
  processor: setting(env, 'SEED_PROCESSOR_PASSWORD'),
  manager1: setting(env, 'SEED_MANAGER1_PASSWORD'),
  manager2: setting(env, 'SEED_MANAGER2_PASSWORD'),
});
