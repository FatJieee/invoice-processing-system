import { invoices } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { claimNext } from './services/extraction.js';

// PGlite has one connection, so this only means something on PostgreSQL.
describe.skipIf(!process.env.TEST_DATABASE_URL)('concurrent claims', () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
  });
  afterAll(() => t.close());

  test('one waiting invoice is claimed by exactly one of two workers', async () => {
    for (let round = 0; round < 20; round++) {
      const [row] = await t.db
        .insert(invoices)
        .values({ status: 'received', source: 'web', originalFilename: 'a.pdf', fileKey: 'pdf/x.pdf', fileSha256: 'x', fileSize: 1 })
        .returning();
      const claims = await Promise.all([claimNext(t.db, new Date()), claimNext(t.db, new Date())]);
      expect(claims.filter(Boolean)).toHaveLength(1);
      await t.db.update(invoices).set({ status: 'ready' }).where(eq(invoices.id, row!.id));
    }
  });
});
