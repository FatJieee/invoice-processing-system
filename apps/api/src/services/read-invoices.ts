import type { Anomaly, CheckName, CheckResult } from '@ips/core';
import {
  auditLogs, invoiceAnomalies, invoiceLines, invoices, poLines, purchaseOrders, suppliers, users,
  INVOICE_STATUSES, type Db,
} from '@ips/db';
import {
  displayNo,
  type HistoryEntry, type InvoiceDetail, type InvoiceList, type InvoiceSummary,
  type PurchaseOrderDetail, type SupplierOption,
} from '@ips/shared';
import { and, asc, count, desc, eq, exists, gte, ilike, inArray, isNotNull, lte, ne, notExists, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { blockersOf } from './verify-invoice.js';

const PAGE_SIZE = 20;

type Row = typeof invoices.$inferSelect;
type StoredChecks = { checks: Record<CheckName, CheckResult> };

const summary = (row: Row, anomalyCount: number): InvoiceSummary => ({
  id: row.id,
  displayNo: displayNo(row.id),
  status: row.status,
  supplierName: row.supplierNameRaw,
  invoiceNumber: row.invoiceNumber,
  totalSen: row.totalSen,
  currency: row.currency,
  anomalyCount,
  createdAt: row.createdAt.toISOString(),
});

/** An empty value means the filter is not used. */
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

/** PostgreSQL has no year 0, which the date pattern alone lets through. */
export const calendarDate = z.iso.date().refine((date) => !date.startsWith('0000'));
/** PostgreSQL text cannot hold a zero byte. */
export const storableText = (max: number) => z.string().max(max).refine((text) => !text.includes('\u0000'));

export const listFilters = z.object({
  status: optional(z.enum(INVOICE_STATUSES)),
  supplierId: optional(z.coerce.number().int().positive()),
  dateFrom: optional(calendarDate),
  dateTo: optional(calendarDate),
  anomalies: optional(z.enum(['yes', 'no'])),
  q: optional(storableText(100)),
});
export type ListFilters = z.infer<typeof listFilters>;

/** Backslash, percent and underscore are wildcards to LIKE, so they are escaped. */
const contains = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

/**
 * Part of the supplier's invoice number, or of the system number shown beside it (INV-000001).
 * Spaces and punctuation may be left out: "inv1001" finds "INV-1001".
 */
function numberMatches(q: string) {
  const system = sql`'INV-' || lpad(${invoices.id}::text, greatest(6, length(${invoices.id}::text)), '0')`;
  const bare = q.replace(/[^\p{L}\p{N}]/gu, '');
  return or(
    ...[sql`${invoices.invoiceNumber}`, system].flatMap((number) => [
      ilike(number, contains(q)),
      // Nothing left after stripping would match every invoice.
      bare ? ilike(sql`regexp_replace(${number}, '[^[:alnum:]]', '', 'g')`, contains(bare)) : undefined,
    ]),
  );
}

/** Which invoices the list shows; the export takes the same ones. */
export function condition(db: Db, filters: ListFilters) {
  const anomaly = db
    .select({ id: invoiceAnomalies.id }).from(invoiceAnomalies).where(eq(invoiceAnomalies.invoiceId, invoices.id));
  return and(
    // Discarded invoices are out of the way unless someone asks for them.
    filters.status ? eq(invoices.status, filters.status) : ne(invoices.status, 'discarded'),
    filters.supplierId ? eq(invoices.supplierId, filters.supplierId) : undefined,
    filters.dateFrom ? gte(invoices.invoiceDate, filters.dateFrom) : undefined,
    filters.dateTo ? lte(invoices.invoiceDate, filters.dateTo) : undefined,
    filters.anomalies === 'yes' ? exists(anomaly) : undefined,
    filters.anomalies === 'no' ? notExists(anomaly) : undefined,
    filters.q ? numberMatches(filters.q) : undefined,
  );
}

export async function listInvoices(db: Db, page: number, filters: ListFilters = {}): Promise<InvoiceList> {
  const where = condition(db, filters);
  const rows = await db
    .select().from(invoices).where(where).orderBy(desc(invoices.id)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE);
  const counts = rows.length
    ? await db
        .select({ invoiceId: invoiceAnomalies.invoiceId, value: count() })
        .from(invoiceAnomalies)
        .where(inArray(invoiceAnomalies.invoiceId, rows.map((r) => r.id)))
        .groupBy(invoiceAnomalies.invoiceId)
    : [];
  const byInvoice = new Map(counts.map((c) => [c.invoiceId, c.value]));
  const [all] = await db.select({ value: count() }).from(invoices).where(where);
  return { items: rows.map((row) => summary(row, byInvoice.get(row.id) ?? 0)), total: all!.value };
}

export async function getHistory(db: Db, id: number): Promise<HistoryEntry[]> {
  const rows = await db
    .select({ entry: auditLogs, actorName: users.name })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorId))
    .where(eq(auditLogs.invoiceId, id))
    .orderBy(asc(auditLogs.id));
  return rows.map(({ entry, actorName }) => ({
    id: entry.id,
    action: entry.action,
    actorName: actorName ?? 'System',
    reason: entry.reason,
    before: entry.before,
    after: entry.after,
    createdAt: entry.createdAt.toISOString(),
  }));
}

