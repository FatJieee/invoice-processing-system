import path from 'node:path';
import { repoRoot } from '@ips/db';
import { hasPrice } from './llm/pricing.js';

export type LlmConfig = { provider: string; baseUrl: string; model: string; apiKey: string };
export type Config = {
  databaseUrl: string;
  /** Null keeps files in the database. */
  storageDir: string | null;
  port: number;
  host: string;
  /** How many proxies stand in front, so that the visitor's own address is used. */
  trustProxy: number;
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
  // Render tells a service its own public address.
  const publicUrl = env.RENDER_EXTERNAL_URL?.trim().replace(/\/+$/, '') || undefined;
  const origins = env.ALLOWED_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean);
  const trustProxy = Number(env.TRUST_PROXY || 0);
  if (!Number.isInteger(trustProxy) || trustProxy < 0) throw new Error('TRUST_PROXY must be a whole number');
  const storageDir = required('STORAGE_DIR');
  const ingestKey = env.INGEST_API_KEY?.trim() || undefined;
  if (ingestKey && ingestKey.length < 32) throw new Error('INGEST_API_KEY must be at least 32 characters');
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = env.TELEGRAM_CHAT_ID?.trim();
  return {
    databaseUrl: required('DATABASE_URL'),
    storageDir: storageDir === 'db' ? null : path.resolve(repoRoot, storageDir),
    port: Number(env.PORT || 3000),
    host: env.HOST?.trim() || '127.0.0.1',
    trustProxy,
    // An empty setting means "use the default", not "allow nothing".
    allowedOrigins: origins?.length ? origins : publicUrl ? [publicUrl] : undefined,
    secureCookie: env.NODE_ENV === 'production',
    appBaseUrl: env.APP_BASE_URL?.trim().replace(/\/+$/, '') || publicUrl,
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
