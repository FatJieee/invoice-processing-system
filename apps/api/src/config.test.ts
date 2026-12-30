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

test('an intake key too short to be safe stops the start', () => {
  const env = {
    DATABASE_URL: 'pglite:./x', STORAGE_DIR: './y', LLM_PROVIDER: 'deepseek', LLM_BASE_URL: 'https://example.test',
    LLM_MODEL: 'deepseek-flash', LLM_API_KEY: 'k',
  };
  expect(() => loadConfig({ ...env, INGEST_API_KEY: 'short' })).toThrow(/INGEST_API_KEY/);
  expect(loadConfig({ ...env, INGEST_API_KEY: '' }).ingestKey).toBeUndefined();
});

test('keeps files in the database when told to', () => {
  expect(loadConfig({ ...env, STORAGE_DIR: 'db' }).storageDir).toBeNull();
});

test('listens to the machine alone and trusts no proxy unless told otherwise', () => {
  expect(loadConfig(env)).toMatchObject({ host: '127.0.0.1', trustProxy: 0 });
  expect(loadConfig({ ...env, HOST: '0.0.0.0', TRUST_PROXY: '2' })).toMatchObject({ host: '0.0.0.0', trustProxy: 2 });
});

test.each(['yes', '-1', '1.5'])('refuses TRUST_PROXY %j', (value) => {
  expect(() => loadConfig({ ...env, TRUST_PROXY: value })).toThrow('TRUST_PROXY');
});

test('takes the public address Render gives, unless one is set', () => {
  const hosted = { ...env, RENDER_EXTERNAL_URL: 'https://desk.onrender.com/' };
  expect(loadConfig(hosted)).toMatchObject({
    allowedOrigins: ['https://desk.onrender.com'], appBaseUrl: 'https://desk.onrender.com',
  });
  expect(loadConfig({ ...hosted, ALLOWED_ORIGINS: 'https://a.example', APP_BASE_URL: 'https://a.example' })).toMatchObject({
    allowedOrigins: ['https://a.example'], appBaseUrl: 'https://a.example',
  });
});
