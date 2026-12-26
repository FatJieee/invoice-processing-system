import { afterAll, beforeAll, expect, test } from 'vitest';
import { sql } from 'drizzle-orm';
import { auditLogs, invoices, suppliers, users } from './schema.js';
import { seed } from './seed.js';
import { createTestDb, type TestDb } from './testing.js';

let t: TestDb;
let supplierId: number;
let clerkId: number;
let managerId: number;

beforeAll(async () => {
  t = await createTestDb();
  await seed(t.db);
  supplierId = (await t.db.select().from(suppliers))[0]!.id;
  const made = await t.db
    .insert(users)
    .values([
      { email: 'c@example.test', name: 'C', role: 'processor', passwordHash: 'x' },
      { email: 'm@example.test', name: 'M', role: 'manager', passwordHash: 'x' },
    ])
    .returning({ id: users.id });
  [clerkId, managerId] = [made[0]!.id, made[1]!.id];
});
afterAll(() => t.close());

const invoice = (extra: Partial<typeof invoices.$inferInsert> = {}): typeof invoices.$inferInsert => ({
  status: 'ready', source: 'web', originalFilename: 'a.pdf', fileKey: 'pdf/x.pdf', fileSha256: 'x', fileSize: 1,
  ...extra,
});

const approved = (number: string) =>
  invoice({
    status: 'approved', supplierId, invoiceNumber: number, invoiceNumberNormalized: number, totalSen: 100,
    submittedBy: clerkId, decidedBy: managerId,
  });

test('one supplier invoice number can be approved only once', async () => {
  await t.db.insert(invoices).values(approved('dup-1'));
  await expect(t.db.insert(invoices).values(approved('dup-1'))).rejects.toMatchObject({ cause: { code: '23505' } });
});

test('duplicates that are not approved are kept', async () => {
  const rejected = { ...approved('dup-2'), status: 'rejected' as const };
  await t.db.insert(invoices).values([rejected, rejected]);
});

test.each([
  ['supplier', { supplierId: null }],
  ['invoice number', { invoiceNumberNormalized: null }],
  ['total', { totalSen: null }],
])('an approved invoice must have a %s', async (_name, missing) => {
  await expect(t.db.insert(invoices).values({ ...approved('dup-3'), ...missing })).rejects.toMatchObject({
    cause: { code: '23514' },
  });
});

test('unknown status is rejected', async () => {
  await expect(t.db.insert(invoices).values(invoice({ status: 'paid' as never }))).rejects.toMatchObject({
    cause: { code: '23514' },
  });
});

test('a source key is used once', async () => {
  await t.db.insert(invoices).values(invoice({ sourceKey: 'gmail:1:abc' }));
  await expect(t.db.insert(invoices).values(invoice({ sourceKey: 'gmail:1:abc' }))).rejects.toMatchObject({
    cause: { code: '23505' },
  });
});

test.each([
  ['no decider', () => ({ decidedBy: null })],
  ['no submitter', () => ({ submittedBy: null })],
  ['decided by the submitter', () => ({ decidedBy: clerkId })],
  ['decided by the uploader', () => ({ uploadedBy: managerId })],
])('an approval with %s is refused', async (_name, change) => {
  await expect(t.db.insert(invoices).values({ ...approved('dup-4'), ...change() })).rejects.toMatchObject({
    cause: { code: '23514' },
  });
});

test.each(['update audit_logs set action = \'x\'', 'delete from audit_logs', 'truncate audit_logs'])(
  'the audit log refuses: %s',
  async (statement) => {
    const [row] = await t.db.insert(invoices).values(invoice()).returning({ id: invoices.id });
    await t.db.insert(auditLogs).values({ invoiceId: row!.id, action: 'upload' });
    await expect(t.db.execute(sql.raw(statement))).rejects.toMatchObject({
      cause: { message: expect.stringContaining('append-only') },
    });
  },
);
