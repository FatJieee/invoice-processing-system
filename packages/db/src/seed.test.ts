import { expect, test } from 'vitest';
import { poLines, purchaseOrders, supplierAliases, supplierBankAccounts, suppliers } from './schema.js';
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
  } finally {
    await t.close();
  }
});
