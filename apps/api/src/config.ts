import path from 'node:path';
import { repoRoot } from '@ips/db';
import { hasPrice } from './llm/pricing.js';

export type LlmConfig = { provider: string; baseUrl: string; model: string; apiKey: string };
export type Config = { databaseUrl: string; storageDir: string; port: number; llm: LlmConfig };

export function loadConfig(env: NodeJS.ProcessEnv | Record<string, string | undefined>): Config {
  const required = (key: string) => {
    const value = env[key];
    if (!value) throw new Error(`Missing environment variable ${key}`);
    return value;
  };
  const model = required('LLM_MODEL');
  // Cost is recorded per call, so a model without a price must not run.
  if (!hasPrice(model)) throw new Error(`No price configured for LLM_MODEL ${model}`);
  return {
    databaseUrl: required('DATABASE_URL'),
    storageDir: path.resolve(repoRoot, required('STORAGE_DIR')),
    port: Number(env.PORT || 3000),
    llm: {
      provider: required('LLM_PROVIDER'),
      baseUrl: required('LLM_BASE_URL'),
      model,
      apiKey: required('LLM_API_KEY'),
    },
  };
}
