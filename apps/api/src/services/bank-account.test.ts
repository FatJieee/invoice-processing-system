import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTestDb, type TestDb } from '@ips/db/testing';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { editForm } from '../../test/edit-form.js';
import { makePdf } from '../../test/fixtures.js';
import { createUsers, signIn } from '../../test/session.js';
import { createApp } from '../app.js';
import { localStorage, type FileStorage } from '../storage/local.js';
import { claimNext, runExtraction } from './extraction.js';

let t: TestDb;
let dir: string;
let storage: FileStorage;
let clerk: Awaited<ReturnType<typeof signIn>>;
let manager: Awaited<ReturnType<typeof signIn>>;

beforeEach(async () => {
  t = await createTestDb();
  dir = mkdtempSync(path.join(tmpdir(), 'ips-account-'));
  storage = localStorage(dir);
  await createUsers(t.db);
  const app = createApp({ db: t.db, storage, onUploaded: () => {} });
  clerk = await signIn(app, 'processor');
  manager = await signIn(app, 'manager1');
});
afterEach(async () => {
  await t.close();
  rmSync(dir, { recursive: true, force: true });
});

const REGISTERED = '5123 4567 8901';
const OTHER = '9999 0000 1111';

/** Uploads a PDF showing `printed`, then has a model that reports `bankAccounts` read it. */
async function read(printed: string[], bankAccounts: string[]) {
  const pdf = await makePdf([printed]);
  const uploaded = await clerk.post('/api/invoices').attach('file', Buffer.from(pdf), 'invoice.pdf');
  const content = JSON.stringify({
    supplierName: 'Acme Office Supplies Sdn Bhd', invoiceNumber: 'INV-1001', poNumber: 'PO-2026-0001',
    invoiceDate: '03/04/2026', dueDate: '03/05/2026', currency: 'RM', taxAmount: '0.00', totalAmount: '625.00',
    bankAccounts,
    lines: [{ itemCode: 'PAP-A4', description: 'A4 Paper 80gsm (Ream)', quantity: '50', unitPrice: '12.50', lineTotal: '625.00' }],
    isInvoice: true, containsMultipleInvoices: false,
  });
  const claim = await claimNext(t.db, new Date());
  await runExtraction(
    {
      db: t.db, storage, model: 'deepseek-flash', now: () => new Date(), sleep: async () => {},
      extractor: {
        call: async () => ({
          kind: 'content', content, finishReason: 'stop', model: 'served-model', latencyMs: 1,
          usage: { cacheHit: 0, cacheMiss: 1, output: 1 },
        }),
      },
    },
    claim!,
  );
  return (await clerk.get(`/api/invoices/${uploaded.body.id}`)).body;
}

const codes = (invoice: { anomalies: { code: string }[] }) => invoice.anomalies.map((a) => a.code);

test('removing an account that was read from the PDF does not remove the anomaly', async () => {
  const invoice = await read([`Pay to: ${OTHER}`], [OTHER]);
  const edited = await clerk
    .patch(`/api/invoices/${invoice.id}`)
    .send({ ...(await editForm(t.db, invoice.id)), bankAccounts: [] });

  expect(codes(edited.body)).toEqual(['BANK_ACCOUNT_MISMATCH']);
  expect(edited.body.checks.bankAccount).toBe('fail');

  const submitted = await clerk.post(`/api/invoices/${invoice.id}/submit`).send({ version: edited.body.version });
  const approval = { version: submitted.body.version, checksHash: submitted.body.checksHash };
  const refused = await manager.post(`/api/invoices/${invoice.id}/approve`).send(approval);
  expect(refused.body.code).toBe('reason_required');
});

test('an account printed on the PDF is checked even when the model leaves it out', async () => {
  const invoice = await read([`Pay to: ${OTHER}`], []);
  expect(codes(invoice)).toEqual(['BANK_ACCOUNT_MISMATCH']);
  expect(invoice.status).toBe('needs_review');
});

test('an account the PDF does not print sends the invoice to a person', async () => {
  const invoice = await read([`Pay to: ${OTHER}`], [REGISTERED]);
  expect(invoice.status).toBe('needs_review');
  expect(invoice.failureReason).toBe('account_not_printed');
  expect(codes(invoice)).toEqual(['BANK_ACCOUNT_MISMATCH']);
});

test('a registered account printed on the PDF stays clean', async () => {
  const invoice = await read([`Pay to: ${REGISTERED}`], [REGISTERED]);
  expect(invoice).toMatchObject({ status: 'ready', failureReason: null, anomalies: [] });
});
