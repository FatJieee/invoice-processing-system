import { goodsReceiptLines, goodsReceipts, poLines, purchaseOrders } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { editForm, userId } from '../../test/edit-form.js';
import { insertExtracted, loadInvoice } from '../../test/invoice-data.js';
import { createUsers } from '../../test/session.js';
import { approve } from './approve.js';
import { editInvoice } from './edit.js';
import { verifyAndStore } from './verify-invoice.js';
import { reject, submit, withdraw, type Actor } from './workflow.js';

// PGlite has one connection, so these only mean something on PostgreSQL.
describe.skipIf(!process.env.TEST_DATABASE_URL)('concurrent actions', () => {
  let t: TestDb;
  let clerk: Actor;
  let manager: Actor;
  let other: Actor;
  let sequence = 0;

  beforeAll(async () => {
    t = await createTestDb();
    await createUsers(t.db);
    clerk = { id: await userId(t.db, 'processor'), role: 'processor' };
    manager = { id: await userId(t.db, 'manager1'), role: 'manager' };
    other = { id: await userId(t.db, 'manager2'), role: 'manager' };
  });
  afterAll(() => t.close());

  /** A copy of PO-2026-0001 with its lines received in full. */
  async function orderCopy(poNumber: string) {
    const [source] = await t.db.select().from(purchaseOrders).where(eq(purchaseOrders.poNumber, 'PO-2026-0001'));
    const [po] = await t.db
      .insert(purchaseOrders)
      .values({ poNumber, supplierId: source!.supplierId, subtotalSen: source!.subtotalSen })
      .returning();
    const lines = await t.db.select().from(poLines).where(eq(poLines.poId, source!.id));
    const [receipt] = await t.db
      .insert(goodsReceipts)
      .values({ receiptNo: `GR-${poNumber}`, poId: po!.id, receivedDate: '2026-04-01' })
      .returning();
    for (const { lineNo, itemCode, description, quantityMilli, unitPriceSen } of lines) {
      const line = { lineNo, itemCode, description, quantityMilli, unitPriceSen };
      const [copy] = await t.db.insert(poLines).values({ ...line, poId: po!.id }).returning();
      await t.db
        .insert(goodsReceiptLines)
        .values({ receiptId: receipt!.id, poLineId: copy!.id, quantityMilli: line.quantityMilli });
    }
    return poNumber;
  }

  async function checked(number = `n-${++sequence}`, poNumber = 'PO-2026-0001') {
    const id = await insertExtracted(t.db, { invoiceNumber: number, invoiceNumberNormalized: number, poNumber });
    await t.db.transaction((tx) => verifyAndStore(tx, id));
    return id;
  }
  const current = async (id: number) => {
    const { version, checksHash } = await loadInvoice(t.db, id);
    return { version, checksHash: checksHash! };
  };
  async function submitted(number?: string, poNumber?: string) {
    const id = await checked(number, poNumber);
    await submit(t.db, id, (await current(id)).version, clerk);
    return id;
  }
  const succeeded = (results: PromiseSettledResult<unknown>[]) => results.filter((r) => r.status === 'fulfilled').length;
  const failures = (results: PromiseSettledResult<unknown>[]) =>
    results.flatMap((r) => (r.status === 'rejected' ? [(r.reason as { code?: string }).code] : []));

  test('two edits of the same version: one wins', async () => {
    for (let round = 0; round < 20; round++) {
      const id = await checked();
      const form = await editForm(t.db, id);
      const results = await Promise.allSettled([
        editInvoice(t.db, id, form, clerk.id),
        editInvoice(t.db, id, form, manager.id),
      ]);
      expect(succeeded(results)).toBe(1);
      expect(failures(results)).toEqual(['version_conflict']);
    }
  });

  test('approve, reject and withdraw at once: exactly one happens', async () => {
    for (let round = 0; round < 20; round++) {
      const id = await submitted();
      const seen = await current(id);
      const results = await Promise.allSettled([
        approve(t.db, id, { ...seen, reason: 'ok' }, manager),
        reject(t.db, id, seen.version, 'no', other),
        withdraw(t.db, id, seen.version, clerk),
      ]);
      expect(succeeded(results)).toBe(1);
    }
  });

  test('two invoices with one number approved at once: one is approved', async () => {
    for (let round = 0; round < 20; round++) {
      const number = `twin-${round}`;
      const first = await submitted(number);
      const second = await submitted(number);
      const [a, b] = [await current(first), await current(second)];
      await Promise.allSettled([
        approve(t.db, first, { ...a, reason: 'ok' }, manager),
        approve(t.db, second, { ...b, reason: 'ok' }, other),
      ]);
      const statuses = [(await loadInvoice(t.db, first)).status, (await loadInvoice(t.db, second)).status];
      expect(statuses.filter((status) => status === 'approved')).toHaveLength(1);
    }
  });

  test('editing one invoice while approving its duplicate never deadlocks', async () => {
    for (let round = 0; round < 20; round++) {
      const number = `pair-${round}`;
      const first = await checked(number);
      const second = await submitted(number);
      const form = await editForm(t.db, first);
      const results = await Promise.allSettled([
        editInvoice(t.db, first, form, clerk.id),
        approve(t.db, second, { ...(await current(second)), reason: 'ok' }, manager),
      ]);
      // A conflict is a fair answer; a database error such as a deadlock is not.
      for (const code of failures(results)) expect(['version_conflict', 'reason_required']).toContain(code);
    }
  });

  test('two invoices on one purchase order approved at once: one is approved', async () => {
    for (let round = 0; round < 20; round++) {
      // A purchase order of its own, so that earlier rounds have used none of it.
      const poNumber = await orderCopy(`PO-RACE-${round}`);
      const first = await submitted(`race-${round}-a`, poNumber);
      const second = await submitted(`race-${round}-b`, poNumber);
      const [a, b] = [await current(first), await current(second)];
      expect((await loadInvoice(t.db, first)).codes).toEqual([]);
      const results = await Promise.allSettled([approve(t.db, first, a, manager), approve(t.db, second, b, other)]);
      // The loser is told its invoice changed; a database error such as a deadlock would show here.
      expect(failures(results)).toEqual(['version_conflict']);
      const statuses = [(await loadInvoice(t.db, first)).status, (await loadInvoice(t.db, second)).status];
      expect(statuses.sort()).toEqual(['approved', 'pending_approval']);
    }
  });
});
