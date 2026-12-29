import { invoices, supplierBankAccounts } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { editForm, userId } from '../../test/edit-form.js';
import { auditOf, insertExtracted, loadInvoice } from '../../test/invoice-data.js';
import { createUsers } from '../../test/session.js';
import { approve } from './approve.js';
import { editInvoice } from './edit.js';
import { verifyAndStore } from './verify-invoice.js';
import { discard, reject, submit, withdraw, type Actor } from './workflow.js';

let t: TestDb;
let clerk: Actor;
let manager: Actor;
let other: Actor;

beforeEach(async () => {
  t = await createTestDb();
  await createUsers(t.db);
  clerk = { id: await userId(t.db, 'processor'), role: 'processor' };
  manager = { id: await userId(t.db, 'manager1'), role: 'manager' };
  other = { id: await userId(t.db, 'manager2'), role: 'manager' };
});
afterEach(() => t.close());

async function checked(change: Parameters<typeof insertExtracted>[1] = {}) {
  const id = await insertExtracted(t.db, change);
  await t.db.transaction((tx) => verifyAndStore(tx, id));
  return id;
}
const current = async (id: number) => {
  const { version, checksHash } = await loadInvoice(t.db, id);
  return { version, checksHash: checksHash! };
};
const submitted = async (change: Parameters<typeof insertExtracted>[1] = {}, by: Actor = clerk) => {
  const id = await checked(change);
  await submit(t.db, id, (await current(id)).version, by);
  return id;
};
const approveAs = async (id: number, by: Actor, reason?: string) =>
  approve(t.db, id, { ...(await current(id)), reason }, by);

test('a ready invoice is submitted, and withdrawn back to ready', async () => {
  const id = await submitted();
  expect(await loadInvoice(t.db, id)).toMatchObject({ status: 'pending_approval', submittedBy: clerk.id, submissionSeq: 1 });
  await withdraw(t.db, id, (await current(id)).version, clerk);
  expect((await loadInvoice(t.db, id)).status).toBe('ready');
  expect((await auditOf(t.db, id)).at(-1)).toMatchObject({
    action: 'withdraw', actorId: clerk.id, before: { status: 'pending_approval' }, after: { status: 'ready' },
  });
  await submit(t.db, id, (await current(id)).version, clerk);
  expect((await loadInvoice(t.db, id)).submissionSeq).toBe(2);
  expect((await auditOf(t.db, id)).map((e) => e.action)).toEqual(['submit', 'withdraw', 'submit']);
});

test('anomalies do not stop a submission', async () => {
  const id = await submitted({ totalSen: 1 });
  expect((await loadInvoice(t.db, id)).status).toBe('pending_approval');
});

test.each<[string, Parameters<typeof insertExtracted>[1]]>([
  ['SUPPLIER_UNMATCHED', { supplierNameRaw: 'Nobody' }],
  ['MISSING_INVOICE_NUMBER', { invoiceNumber: null, invoiceNumberNormalized: null }],
  ['MISSING_TOTAL', { totalSen: null }],
  ['UNSUPPORTED_CURRENCY', { currency: 'USD' }],
  ['NOT_REVIEWED', { failureReason: 'multiple_invoices' }],
])('%s stops a submission', async (blocker, change) => {
  const id = await checked(change);
  await expect(submit(t.db, id, (await current(id)).version, clerk)).rejects.toMatchObject({
    code: 'not_submittable', extra: { blockers: expect.arrayContaining([blocker]) },
  });
  expect((await loadInvoice(t.db, id)).status).toBe('needs_review');
});

test('saving a failed extraction lets it be submitted', async () => {
  const id = await checked({ failureReason: 'not_invoice' });
  await editInvoice(t.db, id, await editForm(t.db, id), clerk.id);
  await submit(t.db, id, (await current(id)).version, clerk);
  expect((await loadInvoice(t.db, id)).status).toBe('pending_approval');
});

