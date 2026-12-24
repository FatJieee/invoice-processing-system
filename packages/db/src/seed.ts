import { normalizeAccount, normalizePoNumber, normalizeSupplierName } from '@ips/core';
import type { Db } from './client.js';
import { poLines, purchaseOrders, supplierAliases, supplierBankAccounts, suppliers } from './schema.js';
import { SEED_SUPPLIERS } from './seed-data.js';

/** Upserts by natural key and deletes nothing, so invoices that point at this data stay valid. */
export async function seed(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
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
        for (const [index, line] of order.lines.entries()) {
          const lineFields = { poId: po!.id, lineNo: index + 1, ...line };
          await tx
            .insert(poLines)
            .values(lineFields)
            .onConflictDoUpdate({ target: [poLines.poId, poLines.lineNo], set: lineFields });
        }
      }
    }
  });
}
