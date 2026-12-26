import { invoices, seed, suppliers } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { auditOf, insertDeciders, insertExtracted, loadInvoice } from '../../test/invoice-data.js';
import { verifyAndStore } from './verify-invoice.js';

let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
  await seed(t.db);
});
afterEach(() => t.close());

const run = (id: number) => t.db.transaction((tx) => verifyAndStore(tx, id));

test('matches supplier by alias, PO despite spacing and case, and account despite hyphens', async () => {
  const id = await insertExtracted(t.db);
  expect(await run(id)).toBe('ready');

  const invoice = await loadInvoice(t.db, id);
  const [acme] = await t.db.select().from(suppliers).where(eq(suppliers.code, 'S001'));
  expect(invoice).toMatchObject({ status: 'ready', supplierId: acme!.id, codes: [] });
  expect(invoice.poId).not.toBeNull();
  expect(invoice.lines.every((line) => line.poLineId !== null)).toBe(true);
  expect(invoice.checksHash).toMatch(/^[0-9a-f]{64}$/);
  expect(invoice.checks).toMatchObject({ blockers: [], checks: { total: 'pass', duplicate: 'pass' } });
});

test('an unknown supplier needs review and stays unmatched', async () => {
  const id = await insertExtracted(t.db, { supplierNameRaw: 'Nobody Sdn Bhd' });
  expect(await run(id)).toBe('needs_review');
  const invoice = await loadInvoice(t.db, id);
  expect(invoice.supplierId).toBeNull();
  expect(invoice.codes).toEqual(['SUPPLIER_UNKNOWN']);
});

test('only the second of two same-numbered invoices is flagged', async () => {
  const first = await insertExtracted(t.db);
  const second = await insertExtracted(t.db, { invoiceNumber: 'inv-1001 ' });
  await run(first);
  await run(second);
  expect((await loadInvoice(t.db, first)).codes).toEqual([]);
  expect((await loadInvoice(t.db, second)).codes).toEqual(['DUPLICATE_INVOICE']);
});

test('the later upload is flagged even when it was checked first', async () => {
  const first = await insertExtracted(t.db, { invoiceNumber: null, invoiceNumberNormalized: null });
  const second = await insertExtracted(t.db);
  await run(second);
  expect((await loadInvoice(t.db, second)).status).toBe('ready');

  await t.db.update(invoices).set({ invoiceNumber: 'INV-1001', invoiceNumberNormalized: 'inv-1001' }).where(eq(invoices.id, first));
  await run(first);

  expect((await loadInvoice(t.db, first)).codes).toEqual([]);
  expect(await loadInvoice(t.db, second)).toMatchObject({ status: 'needs_review', codes: ['DUPLICATE_INVOICE'] });
});

test('a rejected invoice does not count', async () => {
  const first = await insertExtracted(t.db);
  await run(first);
  await t.db.update(invoices).set({ status: 'rejected' }).where(eq(invoices.id, first));
  const second = await insertExtracted(t.db);
  expect(await run(second)).toBe('ready');
});

test('an approved later invoice makes an earlier one a duplicate, and is itself left alone', async () => {
  const first = await insertExtracted(t.db, { invoiceNumber: null, invoiceNumberNormalized: null });
  const second = await insertExtracted(t.db);
  await run(second);
  await t.db.update(invoices).set({ status: 'approved', ...(await insertDeciders(t.db)) }).where(eq(invoices.id, second));

  await t.db.update(invoices).set({ invoiceNumber: 'INV-1001', invoiceNumberNormalized: 'inv-1001' }).where(eq(invoices.id, first));
  await run(first);

  expect((await loadInvoice(t.db, first)).codes).toEqual(['DUPLICATE_INVOICE']);
  expect(await loadInvoice(t.db, second)).toMatchObject({ status: 'approved', codes: [] });
});

test('running the checks again does not repeat anomalies', async () => {
  const id = await insertExtracted(t.db, { totalSen: 1 });
  await run(id);
  await run(id);
  expect((await loadInvoice(t.db, id)).codes).toEqual(['TOTAL_MISMATCH']);
});

const supplierIdOf = async (code: string) =>
  (await t.db.select().from(suppliers).where(eq(suppliers.code, code)))[0]!.id;

test('a changed supplier name is matched again, unless the supplier was chosen by hand', async () => {
  const id = await insertExtracted(t.db);
  await run(id);

  await t.db.update(invoices).set({ supplierNameRaw: 'Bright Tech' }).where(eq(invoices.id, id));
  await run(id);
  expect((await loadInvoice(t.db, id)).supplierId).toBe(await supplierIdOf('S002'));

  await t.db.update(invoices).set({ supplierId: await supplierIdOf('S001'), supplierManual: true }).where(eq(invoices.id, id));
  await run(id);
  expect((await loadInvoice(t.db, id)).supplierId).toBe(await supplierIdOf('S001'));
});

test('changing a number away unflags the invoice it had made a duplicate', async () => {
  const first = await insertExtracted(t.db);
  const second = await insertExtracted(t.db);
  await run(first);
  await run(second);

  const previous = { supplierId: await supplierIdOf('S001'), number: 'inv-1001' };
  await t.db.update(invoices).set({ invoiceNumber: 'X-1', invoiceNumberNormalized: 'x-1' }).where(eq(invoices.id, first));
  await t.db.transaction((tx) => verifyAndStore(tx, first, { previous }));

  expect(await loadInvoice(t.db, second)).toMatchObject({ status: 'ready', codes: [] });
  expect((await auditOf(t.db, second)).at(-1)).toMatchObject({
    action: 'rechecked', actorId: null, before: { status: 'needs_review' }, after: { status: 'ready' },
  });
});

test('a check that changes nothing keeps the version', async () => {
  const id = await insertExtracted(t.db);
  await run(id);
  const { version } = await loadInvoice(t.db, id);
  await run(id);
  expect((await loadInvoice(t.db, id)).version).toBe(version);
});

test.each(['approved', 'rejected'] as const)('a %s invoice keeps its status when checked', async (status) => {
  const id = await insertExtracted(t.db);
  await run(id);
  await t.db.update(invoices).set({ status, ...(await insertDeciders(t.db)) }).where(eq(invoices.id, id));
  await run(id);
  expect((await loadInvoice(t.db, id)).status).toBe(status);
});
