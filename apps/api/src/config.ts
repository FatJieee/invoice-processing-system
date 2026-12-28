import path from 'node:path';
import { repoRoot } from '@ips/db';
import { hasPrice } from './llm/pricing.js';

export type LlmConfig = { provider: string; baseUrl: string; model: string; apiKey: string };
export type Config = {
  databaseUrl: string;
  storageDir: string;
  port: number;
  /** Pages that may send writes; the default covers local development. */
  allowedOrigins: string[] | undefined;
  secureCookie: boolean;
  /** Where review links in notifications point; undefined means the local default. */
  appBaseUrl: string | undefined;
  /** Null until both settings are given; messages wait until then. */
  telegram: { token: string; chatId: string } | null;
  /** The key n8n delivers with; undefined closes the email intake. */
  ingestKey: string | undefined;
  llm: LlmConfig;
};

export function loadConfig(env: NodeJS.ProcessEnv | Record<string, string | undefined>): Config {
  const required = (key: string) => {
    const value = env[key];
    if (!value) throw new Error(`Missing environment variable ${key}`);
    return value;
  };
  const model = required('LLM_MODEL');
  // Cost is recorded per call, so a model without a price must not run.
  if (!hasPrice(model)) throw new Error(`No price configured for LLM_MODEL ${model}`);
  const origins = env.ALLOWED_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean);
  const ingestKey = env.INGEST_API_KEY?.trim() || undefined;
  if (ingestKey && ingestKey.length < 32) throw new Error('INGEST_API_KEY must be at least 32 characters');
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = env.TELEGRAM_CHAT_ID?.trim();
  return {
    databaseUrl: required('DATABASE_URL'),
    storageDir: path.resolve(repoRoot, required('STORAGE_DIR')),
    port: Number(env.PORT || 3000),
    // An empty setting means "use the default", not "allow nothing".
    allowedOrigins: origins?.length ? origins : undefined,
    secureCookie: env.NODE_ENV === 'production',
    appBaseUrl: env.APP_BASE_URL?.trim().replace(/\/+$/, '') || undefined,
    telegram: token && chatId ? { token, chatId } : null,
    ingestKey,
    llm: {
      provider: required('LLM_PROVIDER'),
      baseUrl: required('LLM_BASE_URL'),
      model,
      apiKey: required('LLM_API_KEY'),
    },
  };
}
