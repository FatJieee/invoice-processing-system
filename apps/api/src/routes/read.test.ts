import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { invoices } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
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
let agent: Awaited<ReturnType<typeof signIn>>;

beforeEach(async () => {
  t = await createTestDb();
  await createUsers(t.db);
  app = createApp({ db: t.db, storage: localStorage('unused'), onUploaded: () => {} });
  agent = await signIn(app, 'processor');
});
afterEach(() => t.close());

test('lists newest first, twenty to a page, with the anomaly count', async () => {
  const ids: number[] = [];
  for (let i = 0; i < 21; i++) ids.push(await insertExtracted(t.db, { invoiceNumber: null, invoiceNumberNormalized: null }));
  await t.db.transaction((tx) => verifyAndStore(tx, ids[20]!));

  const first = await agent.get('/api/invoices');
  const second = await agent.get('/api/invoices?page=2');

  expect(first.body.total).toBe(21);
  expect(first.body.items).toHaveLength(20);
  expect(first.body.items[0]).toEqual({
    id: ids[20], displayNo: expect.stringMatching(/^INV-\d{6}$/), status: 'needs_review',
    supplierName: 'Acme Office Supplies', invoiceNumber: null, totalSen: 323_300, currency: 'MYR',
    anomalyCount: 0, createdAt: expect.any(String),
  });
  expect(second.body.items.map((i: { id: number }) => i.id)).toEqual([ids[0]]);
});

test('counts anomalies per invoice', async () => {
  const id = await insertExtracted(t.db, { totalSen: 1, bankAccounts: ['999'] });
  await t.db.transaction((tx) => verifyAndStore(tx, id));
  const response = await agent.get('/api/invoices');
  expect(response.body.items[0].anomalyCount).toBe(2);
});

test('returns the extracted fields, lines, anomalies and check results', async () => {
  const id = await insertExtracted(t.db, { totalSen: 323_400 });
  await t.db.transaction((tx) => verifyAndStore(tx, id));

  const { status, body } = await agent.get(`/api/invoices/${id}`);

  expect(status).toBe(200);
  expect(body).toMatchObject({
    id, status: 'needs_review', invoiceDate: '2026-04-03', taxSen: 18_300, bankAccounts: ['5123-4567-8901'],
    anomalies: [{ code: 'TOTAL_MISMATCH', lineNo: null, expected: '323300', actual: '323400', diffValue: 100, diffUnit: 'sen' }],
    blockers: [], checks: { total: 'fail', bankAccount: 'pass' }, failureReason: null,
  });
  expect(body.lines).toHaveLength(2);
  expect(body.lines[0]).toMatchObject({ lineNo: 1, itemCode: 'PAP-A4', quantityMilli: 100_000, lineTotalSen: 125_000 });
});

test('does not expose internal columns', async () => {
  const id = await insertExtracted(t.db);
  const { body } = await agent.get(`/api/invoices/${id}`);
  for (const key of ['fileKey', 'fileSha256', 'attemptToken', 'leaseUntil', 'sourceKey', 'checksHash']) {
    expect(body).not.toHaveProperty(key);
  }
});

test('an invoice not yet checked has no check results', async () => {
  const [row] = await t.db
    .insert(invoices)
    .values({ status: 'received', source: 'web', originalFilename: 'a.pdf', fileKey: 'pdf/x.pdf', fileSha256: 'x', fileSize: 1 })
    .returning();
  const { body } = await agent.get(`/api/invoices/${row!.id}`);
  expect(body).toMatchObject({ lines: [], anomalies: [], blockers: [], checks: null });
});

test.each([['999999', 404], ['abc', 400], ['0', 400], ['99999999999999999999', 400]])('id %s gives %i', async (id, code) => {
  expect((await agent.get(`/api/invoices/${id}`)).status).toBe(code);
});

test('serves the built web page, and still answers unknown API paths with 404', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ips-web-'));
  writeFileSync(path.join(dir, 'index.html'), '<title>app</title>');
  const withWeb = createApp({ db: t.db, storage: localStorage('unused'), onUploaded: () => {}, webDir: dir });
  try {
    expect((await request(withWeb).get('/')).text).toContain('<title>app</title>');
    expect((await (await signIn(withWeb, 'processor')).get('/api/nothing')).status).toBe(404);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
