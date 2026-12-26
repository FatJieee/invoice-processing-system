import type { InvoiceEdit } from '@ips/core';
import { invoices, suppliers } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
import { createUsers } from '../../test/session.js';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { auditOf, insertDeciders, insertExtracted, loadInvoice } from '../../test/invoice-data.js';
import { editForm, userId } from '../../test/edit-form.js';
import { editInvoice } from './edit.js';
import { verifyAndStore } from './verify-invoice.js';

let t: TestDb;
let clerk: number;
beforeEach(async () => {
  t = await createTestDb();
  await createUsers(t.db);
  clerk = await userId(t.db, 'processor');
});
afterEach(() => t.close());

async function checked(change: Parameters<typeof insertExtracted>[1] = {}) {
  const id = await insertExtracted(t.db, change);
  await t.db.transaction((tx) => verifyAndStore(tx, id));
  return id;
}
const save = async (id: number, change: (form: InvoiceEdit) => Partial<InvoiceEdit> = () => ({})) => {
  const form = await editForm(t.db, id);
  return editInvoice(t.db, id, { ...form, ...change(form) }, clerk);
};
const error = (code: string, extra: object = {}) => ({ code, ...extra });

test('correcting a price makes the invoice ready, and the audit log has both values', async () => {
  const id = await checked({ totalSen: 1 });
  await save(id, () => ({ totalAmount: '3,233.00' }));

  expect(await loadInvoice(t.db, id)).toMatchObject({ status: 'ready', totalSen: 323_300, codes: [] });
  expect((await auditOf(t.db, id)).at(-1)).toMatchObject({
    action: 'edit', actorId: clerk, before: { totalSen: 1, status: 'needs_review' }, after: { totalSen: 323_300, status: 'ready' },
  });
});

/** Everything about an invoice except what saving is expected to move. */
async function values(id: number) {
  const invoice = await loadInvoice(t.db, id);
  return {
    ...invoice,
    version: 0,
    updatedAt: null,
    lines: invoice.lines.map((line) => ({ ...line, id: 0 })),
    anomalies: invoice.anomalies.map((anomaly) => ({ ...anomaly, id: 0 })),
  };
}

test('saving without changes changes no value', async () => {
  // Typed values are trimmed, so the invoice starts that way.
  const id = await checked({ poNumber: 'po-2026-0001' });
  const before = await values(id);
  await save(id);
  expect(await values(id)).toEqual(before);
});

test('lines can be added and removed', async () => {
  const id = await checked();
  await save(id, (form) => ({ lines: [form.lines[0]!], totalAmount: '1,433.00' }));
  expect((await loadInvoice(t.db, id)).lines).toHaveLength(1);
  await save(id, (form) => ({ lines: [...form.lines, { ...form.lines[0]!, quantity: '1' }] }));
  expect((await loadInvoice(t.db, id)).lines.map((l) => l.lineNo)).toEqual([1, 2]);
});

test('an old version is refused and changes nothing', async () => {
  const id = await checked();
  await expect(save(id, (f) => ({ version: f.version - 1, totalAmount: '1.00' }))).rejects.toMatchObject(error('version_conflict'));
  expect((await loadInvoice(t.db, id)).totalSen).toBe(323_300);
});

test.each(['extracting', 'pending_approval', 'approved', 'rejected'] as const)('a %s invoice cannot be edited', async (status) => {
  const id = await checked();
  await t.db.update(invoices).set({ status, ...(await insertDeciders(t.db)) }).where(eq(invoices.id, id));
  await expect(save(id)).rejects.toMatchObject(error('status_changed'));
});

test('names an unreadable field, an unknown supplier and a PO line from another order', async () => {
  const id = await checked();
  await expect(save(id, () => ({ totalAmount: 'x' }))).rejects.toMatchObject(error('invalid_field', { extra: { field: 'totalAmount' } }));
  await expect(save(id, () => ({ supplierId: 999 }))).rejects.toMatchObject(error('invalid_field', { extra: { field: 'supplierId' } }));
  await expect(save(id, (f) => ({ lines: [{ ...f.lines[0]!, poLineId: 4 }] }))).rejects.toMatchObject(
    error('invalid_field', { extra: { field: 'lines.0.poLineId' } }),
  );
});

test('a supplier chosen by hand is kept', async () => {
  const id = await checked({ supplierNameRaw: 'Unreadable Name' });
  const [acme] = await t.db.select().from(suppliers).where(eq(suppliers.code, 'S001'));
  await save(id, () => ({ supplierId: acme!.id }));
  expect(await loadInvoice(t.db, id)).toMatchObject({ supplierId: acme!.id, supplierManual: true, status: 'ready' });
});

test('a scan can be typed in and becomes ready', async () => {
  const [row] = await t.db
    .insert(invoices)
    .values({ status: 'needs_review', failureReason: 'no_text', source: 'web', originalFilename: 'a.pdf', fileKey: 'pdf/x.pdf', fileSha256: 'x', fileSize: 1 })
    .returning();
  const source = await editForm(t.db, await checked({ invoiceNumber: 'OTHER', invoiceNumberNormalized: 'other' }));
  await save(row!.id, () => ({ ...source, version: row!.version, invoiceNumber: 'INV-SCAN' }));
  expect(await loadInvoice(t.db, row!.id)).toMatchObject({ status: 'ready', failureReason: null });
});

test('changing the number away from a duplicate clears both flags', async () => {
  const first = await checked();
  const second = await checked();
  await save(first, () => ({ invoiceNumber: 'CHANGED' }));
  expect((await loadInvoice(t.db, second)).codes).toEqual([]);
});
