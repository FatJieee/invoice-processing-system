import { auditLogs, invoiceAnomalies, invoiceLines, invoices, users, type Db } from '@ips/db';
import { asc, eq } from 'drizzle-orm';

/** An invoice as extraction would leave it, matching seed PO-2026-0001 exactly. */
export async function insertExtracted(
  db: Db,
  change: Partial<typeof invoices.$inferInsert> = {},
): Promise<number> {
  const [row] = await db
    .insert(invoices)
    .values({
      status: 'extracting', source: 'web', originalFilename: 'a.pdf', fileKey: 'pdf/x.pdf',
      fileSha256: 'x', fileSize: 1,
      supplierNameRaw: 'Acme Office Supplies', invoiceNumber: 'INV-1001', invoiceNumberNormalized: 'inv-1001',
      poNumber: 'po-2026-0001 ', invoiceDate: '2026-04-03', dueDate: '2026-05-03', currency: 'MYR',
      taxSen: 18_300, totalSen: 323_300, bankAccounts: ['5123-4567-8901'],
      ...change,
    })
    .returning({ id: invoices.id });
  await db.insert(invoiceLines).values([
    { invoiceId: row!.id, lineNo: 1, itemCode: 'PAP-A4', description: 'A4 Paper', quantityMilli: 100_000, unitPriceSen: 1250, lineTotalSen: 125_000 },
    { invoiceId: row!.id, lineNo: 2, itemCode: 'TON-BK', description: 'Toner', quantityMilli: 10_000, unitPriceSen: 18_000, lineTotalSen: 180_000 },
  ]);
  return row!.id;
}

export async function loadInvoice(db: Db, id: number) {
  const [invoice] = await db.select().from(invoices).where(eq(invoices.id, id));
  const anomalies = await db
    .select().from(invoiceAnomalies).where(eq(invoiceAnomalies.invoiceId, id)).orderBy(asc(invoiceAnomalies.id));
  const lines = await db
    .select().from(invoiceLines).where(eq(invoiceLines.invoiceId, id)).orderBy(asc(invoiceLines.lineNo));
  return { ...invoice!, anomalies, lines, codes: anomalies.map((a) => a.code) };
}

/** Two users, for the columns an approval needs. */
export async function insertDeciders(db: Db): Promise<{ submittedBy: number; decidedBy: number }> {
  const rows = await db
    .insert(users)
    .values([
      { email: 'submitter@example.test', name: 'S', role: 'processor', passwordHash: 'x' },
      { email: 'decider@example.test', name: 'D', role: 'manager', passwordHash: 'x' },
    ])
    .returning({ id: users.id });
  return { submittedBy: rows[0]!.id, decidedBy: rows[1]!.id };
}

export const auditOf = (db: Db, invoiceId: number) =>
  db.select().from(auditLogs).where(eq(auditLogs.invoiceId, invoiceId)).orderBy(asc(auditLogs.id));
