import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { auditLogs, invoices } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { makePdf } from '../../test/fixtures.js';
import { editForm } from '../../test/edit-form.js';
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
  dir = mkdtempSync(path.join(tmpdir(), 'ips-read-'));
  app = createApp({ db: t.db, storage: localStorage(dir), onUploaded: () => {} });
  agent = await signIn(app, 'processor');
});
afterEach(async () => {
  await t.close();
  rmSync(dir, { recursive: true, force: true });
});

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
  for (const key of ['fileKey', 'fileSha256', 'attemptToken', 'leaseUntil', 'sourceKey']) {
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

const ids = (response: { body: { items: { id: number }[] } }) => response.body.items.map((item) => item.id);

/** One clean ready invoice, and one with anomalies, another date and another number. */
async function twoInvoices() {
  const clean = await insertExtracted(t.db);
  const wrong = await insertExtracted(t.db, {
    invoiceNumber: 'ZX-9%', invoiceNumberNormalized: 'zx-9%', invoiceDate: '2026-06-01', totalSen: 1,
  });
  for (const id of [clean, wrong]) await t.db.transaction((tx) => verifyAndStore(tx, id));
  return { clean, wrong };
}

test('filters by status, anomalies, date and supplier, alone or together', async () => {
  const { clean, wrong } = await twoInvoices();
  const supplierId = (await agent.get(`/api/invoices/${clean}`)).body.supplierId;
  const list = async (query: string) => ids(await agent.get(`/api/invoices?${query}`));

  expect(await list('status=ready')).toEqual([clean]);
  expect(await list('anomalies=yes')).toEqual([wrong]);
  expect(await list('anomalies=no')).toEqual([clean]);
  expect(await list('dateFrom=2026-05-01')).toEqual([wrong]);
  expect(await list('dateTo=2026-05-01')).toEqual([clean]);
  expect(await list(`supplierId=${supplierId}`)).toEqual([wrong, clean]);
  expect(await list(`supplierId=${supplierId}&status=needs_review`)).toEqual([wrong]);
  expect(await list('status=&q=')).toEqual([wrong, clean]);
});

test('searches the invoice number as plain text', async () => {
  const { clean, wrong } = await twoInvoices();
  const search = async (q: string) => ids(await agent.get(`/api/invoices?q=${encodeURIComponent(q)}`));
  expect(await search('inv-10')).toEqual([clean]);
  expect(await search('%')).toEqual([wrong]);
  expect(await search('_')).toEqual([]);
});

test.each(['status=paid', 'dateFrom=2026-13-01', 'supplierId=abc', 'anomalies=maybe'])(
  'refuses the filter %s',
  async (query) => {
    expect((await agent.get(`/api/invoices?${query}`)).status).toBe(400);
  },
);

test('serves the stored PDF to a signed-in user only, without caching', async () => {
  const bytes = await makePdf([['Invoice']]);
  const upload = await agent.post('/api/invoices').attach('file', Buffer.from(bytes), 'a.pdf');
  const response = await agent.get(`/api/invoices/${upload.body.id}/file`).responseType('blob');

  expect(response.headers).toMatchObject({
    'content-type': 'application/pdf', 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store',
  });
  expect(new Uint8Array(response.body as Buffer)).toEqual(bytes);
  expect((await request(app).get(`/api/invoices/${upload.body.id}/file`)).status).toBe(401);
});

test('a missing stored file is not found', async () => {
  const id = await insertExtracted(t.db, { fileKey: 'pdf/gone.pdf' });
  expect((await agent.get(`/api/invoices/${id}/file`)).status).toBe(404);
});

test('history is oldest first and names who did it', async () => {
  const upload = await agent.post('/api/invoices').attach('file', Buffer.from(await makePdf([['a']])), 'a.pdf');
  await t.db.insert(auditLogs).values({ invoiceId: upload.body.id, action: 'extracted' });
  const { body } = await agent.get(`/api/invoices/${upload.body.id}/history`);
  expect(body.map((e: { action: string; actorName: string }) => [e.action, e.actorName])).toEqual([
    ['upload', 'Processor'],
    ['extracted', 'System'],
  ]);
});

test('lists suppliers, and the lines of a purchase order', async () => {
  const suppliers = (await agent.get('/api/suppliers')).body;
  expect(suppliers).toHaveLength(3);
  const id = await insertExtracted(t.db);
  await t.db.transaction((tx) => verifyAndStore(tx, id));
  const { body } = await agent.get(`/api/invoices/${id}`);
  expect(body).toMatchObject({ version: 2, supplierManual: false, involvedUserIds: [], submittedBy: null });
  expect(body.checksHash).toMatch(/^[0-9a-f]{64}$/);
  const po = (await agent.get(`/api/purchase-orders/${body.poId}`)).body;
  expect(po.poNumber).toBe('PO-2026-0001');
  expect(po.lines.map((line: { id: number }) => line.id)).toEqual(body.lines.map((line: { poLineId: number }) => line.poLineId));
});

test('PATCH saves an edit and answers with the new detail; a stale one conflicts', async () => {
  const id = await insertExtracted(t.db);
  await t.db.transaction((tx) => verifyAndStore(tx, id));
  const form = { ...(await editForm(t.db, id)), totalAmount: '1.00' };

  const saved = await agent.patch(`/api/invoices/${id}`).send(form);
  expect(saved.body).toMatchObject({ totalSen: 100, status: 'needs_review' });
  const stale = await agent.patch(`/api/invoices/${id}`).send(form);
  expect([stale.status, stale.body]).toEqual([409, { code: 'version_conflict' }]);
  const unreadable = await agent.patch(`/api/invoices/${id}`).send({ ...form, totalAmount: 'x' });
  expect([unreadable.status, unreadable.body]).toEqual([400, { code: 'invalid_field', field: 'totalAmount' }]);
  expect((await agent.patch(`/api/invoices/${id}`).send({ version: 1 })).status).toBe(400);
});

test('a clerk submits over HTTP and cannot approve or reject; a manager approves', async () => {
  const id = await insertExtracted(t.db);
  await t.db.transaction((tx) => verifyAndStore(tx, id));
  const manager = await signIn(app, 'manager1');
  const { version } = (await agent.get(`/api/invoices/${id}`)).body;

  const sent = await agent.post(`/api/invoices/${id}/submit`).send({ version });
  expect(sent.body.status).toBe('pending_approval');
  const seen = { version: sent.body.version, checksHash: sent.body.checksHash };
  expect((await agent.post(`/api/invoices/${id}/approve`).send(seen)).status).toBe(403);
  expect((await agent.post(`/api/invoices/${id}/reject`).send({ ...seen, reason: 'x' })).status).toBe(403);
  const stale = await manager.post(`/api/invoices/${id}/approve`).send({ ...seen, checksHash: 'old' });
  expect([stale.status, stale.body.code, stale.body.invoice.status]).toEqual([409, 'result_changed', 'pending_approval']);
  expect((await manager.post(`/api/invoices/${id}/approve`).send(seen)).body.status).toBe('approved');
});

test('search also takes the system number, and ignores spaces and punctuation', async () => {
  const { clean, wrong } = await twoInvoices();
  const search = async (q: string) => ids(await agent.get(`/api/invoices?q=${encodeURIComponent(q)}`));
  const displayNo = `INV-${String(clean).padStart(6, '0')}`;

  expect(await search(displayNo)).toEqual([clean]);
  expect(await search(displayNo.toLowerCase().replace('-', ''))).toEqual([clean]);
  expect(await search('inv1001')).toEqual([clean]);
  expect(await search('INV 1001')).toEqual([clean]);
  expect(await search('zx9')).toEqual([wrong]);
  expect(await search('--')).toEqual([]);
});

test('discarding over HTTP hides the invoice from the list unless asked for', async () => {
  const { clean, wrong } = await twoInvoices();
  const { version } = (await agent.get(`/api/invoices/${clean}`)).body;
  const response = await agent.post(`/api/invoices/${clean}/discard`).send({ version, reason: 'Not ours' });

  expect(response.body).toMatchObject({ status: 'discarded', decisionReason: 'Not ours' });
  expect(ids(await agent.get('/api/invoices'))).toEqual([wrong]);
  expect((await agent.get('/api/invoices')).body.total).toBe(1);
  expect(ids(await agent.get('/api/invoices?q=inv'))).toEqual([wrong]);
  expect(ids(await agent.get('/api/invoices?status=discarded'))).toEqual([clean]);
});