test('a manager withdraws only what they submitted', async () => {
  const byClerk = await submitted();
  await expect(withdraw(t.db, byClerk, (await current(byClerk)).version, manager)).rejects.toMatchObject({ code: 'forbidden' });
  const own = await submitted({ invoiceNumber: 'B', invoiceNumberNormalized: 'b' }, manager);
  await withdraw(t.db, own, (await current(own)).version, manager);
  expect((await loadInvoice(t.db, own)).status).toBe('ready');
});

test('an old version or the wrong status is refused', async () => {
  const id = await checked();
  const { version } = await current(id);
  await expect(submit(t.db, id, version - 1, clerk)).rejects.toMatchObject({ code: 'version_conflict' });
  await expect(withdraw(t.db, id, version, clerk)).rejects.toMatchObject({ code: 'status_changed' });
  await expect(reject(t.db, id, version, 'no', manager)).rejects.toMatchObject({ code: 'status_changed' });
});

test('rejecting needs a reason, and unflags the duplicate it caused', async () => {
  const first = await checked();
  const second = await checked();
  await submit(t.db, first, (await current(first)).version, clerk);
  await expect(reject(t.db, first, (await current(first)).version, '  ', manager)).rejects.toMatchObject({ code: 'reason_required' });
  await reject(t.db, first, (await current(first)).version, 'Sent twice', manager);

  expect(await loadInvoice(t.db, first)).toMatchObject({ status: 'rejected', decidedBy: manager.id, decisionReason: 'Sent twice' });
  expect(await loadInvoice(t.db, second)).toMatchObject({ status: 'ready', codes: [] });
  expect((await auditOf(t.db, first)).at(-1)).toMatchObject({ action: 'reject', actorId: manager.id, reason: 'Sent twice' });
});

test('a manager approves a clean invoice without a reason', async () => {
  const id = await submitted();
  expect(await approveAs(id, manager)).toEqual({ changed: false });
  expect(await loadInvoice(t.db, id)).toMatchObject({ status: 'approved', decidedBy: manager.id, decisionReason: null });
});

test('nobody approves what they uploaded, edited or submitted', async () => {
  const bySubmitter = await submitted({}, manager);
  await expect(approveAs(bySubmitter, manager)).rejects.toMatchObject({ status: 403, code: 'self_approval' });

  const edited = await checked({ invoiceNumber: 'B', invoiceNumberNormalized: 'b' });
  await editInvoice(t.db, edited, await editForm(t.db, edited), manager.id);
  await submit(t.db, edited, (await current(edited)).version, clerk);
  await expect(approveAs(edited, manager)).rejects.toMatchObject({ code: 'self_approval' });
  expect(await approveAs(edited, other)).toEqual({ changed: false });
});

test('anomalies need a reason, which the audit log keeps with them', async () => {
  const id = await submitted({ totalSen: 1 });
  await expect(approveAs(id, manager, '   ')).rejects.toMatchObject({ code: 'reason_required' });
  await approveAs(id, manager, 'Agreed with supplier');
  expect((await auditOf(t.db, id)).at(-1)).toMatchObject({
    action: 'approve', reason: 'Agreed with supplier', after: { status: 'approved', anomalies: [{ code: 'TOTAL_MISMATCH' }] },
  });
});

test('a result that changed since the manager looked is saved, not approved', async () => {
  const id = await submitted();
  const seen = await current(id);
  await t.db.delete(supplierBankAccounts);
  expect(await approve(t.db, id, seen, manager)).toEqual({ changed: true });
  expect(await loadInvoice(t.db, id)).toMatchObject({ status: 'pending_approval', codes: ['BANK_ACCOUNT_MISMATCH'] });
});

test('a checks hash that is not the stored one is not approved', async () => {
  const id = await submitted();
  expect(await approve(t.db, id, { ...(await current(id)), checksHash: 'stale' }, manager)).toEqual({ changed: true });
  expect((await loadInvoice(t.db, id)).status).toBe('pending_approval');
});

