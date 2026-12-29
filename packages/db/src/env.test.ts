import { expect, test } from 'vitest';
import { databaseUrl, seedPasswords } from './env.js';

const all = { SEED_PROCESSOR_PASSWORD: 'a', SEED_MANAGER1_PASSWORD: 'b', SEED_MANAGER2_PASSWORD: 'c' };

test('locally, a missing database or password is allowed', () => {
  expect(databaseUrl({})).toBe('pglite:./data/db');
  expect(seedPasswords({})).toEqual({ processor: undefined, manager1: undefined, manager2: undefined });
});

test('hosted, a missing database stops the start by name', () => {
  expect(() => databaseUrl({ NODE_ENV: 'production' })).toThrow('Missing environment variable DATABASE_URL');
});

test.each(Object.keys(all))('hosted, a start without %s is refused by name', (name) => {
  expect(() => seedPasswords({ NODE_ENV: 'production', ...all, [name]: '' })).toThrow(`Missing environment variable ${name}`);
});

test('hosted with all three is fine', () => {
  expect(seedPasswords({ NODE_ENV: 'production', ...all })).toEqual({ processor: 'a', manager1: 'b', manager2: 'c' });
});
