import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

const text = readFileSync(path.join(import.meta.dirname, '../render.yaml'), 'utf8').replaceAll('\r', '');
/** Each variable's name and the lines that say where its value comes from. */
const variables = new Map(
  [...text.matchAll(/- key: (\w+)\n\s+(value|sync): (.*)/g)].map(([, name, kind, value]) => [name!, { kind, value: value!.trim() }]),
);

const SECRETS = [
  'DATABASE_URL', 'LLM_API_KEY', 'SEED_PROCESSOR_PASSWORD', 'SEED_MANAGER1_PASSWORD', 'SEED_MANAGER2_PASSWORD',
  'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'INGEST_API_KEY',
  // Not a secret, but found by trying: a value written here would be put back at every sync.
  'TRUST_PROXY',
];

test('every setting the server cannot start without is described', () => {
  const required = ['DATABASE_URL', 'STORAGE_DIR', 'LLM_PROVIDER', 'LLM_BASE_URL', 'LLM_MODEL', 'LLM_API_KEY'];
  for (const name of [...required, 'HOST', 'TRUST_PROXY', 'NODE_ENV']) expect([...variables.keys()], name).toContain(name);
});

test('secrets are asked for, never written down', () => {
  for (const name of SECRETS) expect(variables.get(name), name).toEqual({ kind: 'sync', value: 'false' });
});

test('runs as one free service that keeps files in the database', () => {
  expect(text).toContain('plan: free');
  expect(variables.get('STORAGE_DIR')?.value).toBe('db');
  expect(text).toContain('pnpm db:migrate && pnpm seed && pnpm --filter @ips/api start');
});