test('one invoice number is approved once, and an approval is final', async () => {
  const first = await submitted();
  const second = await submitted();
  await approveAs(first, manager);
  await expect(approveAs(second, manager, 'please')).rejects.toMatchObject({ code: 'already_approved' });

  const version = (await current(first)).version;
  await expect(withdraw(t.db, first, version, clerk)).rejects.toMatchObject({ code: 'status_changed' });
  await expect(reject(t.db, first, version, 'no', manager)).rejects.toMatchObject({ code: 'status_changed' });
  await expect(approveAs(first, other)).rejects.toMatchObject({ code: 'status_changed' });
  const [row] = await t.db.select().from(invoices).where(eq(invoices.id, first));
  expect(row!.status).toBe('approved');
});

test('discarding needs a reason, keeps the record and says who did it', async () => {
  const id = await checked({ failureReason: 'not_invoice' });
  const { version } = await current(id);
  await expect(discard(t.db, id, version, ' ', clerk)).rejects.toMatchObject({ code: 'reason_required' });
  await discard(t.db, id, version, 'A menu, not an invoice', clerk);

  expect(await loadInvoice(t.db, id)).toMatchObject({
    status: 'discarded', decidedBy: clerk.id, decisionReason: 'A menu, not an invoice',
  });
  expect((await auditOf(t.db, id)).at(-1)).toMatchObject({
    action: 'discard', actorId: clerk.id, reason: 'A menu, not an invoice',
    before: { status: 'needs_review' }, after: { status: 'discarded' },
  });
});

test('a discarded invoice no longer makes another one a duplicate, and nothing more happens to it', async () => {
  const first = await checked();
  const second = await checked();
  await discard(t.db, first, (await current(first)).version, 'Uploaded by mistake', manager);
  expect(await loadInvoice(t.db, second)).toMatchObject({ status: 'ready', codes: [] });

  const { version } = await current(first);
  await expect(submit(t.db, first, version, clerk)).rejects.toMatchObject({ code: 'status_changed' });
  await expect(discard(t.db, first, version, 'again', clerk)).rejects.toMatchObject({ code: 'status_changed' });
  await expect(editInvoice(t.db, first, await editForm(t.db, first), clerk.id)).rejects.toMatchObject({ code: 'status_changed' });
});

test('a submitted or approved invoice cannot be discarded', async () => {
  const id = await submitted();
  await expect(discard(t.db, id, (await current(id)).version, 'no', manager)).rejects.toMatchObject({ code: 'status_changed' });
  await approveAs(id, manager);
  await expect(discard(t.db, id, (await current(id)).version, 'no', manager)).rejects.toMatchObject({ code: 'status_changed' });
});

const numbered = (number: string) => ({ invoiceNumber: number, invoiceNumberNormalized: number });
const OVER = ['QTY_EXCEEDS_RECEIVED', 'QTY_EXCEEDS_RECEIVED', 'PO_OVERBILLED'];

test('an approval re-checks the other open invoices on the purchase order', async () => {
  const first = await submitted(numbered('a'));
  const second = await submitted(numbered('b'));
  const third = await checked(numbered('c'));
  const reading = await insertExtracted(t.db, numbered('d'));
  const rejected = await submitted(numbered('e'));
  await reject(t.db, rejected, (await current(rejected)).version, 'no', manager);
  const seen = await current(second);

  await approveAs(first, manager);

  expect(await loadInvoice(t.db, second)).toMatchObject({ status: 'pending_approval', codes: OVER });
  expect((await current(second)).version).toBeGreaterThan(seen.version);
  await expect(approve(t.db, second, { ...seen, reason: 'ok' }, other)).rejects.toMatchObject({ code: 'version_conflict' });
  expect(await loadInvoice(t.db, third)).toMatchObject({ status: 'needs_review', codes: OVER });
  expect((await auditOf(t.db, third)).at(-1)).toMatchObject({
    action: 'rechecked', actorId: null, before: { status: 'ready' }, after: { status: 'needs_review' },
  });
  expect(await loadInvoice(t.db, reading)).toMatchObject({ status: 'extracting', codes: [], checks: null });
  expect(await loadInvoice(t.db, rejected)).toMatchObject({ status: 'rejected', codes: [] });
});
