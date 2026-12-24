import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { localStorage } from './local.js';

const dir = mkdtempSync(path.join(tmpdir(), 'ips-storage-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const storage = localStorage(dir);
const bytes = new Uint8Array([1, 2, 3]);

test('returns what was stored', async () => {
  await storage.put('pdf/a.pdf', bytes);
  expect(new Uint8Array(await storage.get('pdf/a.pdf'))).toEqual(bytes);
});

test('storing the same key again, also concurrently, is harmless', async () => {
  await Promise.all(Array.from({ length: 5 }, () => storage.put('pdf/b.pdf', bytes)));
  await storage.put('pdf/b.pdf', bytes);
  expect(readdirSync(path.join(dir, 'pdf')).filter((name) => name.startsWith('b'))).toEqual(['b.pdf']);
});

test.each(['../outside.pdf', 'pdf/../../x', '/etc/passwd', 'C:\\x'])('refuses the key %j', async (key) => {
  await expect(storage.put(key, bytes)).rejects.toThrow('Invalid storage key');
});
