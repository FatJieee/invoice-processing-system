import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { notifications, seed } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
import { asc } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { editForm, userId } from '../../test/edit-form.js';
import { makePdf } from '../../test/fixtures.js';
import { insertExtracted, loadInvoice } from '../../test/invoice-data.js';
import { createUsers } from '../../test/session.js';
import type { CallResult } from '../llm/extractor.js';
import { localStorage } from '../storage/local.js';
import { editInvoice } from './edit.js';
import { claimNext, LEASE_MS, runExtraction, type ExtractionDeps } from './extraction.js';
import { ingest } from './ingest.js';
import { verifyAndStore } from './verify-invoice.js';
import { reject, submit, withdraw, type Actor } from './workflow.js';

let t: TestDb;
let dir: string;
let clerk: Actor;
const NOW = new Date('2026-12-28T12:00:00Z');
const LINK = 'http://127.0.0.1:5173/#/invoices/';

beforeEach(async () => {
  t = await createTestDb();
  await seed(t.db);
  await createUsers(t.db);
  clerk = { id: await userId(t.db, 'processor'), role: 'processor' };
  dir = mkdtempSync(path.join(tmpdir(), 'ips-notify-'));
});
afterEach(async () => {
  await t.close();
  rmSync(dir, { recursive: true, force: true });
});

const queued = () => t.db.select().from(notifications).orderBy(asc(notifications.id));
const keys = async () => (await queued()).map((n) => n.eventKey);

const answer = (change: Record<string, unknown> = {}) =>
  JSON.stringify({
    supplierName: 'Acme Office Supplies Sdn Bhd', invoiceNumber: 'INV-1001', poNumber: 'PO-2026-0001',
    invoiceDate: '03/04/2026', dueDate: '03/05/2026', currency: 'RM', taxAmount: '183.00', totalAmount: '3,233.00',
    bankAccounts: ['5123 4567 8901'],
    lines: [
      { itemCode: 'PAP-A4', description: 'A4 Paper 80gsm (Ream)', quantity: '100', unitPrice: '12.50', lineTotal: '1,250.00' },
      { itemCode: 'TON-BK', description: 'Black Toner Cartridge', quantity: '10', unitPrice: '180.00', lineTotal: '1,800.00' },
    ],
    isInvoice: true, containsMultipleInvoices: false, ...change,
  });
const overcharged = answer({
  totalAmount: '3,283.00',
  lines: [
    { itemCode: 'PAP-A4', description: 'A4 Paper 80gsm (Ream)', quantity: '100', unitPrice: '13.00', lineTotal: '1,300.00' },
    { itemCode: 'TON-BK', description: 'Black Toner Cartridge', quantity: '10', unitPrice: '180.00', lineTotal: '1,800.00' },
  ],
});
const content = (text: string): CallResult => ({
  kind: 'content', content: text, finishReason: 'stop', model: 'm',
  usage: { cacheHit: 0, cacheMiss: 1, output: 1 }, latencyMs: 1,
});

async function extract(script: CallResult[], pages: (string[] | 'image-only')[] = [['Invoice', 'Pay to: Maybank 5123 4567 8901']]) {
  const storage = localStorage(dir);
  const uploaded = await ingest({ db: t.db, storage }, { bytes: await makePdf(pages), filename: 'a.pdf' });
  if (!uploaded.ok) throw new Error(uploaded.reason);
  const deps: ExtractionDeps = {
    db: t.db, storage, model: 'deepseek-flash', now: () => NOW, sleep: async () => {},
    extractor: { call: async () => script.shift()! },
  };
  await runExtraction(deps, (await claimNext(t.db, NOW))!);
  return uploaded.id;
}

test('an extraction with anomalies is announced with codes and a link only', async () => {
  const id = await extract([content(overcharged)]);
  expect(await queued()).toMatchObject([{
    eventKey: `anomaly:${id}`, type: 'anomaly', invoiceId: id, status: 'pending', attempts: 0,
    body: `INV-000001 needs review: PO_OVERBILLED, PRICE_MISMATCH\n${LINK}${id}`,
  }]);
});

test('a clean extraction announces nothing', async () => {
  await extract([content(answer())]);
  expect(await keys()).toEqual([]);
});

test.each<[string, CallResult[], (string[] | 'image-only')[]]>([
  ['no readable text', [], ['image-only']],
  ['not an invoice', [content(answer({ isInvoice: false }))], [['Menu']]],
  ['unusable output twice', [content('no'), content('no')], [['Invoice']]],
])('%s is announced as a failure, once', async (_name, script, pages) => {
  const id = await extract(script, pages);
  expect(await queued()).toMatchObject([{ eventKey: `failed:${id}`, body: `INV-000001 could not be processed\n${LINK}${id}` }]);
});

test('a second interruption is announced as a failure', async () => {
  const uploaded = await ingest(
    { db: t.db, storage: localStorage(dir) }, { bytes: await makePdf([['x']]), filename: 'a.pdf' },
  );
  const later = (n: number) => new Date(NOW.getTime() + n * (LEASE_MS + 1000));
  for (let n = 0; n < 3; n++) await claimNext(t.db, later(n));
  await claimNext(t.db, later(3));
  expect(await keys()).toEqual([`failed:${(uploaded as { id: number }).id}`]);
});

test('each submission is announced; an edit and a refused submission are not', async () => {
  const id = await insertExtracted(t.db, { totalSen: 1 });
  await t.db.transaction((tx) => verifyAndStore(tx, id));
  const version = async () => (await loadInvoice(t.db, id)).version;

  await editInvoice(t.db, id, await editForm(t.db, id), clerk.id);
  await expect(submit(t.db, id, 999, clerk)).rejects.toMatchObject({ code: 'version_conflict' });
  expect(await keys()).toEqual([]);

  await submit(t.db, id, await version(), clerk);
  await withdraw(t.db, id, await version(), clerk);
  await submit(t.db, id, await version(), clerk);
  expect(await keys()).toEqual([`pending:${id}:1`, `pending:${id}:2`]);
  expect((await queued())[0]!.body).toBe(`INV-000001 is waiting for approval: TOTAL_MISMATCH\n${LINK}${id}`);
});

test('an extraction that only cannot be submitted is announced too', async () => {
  const id = await extract([content(answer({ invoiceNumber: null }))]);
  expect((await loadInvoice(t.db, id)).status).toBe('needs_review');
  expect(await queued()).toMatchObject([{
    eventKey: `anomaly:${id}`, body: `INV-000001 needs review: MISSING_INVOICE_NUMBER\n${LINK}${id}`,
  }]);
});

test("a manager's rejection is announced, without the reason", async () => {
  const id = await insertExtracted(t.db);
  await t.db.transaction((tx) => verifyAndStore(tx, id));
  const version = async () => (await loadInvoice(t.db, id)).version;
  const manager: Actor = { id: await userId(t.db, 'manager1'), role: 'manager' };
  await submit(t.db, id, await version(), clerk);

  await expect(reject(t.db, id, await version(), ' ', manager)).rejects.toMatchObject({ code: 'reason_required' });
  await reject(t.db, id, await version(), 'Account 5123 is wrong', manager);

  expect(await keys()).toEqual([`pending:${id}:1`, `declined:${id}`]);
  expect((await queued())[1]).toMatchObject({
    type: 'declined', invoiceId: id, body: `INV-000001 was rejected\n${LINK}${id}`,
  });
});
