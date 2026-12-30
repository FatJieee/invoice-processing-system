import { createTestDb } from '@ips/db/testing';
import { expect, test } from 'vitest';
import { createUsers, signIn } from '../../test/session.js';
import { createApp } from '../app.js';

test('values the database cannot take are a bad request, not a server error', async () => {
  const t = await createTestDb();
  await createUsers(t.db);
  const app = createApp({ db: t.db, storage: { put: async () => {}, get: async () => new Uint8Array() }, onUploaded: () => {} });
  const agent = await signIn(app, 'processor');

  for (const url of [
    '/api/invoices?q=%00',
    '/api/invoices?dateFrom=0000-01-01',
    '/api/invoices?dateTo=0000-01-01',
    '/api/invoices/export.csv?q=%00',
    '/api/stats?from=0000-01-01&to=2026-01-01',
  ]) {
    expect((await agent.get(url)).status, url).toBe(400);
  }
  const discard = await agent
    .post('/api/invoices/1/discard').send({ version: 1, reason: 'a\u0000b' });
  expect(discard.status).toBe(400);
  await t.close();
});