/** Who may not approve: everyone who uploaded, edited or submitted the invoice. */
export async function involvedUsers(db: Db, id: number): Promise<number[]> {
  const rows = await db
    .selectDistinct({ actorId: auditLogs.actorId })
    .from(auditLogs)
    .where(
      and(eq(auditLogs.invoiceId, id), isNotNull(auditLogs.actorId), inArray(auditLogs.action, ['upload', 'edit', 'submit'])),
    );
  return rows.map((row) => row.actorId!).sort((a, b) => a - b);
}

export const listSuppliers = (db: Db): Promise<SupplierOption[]> =>
  db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).orderBy(asc(suppliers.name));

export async function getPurchaseOrder(db: Db, id: number): Promise<PurchaseOrderDetail | null> {
  const [po] = await db
    .select({ id: purchaseOrders.id, poNumber: purchaseOrders.poNumber })
    .from(purchaseOrders).where(eq(purchaseOrders.id, id));
  if (!po) return null;
  const lines = await db
    .select({ id: poLines.id, lineNo: poLines.lineNo, itemCode: poLines.itemCode, description: poLines.description })
    .from(poLines).where(eq(poLines.poId, id)).orderBy(asc(poLines.lineNo));
  return { ...po, lines };
}

export async function getInvoice(db: Db, id: number): Promise<InvoiceDetail | null> {
  const [row] = await db.select().from(invoices).where(eq(invoices.id, id));
  if (!row) return null;
  const lines = await db
    .select().from(invoiceLines).where(eq(invoiceLines.invoiceId, id)).orderBy(asc(invoiceLines.lineNo));
  const anomalies = await db
    .select().from(invoiceAnomalies).where(eq(invoiceAnomalies.invoiceId, id)).orderBy(asc(invoiceAnomalies.id));
  const stored = row.checks as StoredChecks | null;

  return {
    ...summary(row, anomalies.length),
    originalFilename: row.originalFilename,
    poNumber: row.poNumber,
    invoiceDate: row.invoiceDate,
    dueDate: row.dueDate,
    taxSen: row.taxSen,
    bankAccounts: row.bankAccounts,
    lines: lines.map((line) => ({
      lineNo: line.lineNo,
      itemCode: line.itemCode,
      description: line.description,
      quantityMilli: line.quantityMilli,
      unitPriceSen: line.unitPriceSen,
      lineTotalSen: line.lineTotalSen,
      poLineId: line.poLineId,
      poLineManual: line.poLineManual === 1,
    })),
    anomalies: anomalies.map((a) => ({
      code: a.code as Anomaly['code'],
      lineNo: a.lineNo,
      expected: a.expected,
      actual: a.actual,
      diffValue: a.diffValue,
      diffUnit: a.diffUnit,
    })),
    blockers: blockersOf(row),
    checks: stored?.checks ?? null,
    failureReason: row.failureReason,
    version: row.version,
    checksHash: row.checksHash,
    supplierId: row.supplierId,
    supplierManual: row.supplierManual,
    poId: row.poId,
    submittedBy: row.submittedBy,
    decidedBy: row.decidedBy,
    decisionReason: row.decisionReason,
    involvedUserIds: await involvedUsers(db, id),
  };
}
