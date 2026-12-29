import { expect, test } from 'vitest';
import { goodsReceiptLines, goodsReceipts, poLines, purchaseOrders, supplierAliases, supplierBankAccounts, suppliers, users } from './schema.js';
import { verifyPassword } from './password.js';
import { seed } from './seed.js';
import { createTestDb } from './testing.js';

test('seeding twice creates no duplicates', async () => {
  const t = await createTestDb();
  try {
    await seed(t.db);
    await seed(t.db);
    expect(await t.db.select().from(suppliers)).toHaveLength(3);
    expect(await t.db.select().from(supplierAliases)).toHaveLength(2);
    expect(await t.db.select().from(supplierBankAccounts)).toHaveLength(3);
    expect(await t.db.select().from(purchaseOrders)).toHaveLength(3);
    expect(await t.db.select().from(poLines)).toHaveLength(4);
    expect(await t.db.select().from(goodsReceipts)).toHaveLength(2);
    expect(await t.db.select().from(goodsReceiptLines)).toHaveLength(3);
  } finally {
    await t.close();
  }
});

const passwords = { processor: 'clerk-pass-001', manager1: 'manager-pass-001', manager2: 'manager-pass-002' };

test('creates one clerk and two managers, once', async () => {
  const t = await createTestDb();
  try {
    await seed(t.db, passwords);
    await seed(t.db, passwords);
    const rows = await t.db.select().from(users).orderBy(users.email);
    expect(rows.map((u) => [u.email, u.role])).toEqual([
      ['manager1@example.test', 'manager'],
      ['manager2@example.test', 'manager'],
      ['processor@example.test', 'processor'],
    ]);
    expect(rows[2]!.passwordHash).not.toContain(passwords.processor);
    expect(await verifyPassword(passwords.processor, rows[2]!.passwordHash)).toBe(true);
    expect(await verifyPassword('wrong-password', rows[2]!.passwordHash)).toBe(false);
  } finally {
    await t.close();
  }
});

test('creates no user without a password, and refuses a short one', async () => {
  const t = await createTestDb();
  try {
    await seed(t.db);
    expect(await t.db.select().from(users)).toHaveLength(0);
    await expect(seed(t.db, { processor: '123456789' })).rejects.toThrow('at least 10');
  } finally {
    await t.close();
  }
});
