import { createTestDb, type TestDb } from '@ips/db/testing';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { databaseStorage } from './database.js';
import type { FileStorage } from './local.js';

let t: TestDb;
let storage: FileStorage;
beforeAll(async () => {
  t = await createTestDb();
  storage = databaseStorage(t.db);
});
afterAll(() => t.close());

/** Every byte value, zero included. */
const bytes = Uint8Array.from({ length: 1024 }, (_, i) => i % 256);

test('returns what was stored', async () => {
  await storage.put('pdf/a.pdf', bytes);
  expect(Buffer.from(await storage.get('pdf/a.pdf')).equals(Buffer.from(bytes))).toBe(true);
});

test('storing the same key again, also concurrently, keeps the first', async () => {
  await Promise.all(Array.from({ length: 5 }, () => storage.put('pdf/b.pdf', bytes)));
  await storage.put('pdf/b.pdf', new Uint8Array([9]));
  expect((await storage.get('pdf/b.pdf')).length).toBe(bytes.length);
});

test('an unknown key is an error', async () => {
  await expect(storage.get('pdf/none.pdf')).rejects.toThrow('No file stored under this key');
});

test.each(['../outside.pdf', 'pdf/../../x', '/etc/passwd', 'C:\\x'])('refuses the key %j', async (key) => {
  await expect(storage.put(key, bytes)).rejects.toThrow('Invalid storage key');
});
