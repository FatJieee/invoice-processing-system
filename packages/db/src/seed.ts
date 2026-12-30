import { normalizeAccount, normalizePoNumber, normalizeSupplierName } from '@ips/core';
import type { Db } from './client.js';
import { hashPassword, verifyPassword } from './password.js';
import { eq } from 'drizzle-orm';
import { goodsReceiptLines, goodsReceipts, poLines, purchaseOrders, sessions, supplierAliases, supplierBankAccounts, suppliers, users } from './schema.js';
import { SEED_SUPPLIERS } from './seed-data.js';

export type SeedPasswords = { processor?: string; manager1?: string; manager2?: string };

const MIN_PASSWORD = 10;
export const SEED_USERS = [
  { key: 'processor', email: 'processor@example.test', name: 'Processor', role: 'processor' },
  { key: 'manager1', email: 'manager1@example.test', name: 'Manager One', role: 'manager' },
  { key: 'manager2', email: 'manager2@example.test', name: 'Manager Two', role: 'manager' },
] as const;

/** Creates or re-passwords the users that were given a password. */
async function seedUsers(db: Db, passwords: SeedPasswords): Promise<void> {
  for (const { key, ...user } of SEED_USERS) {
    const password = passwords[key];
    if (!password) continue;
    if (password.length < MIN_PASSWORD) {
      throw new Error(`The password for ${key} must have at least ${MIN_PASSWORD} characters`);
    }
    // A changed password signs the account out everywhere; the same one, on a restart, does not.
    const [known] = await db.select().from(users).where(eq(users.email, user.email));
    if (known && !(await verifyPassword(password, known.passwordHash))) {
      await db.delete(sessions).where(eq(sessions.userId, known.id));
    }
    const fields = { ...user, passwordHash: await hashPassword(password) };
    await db.insert(users).values(fields).onConflictDoUpdate({ target: users.email, set: fields });
  }
}

/** Upserts by natural key and deletes nothing, so invoices that point at this data stay valid. */
export async function seed(db: Db, passwords: SeedPasswords = {}): Promise<void> {
  await db.transaction(async (tx) => {
    await seedUsers(tx, passwords);
    for (const entry of SEED_SUPPLIERS) {
      const fields = { code: entry.code, name: entry.name, nameNormalized: normalizeSupplierName(entry.name) };
      const [supplier] = await tx
        .insert(suppliers)
        .values(fields)
        .onConflictDoUpdate({ target: suppliers.code, set: fields })
        .returning();
      const supplierId = supplier!.id;

      for (const alias of entry.aliases) {
        await tx
          .insert(supplierAliases)
          .values({ supplierId, aliasNormalized: normalizeSupplierName(alias) })
          .onConflictDoNothing();
      }
      for (const account of entry.accounts) {
        await tx
          .insert(supplierBankAccounts)
          .values({ supplierId, accountNormalized: normalizeAccount(account) })
          .onConflictDoNothing();
      }
      for (const order of entry.purchaseOrders) {
        const orderFields = {
          poNumber: normalizePoNumber(order.poNumber),
          supplierId,
          subtotalSen: order.subtotalSen,
        };
        const [po] = await tx
          .insert(purchaseOrders)
          .values(orderFields)
          .onConflictDoUpdate({ target: purchaseOrders.poNumber, set: orderFields })
          .returning();
        const lineIds = new Map<string, number>();
        for (const [index, line] of order.lines.entries()) {
          const lineFields = { poId: po!.id, lineNo: index + 1, ...line };
          const [saved] = await tx
            .insert(poLines)
            .values(lineFields)
            .onConflictDoUpdate({ target: [poLines.poId, poLines.lineNo], set: lineFields })
            .returning();
          lineIds.set(line.itemCode, saved!.id);
        }
        for (const { lines, ...receipt } of order.receipts) {
          const receiptFields = { ...receipt, poId: po!.id };
          const [saved] = await tx
            .insert(goodsReceipts)
            .values(receiptFields)
            .onConflictDoUpdate({ target: goodsReceipts.receiptNo, set: receiptFields })
            .returning();
          for (const { itemCode, quantityMilli } of lines) {
            const lineFields = { receiptId: saved!.id, poLineId: lineIds.get(itemCode)!, quantityMilli };
            await tx
              .insert(goodsReceiptLines)
              .values(lineFields)
              .onConflictDoUpdate({ target: [goodsReceiptLines.receiptId, goodsReceiptLines.poLineId], set: lineFields });
          }
        }
      }
    }
  });
}
