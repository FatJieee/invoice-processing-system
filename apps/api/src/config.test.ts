import path from 'node:path';
import { expect, test } from 'vitest';
import { repoRoot } from '@ips/db';
import { loadConfig } from './config.js';

const env = {
  DATABASE_URL: 'pglite:./data/db', STORAGE_DIR: './data/files', LLM_PROVIDER: 'deepseek',
  LLM_BASE_URL: 'https://api.deepseek.com', LLM_MODEL: 'deepseek-flash', LLM_API_KEY: 'test-key',
};

test('reads the settings, with storage relative to the repository', () => {
  const config = loadConfig(env);
  expect(config.port).toBe(3000);
  expect(config.storageDir).toBe(path.join(repoRoot, 'data', 'files'));
  expect(config.llm.model).toBe('deepseek-flash');
});

test('refuses a model with no price', () => {
  expect(() => loadConfig({ ...env, LLM_MODEL: 'mystery' })).toThrow('mystery');
});

test.each(Object.keys(env))('refuses to start without %s', (key) => {
  expect(() => loadConfig({ ...env, [key]: '' })).toThrow(key);
});

test('an empty origin list means the local development addresses', () => {
  expect(loadConfig({ ...env, ALLOWED_ORIGINS: '' }).allowedOrigins).toBeUndefined();
  expect(loadConfig({ ...env, ALLOWED_ORIGINS: ' , ' }).allowedOrigins).toBeUndefined();
  expect(loadConfig({ ...env, ALLOWED_ORIGINS: 'https://a.example, https://b.example' }).allowedOrigins).toEqual([
    'https://a.example', 'https://b.example',
  ]);
});
