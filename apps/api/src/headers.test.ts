import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTestDb } from '@ips/db/testing';
import request from 'supertest';
import { expect, test } from 'vitest';
import { makePdf } from '../test/fixtures.js';
import { createUsers, signIn } from '../test/session.js';
import { createApp } from './app.js';
import type { FileStorage } from './storage/local.js';

test('responses carry the security headers', async () => {
  const t = await createTestDb();
  const files = new Map<string, Uint8Array>();
  const storage: FileStorage = {
    put: async (key, bytes) => void files.set(key, bytes),
    get: async (key) => files.get(key)!,
  };
  const webDir = mkdtempSync(path.join(tmpdir(), 'ips-web-'));
  writeFileSync(path.join(webDir, 'index.html'), '<!doctype html>');
  const app = createApp({ db: t.db, storage, webDir, onUploaded: () => {}, secureCookie: true });
  await createUsers(t.db);
  const agent = await signIn(createApp({ db: t.db, storage, onUploaded: () => {} }), 'processor');

  const page = await request(app).get('/');
  expect(page.headers).toMatchObject({
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'strict-transport-security': 'max-age=31536000',
  });
  expect(page.headers['content-security-policy']).toContain("default-src 'self'");
  expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");

  // Answers hold invoice data, so nothing may keep a copy.
  expect((await agent.get('/api/invoices')).headers['cache-control']).toBe('no-store');
  expect((await request(app).post('/api/ingest')).headers['cache-control']).toBe('no-store');

  // A browser shows a PDF with its own viewer, which the page policy would block.
  const upload = await agent.post('/api/invoices').attach('file', Buffer.from(await makePdf([['a']])), 'a.pdf');
  const file = await agent.get(`/api/invoices/${upload.body.id}/file`);
  expect(file.headers['content-security-policy']).toBe("frame-ancestors 'none'");

  // Locally the site is plain HTTP, where this header would be wrong to send.
  const local = createApp({ db: t.db, storage, webDir, onUploaded: () => {} });
  expect((await request(local).get('/')).headers['strict-transport-security']).toBeUndefined();
  await t.close();
  rmSync(webDir, { recursive: true, force: true });
});
