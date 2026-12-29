import { invoices, purchaseOrders, type Db } from '@ips/db';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';

export type InvoiceRow = typeof invoices.$inferSelect;
/** What makes two invoices "the same one": a supplier and its invoice number. */
export type Identity = { supplierId: number; number: string };

/** The invoice changed between reading it and locking it; the caller may try again. */
export class ConflictError extends Error {}

const keyOf = (identity: Identity) => `${identity.supplierId}:${identity.number}`;

/**
 * Takes every lock a change needs, in the one order used everywhere, so that two
 * transactions cannot deadlock: purchase orders, then invoice identities, then
 * invoice rows. Must be called inside a transaction, before anything is written.
 * Returns the invoice, every invoice sharing one of the identities and, with `openOnPo`,
 * the open invoices on that purchase order, by id.
 */
export async function lockInvoices(
  tx: Db,
  options: {
    invoiceId: number;
    identities: (Identity | null)[];
    poIds: (number | null | undefined)[];
    openOnPo?: number | null;
  },
): Promise<InvoiceRow[]> {
  const poIds = [...new Set(options.poIds.filter((id): id is number => typeof id === 'number'))].sort((a, b) => a - b);
  if (poIds.length > 0) {
    await tx
      .select({ id: purchaseOrders.id }).from(purchaseOrders)
      .where(inArray(purchaseOrders.id, poIds)).orderBy(asc(purchaseOrders.id)).for('update');
  }

  const identities = new Map(
    options.identities.filter((i): i is Identity => i !== null).map((i) => [keyOf(i), i]),
  );
  for (const key of [...identities.keys()].sort()) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
  }

  const sameIdentity = [...identities.values()].map((i) =>
    and(eq(invoices.supplierId, i.supplierId), eq(invoices.invoiceNumberNormalized, i.number)),
  );
  // Received and extracting invoices are checked when extraction finishes.
  const samePo = options.openOnPo
    ? and(eq(invoices.poId, options.openOnPo), inArray(invoices.status, ['ready', 'needs_review', 'pending_approval']))
    : undefined;
  return tx
    .select().from(invoices)
    .where(or(eq(invoices.id, options.invoiceId), ...sameIdentity, samePo))
    .orderBy(asc(invoices.id))
    .for('update');
}
