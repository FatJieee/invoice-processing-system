import { invoiceAnomalies, invoices, llmCalls, users, type Db } from '@ips/db';
import { ANOMALY, displayNo, STATUS, type Stats } from '@ips/shared';
import { and, asc, count, countDistinct, desc, eq, exists, gte, inArray, isNotNull, lt, ne, sum } from 'drizzle-orm';
import { toCsv, type Cell } from './csv.js';
import { condition, type ListFilters } from './read-invoices.js';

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

const HEADER = [
  'Invoice', 'Supplier', 'Supplier invoice number', 'PO number', 'Invoice date', 'Due date', 'Received', 'Status',
  'Currency', 'Tax', 'Total', 'Problems', 'Decided by', 'Decision reason',
];

const dayMonthYear = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : null);
const MALAYSIAN_DATE = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: '2-digit', year: 'numeric',
});
const money = (sen: number | null): Cell => (sen === null ? null : { sen });

/** Every invoice the list would show for these filters, not only one page. No bank accounts. */
export async function exportCsv(db: Db, filters: ListFilters): Promise<string> {
  const where = condition(db, filters);
  const rows = await db
    .select({ invoice: invoices, decider: users.name })
    .from(invoices)
    .leftJoin(users, eq(users.id, invoices.decidedBy))
    .where(where)
    .orderBy(desc(invoices.id));
  // A subquery, so that the number of invoices does not run into the limit on query parameters.
  const anomalies = await db
    .select({ invoiceId: invoiceAnomalies.invoiceId, code: invoiceAnomalies.code })
    .from(invoiceAnomalies)
    .where(inArray(invoiceAnomalies.invoiceId, db.select({ id: invoices.id }).from(invoices).where(where)))
    .orderBy(asc(invoiceAnomalies.id));
  // How often each title applies to an invoice, in the order first reported.
  const problems = new Map<number, Map<string, number>>();
  for (const { invoiceId, code } of anomalies) {
    const title = ANOMALY[code] ?? code;
    const titles = problems.get(invoiceId) ?? new Map<string, number>();
    problems.set(invoiceId, titles.set(title, (titles.get(title) ?? 0) + 1));
  }
  const listed = (invoiceId: number) => {
    const titles = [...(problems.get(invoiceId) ?? [])];
    return titles.length ? titles.map(([title, times]) => (times > 1 ? `${title} (${times})` : title)).join('; ') : null;
  };

  return toCsv([
    HEADER,
    ...rows.map(({ invoice, decider }): Cell[] => [
      displayNo(invoice.id),
      invoice.supplierNameRaw,
      { text: invoice.invoiceNumber },
      { text: invoice.poNumber },
      dayMonthYear(invoice.invoiceDate),
      dayMonthYear(invoice.dueDate),
      MALAYSIAN_DATE.format(invoice.createdAt),
      STATUS[invoice.status] ?? invoice.status,
      invoice.currency,
      money(invoice.taxSen),
      money(invoice.totalSen),
      listed(invoice.id),
      decider,
      invoice.decisionReason,
    ]),
  ]);
}
