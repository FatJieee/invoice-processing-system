import { seed } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { insertExtracted, loadInvoice } from '../../test/invoice-data.js';
import { verifyAndStore } from './verify-invoice.js';

// PGlite has one connection, so these only mean something on PostgreSQL.
describe.skipIf(!process.env.TEST_DATABASE_URL)('concurrent verification', () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    await seed(t.db);
  });
  afterAll(() => t.close());

  test('two same-numbered invoices checked at once: exactly the later one is flagged', async () => {
    for (let round = 0; round < 20; round++) {
      const number = `race-${round}`;
      const change = { invoiceNumber: number, invoiceNumberNormalized: number };
      const first = await insertExtracted(t.db, change);
      const second = await insertExtracted(t.db, change);

      await Promise.all(
        [second, first].map((id) => t.db.transaction((tx) => verifyAndStore(tx, id))),
      );

      expect((await loadInvoice(t.db, first)).codes).not.toContain('DUPLICATE_INVOICE');
      expect((await loadInvoice(t.db, second)).codes).toContain('DUPLICATE_INVOICE');
    }
  });
});
