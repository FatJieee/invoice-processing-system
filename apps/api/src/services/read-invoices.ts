import type { Anomaly, Blocker, CheckName, CheckResult } from '@ips/core';
import { invoiceAnomalies, invoiceLines, invoices, type Db } from '@ips/db';
import { displayNo, type InvoiceDetail, type InvoiceList, type InvoiceSummary } from '@ips/shared';
import { asc, count, desc, eq, inArray } from 'drizzle-orm';

const PAGE_SIZE = 20;

type Row = typeof invoices.$inferSelect;
type StoredChecks = { blockers: Blocker[]; checks: Record<CheckName, CheckResult> };

const summary = (row: Row, anomalyCount: number): InvoiceSummary => ({
  id: row.id,
  displayNo: displayNo(row.id),
  status: row.status,
  supplierName: row.supplierNameRaw,
  invoiceNumber: row.invoiceNumber,
  totalSen: row.totalSen,
  anomalyCount,
  createdAt: row.createdAt.toISOString(),
});

export async function listInvoices(db: Db, page: number): Promise<InvoiceList> {
  const rows = await db
    .select().from(invoices).orderBy(desc(invoices.id)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE);
  const counts = rows.length
    ? await db
        .select({ invoiceId: invoiceAnomalies.invoiceId, value: count() })
        .from(invoiceAnomalies)
        .where(inArray(invoiceAnomalies.invoiceId, rows.map((r) => r.id)))
        .groupBy(invoiceAnomalies.invoiceId)
    : [];
  const byInvoice = new Map(counts.map((c) => [c.invoiceId, c.value]));
  const [all] = await db.select({ value: count() }).from(invoices);
  return { items: rows.map((row) => summary(row, byInvoice.get(row.id) ?? 0)), total: all!.value };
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
    currency: row.currency,
    taxSen: row.taxSen,
    bankAccounts: row.bankAccounts,
    lines: lines.map((line) => ({
      lineNo: line.lineNo,
      itemCode: line.itemCode,
      description: line.description,
      quantityMilli: line.quantityMilli,
      unitPriceSen: line.unitPriceSen,
      lineTotalSen: line.lineTotalSen,
    })),
    anomalies: anomalies.map((a) => ({
      code: a.code as Anomaly['code'],
      lineNo: a.lineNo,
      expected: a.expected,
      actual: a.actual,
      diffValue: a.diffValue,
      diffUnit: a.diffUnit,
    })),
    blockers: stored?.blockers ?? [],
    checks: stored?.checks ?? null,
    failureReason: row.failureReason,
  };
}
