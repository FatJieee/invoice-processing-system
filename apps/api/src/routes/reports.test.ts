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

const download = async (query = '') => {
  const response = await agent.get(`/api/invoices/export.csv${query}`);
  return { response, rows: response.text.replace(/^\uFEFF/, '').split('\r\n').filter(Boolean) };
};
const HEADER =
  'Invoice,Supplier,Supplier invoice number,PO number,Invoice date,Due date,Received,Status,Currency,Tax,Total,Problems,Decided by,Decision reason';

test('exports one row per invoice, with names and Malaysian dates and no bank account', async () => {
  const id = await insertExtracted(t.db, { ...at('2026-11-30T16:00:00Z'), totalSen: 1 });
  await check(id);
  const { response, rows } = await download();

  expect(response.status).toBe(200);
  expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
  expect(response.headers['content-disposition']).toBe('attachment; filename="invoices.csv"');
  expect(response.headers['cache-control']).toBe('private, no-store');
  expect(rows).toEqual([
    HEADER,
    `INV-${String(id).padStart(6, '0')},Acme Office Supplies,INV-1001,po-2026-0001 ,03/04/2026,03/05/2026,01/12/2026,Needs review,MYR,183.00,0.01,Total does not add up,,`,
  ]);
  expect(response.text).not.toMatch(/5123/);
});

test('exports every page of the filtered list', async () => {
  for (let i = 0; i < 25; i++) await insertExtracted(t.db, { invoiceNumber: `N-${i}`, invoiceNumberNormalized: `n-${i}` });
  expect((await download('?page=2')).rows).toHaveLength(26);
});

test('follows the list filters, and shows discarded invoices only when asked', async () => {
  const wrong = await insertExtracted(t.db, { invoiceNumber: 'AB-1', invoiceNumberNormalized: 'ab-1', totalSen: 1 });
  await check(wrong);
  await insertExtracted(t.db, { invoiceNumber: 'CD-2', invoiceNumberNormalized: 'cd-2', invoiceDate: '2026-06-01' });
  await insertExtracted(t.db, { invoiceNumber: 'EF-3', invoiceNumberNormalized: 'ef-3', status: 'discarded' });
  const numbers = async (query: string) => (await download(query)).rows.slice(1).map((row) => row.split(',')[2]);

  expect(await numbers('')).toEqual(['CD-2', 'AB-1']);
  expect(await numbers('?status=discarded')).toEqual(['EF-3']);
  expect(await numbers('?anomalies=yes')).toEqual(['AB-1']);
  expect(await numbers('?dateFrom=2026-05-01')).toEqual(['CD-2']);
  expect(await numbers('?q=ab1')).toEqual(['AB-1']);
  expect((await agent.get('/api/invoices/export.csv?status=nonsense')).status).toBe(400);
});

test('an export needs a session', async () => {
  expect((await request(app).get('/api/invoices/export.csv')).status).toBe(401);
});

test('keeps identifiers that a spreadsheet would rewrite', async () => {
  await insertExtracted(t.db, { invoiceNumber: '0012345', invoiceNumberNormalized: '0012345', poNumber: '12-5' });
  const cells = (await download()).rows[1]!.split(',');
  expect(cells.slice(2, 4)).toEqual(["'0012345", "'12-5"]);
});

test('names each problem once, with how many there are', async () => {
  const id = await insertExtracted(t.db, { invoiceDate: null, dueDate: null });
  await check(id);
  expect((await download()).rows[1]!.split(',')[11]).toBe('Field missing (2)');
});
