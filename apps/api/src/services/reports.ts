import { invoiceAnomalies, invoices, llmCalls, type Db } from '@ips/db';
import type { Stats } from '@ips/shared';
import { and, count, countDistinct, eq, exists, gte, isNotNull, lt, ne, sum } from 'drizzle-orm';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Malaysia has no daylight saving, so a day always starts at this offset. */
const startOfDay = (date: string) => new Date(`${date}T00:00:00+08:00`);

/** Invoices that entered the system from `from` to `to`, both Malaysian days included. */
export async function getStats(db: Db, from: string, to: string): Promise<Stats> {
  const received = and(
    gte(invoices.createdAt, startOfDay(from)),
    lt(invoices.createdAt, new Date(startOfDay(to).getTime() + DAY_MS)),
  );
  // A discarded file is not an invoice to report on, but reading it still cost money.
  const kept = and(received, ne(invoices.status, 'discarded'));
  const verified = and(kept, isNotNull(invoices.checks));
  const anomaly = db
    .select({ id: invoiceAnomalies.id }).from(invoiceAnomalies).where(eq(invoiceAnomalies.invoiceId, invoices.id));

  const number = async (where: ReturnType<typeof and>) =>
    (await db.select({ value: count() }).from(invoices).where(where))[0]!.value;
  const [cost] = await db
    .select({ invoices: countDistinct(llmCalls.invoiceId), total: sum(llmCalls.costMicroUsd) })
    .from(llmCalls)
    .innerJoin(invoices, eq(invoices.id, llmCalls.invoiceId))
    .where(received);

  return {
    invoices: await number(kept),
    verified: await number(verified),
    withProblems: await number(and(verified, exists(anomaly))),
    costedInvoices: cost!.invoices,
    // Sums of bigint columns come back as text, and as null when there is nothing to add.
    costMicroUsd: Number(cost!.total ?? 0),
  };
}
