import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { invoices, llmCalls } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
import { eq } from 'drizzle-orm';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { insertExtracted } from '../../test/invoice-data.js';
import { createUsers, signIn } from '../../test/session.js';
import { createApp } from '../app.js';
import { verifyAndStore } from '../services/verify-invoice.js';
import { localStorage } from '../storage/local.js';

let t: TestDb;
let app: Express;
let dir: string;
let agent: Awaited<ReturnType<typeof signIn>>;

beforeEach(async () => {
  t = await createTestDb();
  await createUsers(t.db);
  dir = mkdtempSync(path.join(tmpdir(), 'ips-reports-'));
  app = createApp({ db: t.db, storage: localStorage(dir), onUploaded: () => {} });
  agent = await signIn(app, 'processor');
});
afterEach(async () => {
  await t.close();
  rmSync(dir, { recursive: true, force: true });
});

const at = (iso: string) => ({ createdAt: new Date(iso) });
const check = (id: number) => t.db.transaction((tx) => verifyAndStore(tx, id));
const call = (invoiceId: number, costMicroUsd: number) =>
  t.db.insert(llmCalls).values({
    invoiceId, purpose: 'extract', model: 'deepseek-flash', cacheHitTokens: 0, cacheMissTokens: 1,
    outputTokens: 1, costMicroUsd, outcome: 'ok', latencyMs: 1,
  });
const stats = (from: string, to: string) => agent.get(`/api/stats?from=${from}&to=${to}`);

test('an empty range gives zeros', async () => {
  const response = await stats('2026-01-01', '2026-01-31');
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ invoices: 0, verified: 0, withProblems: 0, costedInvoices: 0, costMicroUsd: 0 });
});

test('a day is a Malaysian day, both ends included', async () => {
  await insertExtracted(t.db, at('2026-11-30T15:59:59Z'));
  await insertExtracted(t.db, at('2026-11-30T16:00:00Z'));
  await insertExtracted(t.db, at('2026-12-01T15:59:59Z'));
  await insertExtracted(t.db, at('2026-12-01T16:00:00Z'));
  expect((await stats('2026-12-01', '2026-12-01')).body.invoices).toBe(2);
  expect((await stats('2026-11-30', '2026-12-02')).body.invoices).toBe(4);
});

test('counts problems among verified invoices, and the cost of everything received', async () => {
  const day = at('2026-12-01T02:00:00Z');
  const clean = await insertExtracted(t.db, day);
  const wrong = await insertExtracted(t.db, { ...day, invoiceNumber: 'B', invoiceNumberNormalized: 'b', totalSen: 1 });
  await insertExtracted(t.db, { ...day, invoiceNumber: 'C', invoiceNumberNormalized: 'c' });
  const thrown = await insertExtracted(t.db, { ...day, invoiceNumber: 'D', invoiceNumberNormalized: 'd', totalSen: 1 });
  for (const id of [clean, wrong, thrown]) await check(id);
  await t.db.update(invoices).set({ status: 'discarded' }).where(eq(invoices.id, thrown));
  await call(clean, 100);
  await call(clean, 50);
  await call(thrown, 30);

  expect((await stats('2026-12-01', '2026-12-01')).body).toEqual({
    invoices: 3, verified: 2, withProblems: 1, costedInvoices: 2, costMicroUsd: 180,
  });
});

test.each(['', '?from=2026-12-01', '?from=2026-02-30&to=2026-03-01', '?from=2026-12-02&to=2026-12-01'])(
  'refuses the range "%s"',
  async (query) => {
    const response = await agent.get(`/api/stats${query}`);
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ code: 'bad_request' });
  },
);

test('needs a session', async () => {
  expect((await request(app).get('/api/stats?from=2026-12-01&to=2026-12-01')).status).toBe(401);
});
