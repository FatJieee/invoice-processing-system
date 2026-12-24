import { createHash } from 'node:crypto';
import { normalizePoNumber, normalizeSupplierName, verify, type InvoiceData, type Reference } from '@ips/core';
import {
  invoiceAnomalies, invoiceLines, invoices, poLines, purchaseOrders,
  supplierAliases, supplierBankAccounts, suppliers, type Db,
} from '@ips/db';
import { and, asc, eq, gt, inArray, lt, ne, or, sql } from 'drizzle-orm';

type InvoiceRow = typeof invoices.$inferSelect;

async function findSupplierId(tx: Db, name: string | null): Promise<number | null> {
  const normalized = name ? normalizeSupplierName(name) : '';
  if (!normalized) return null;
  const [byName] = await tx.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.nameNormalized, normalized));
  if (byName) return byName.id;
  const [byAlias] = await tx
    .select({ id: supplierAliases.supplierId }).from(supplierAliases).where(eq(supplierAliases.aliasNormalized, normalized));
  return byAlias?.id ?? null;
}

async function loadPo(tx: Db, poNumber: string | null): Promise<Reference['po']> {
  if (!poNumber) return null;
  const [po] = await tx
    .select({ id: purchaseOrders.id, supplierId: purchaseOrders.supplierId, supplierName: suppliers.name })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(eq(purchaseOrders.poNumber, normalizePoNumber(poNumber)));
  if (!po) return null;
  const lines = await tx.select().from(poLines).where(eq(poLines.poId, po.id)).orderBy(asc(poLines.lineNo));
  return { ...po, lines };
}

/** Serialises everything about one supplier's invoice number until the transaction ends. */
async function lockIdentity(tx: Db, supplierId: number, number: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${supplierId}:${number}`}, 0))`);
}

async function isDuplicate(tx: Db, invoice: InvoiceRow, supplierId: number): Promise<boolean> {
  const [other] = await tx
    .select({ id: invoices.id })
    .from(invoices)
    .where(
      and(
        eq(invoices.supplierId, supplierId),
        eq(invoices.invoiceNumberNormalized, invoice.invoiceNumberNormalized!),
        ne(invoices.id, invoice.id),
        ne(invoices.status, 'rejected'),
        or(lt(invoices.id, invoice.id), eq(invoices.status, 'approved')),
      ),
    )
    .limit(1);
  return other !== undefined;
}

async function checkOne(tx: Db, invoiceId: number): Promise<InvoiceRow> {
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).for('update');
  if (!invoice) throw new Error(`Invoice ${invoiceId} not found`);
  const lines = await tx
    .select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId)).orderBy(asc(invoiceLines.lineNo));

  const supplierId = invoice.supplierId ?? (await findSupplierId(tx, invoice.supplierNameRaw));
  let supplier: Reference['supplier'] = null;
  let duplicate = false;
  if (supplierId !== null) {
    const accounts = await tx
      .select().from(supplierBankAccounts).where(eq(supplierBankAccounts.supplierId, supplierId));
    supplier = { id: supplierId, bankAccounts: accounts.map((a) => a.accountNormalized) };
    if (invoice.invoiceNumberNormalized) {
      await lockIdentity(tx, supplierId, invoice.invoiceNumberNormalized);
      duplicate = await isDuplicate(tx, invoice, supplierId);
    }
  }
  const po = await loadPo(tx, invoice.poNumber);

  const data: InvoiceData = {
    supplierName: invoice.supplierNameRaw,
    supplierId,
    invoiceNumber: invoice.invoiceNumber,
    poNumber: invoice.poNumber,
    invoiceDate: invoice.invoiceDate,
    dueDate: invoice.dueDate,
    currency: invoice.currency,
    taxSen: invoice.taxSen,
    totalSen: invoice.totalSen,
    bankAccounts: invoice.bankAccounts,
    lines: lines.map((line) => ({ ...line, poLineId: line.poLineManual ? line.poLineId : null })),
  };
  const result = verify(data, { supplier, po, isDuplicate: duplicate });

  await tx.delete(invoiceAnomalies).where(eq(invoiceAnomalies.invoiceId, invoiceId));
  if (result.anomalies.length > 0) {
    await tx.insert(invoiceAnomalies).values(result.anomalies.map((anomaly) => ({ ...anomaly, invoiceId })));
  }
  for (const line of lines) {
    await tx.update(invoiceLines).set({ poLineId: result.poLineIds[line.lineNo] ?? null }).where(eq(invoiceLines.id, line.id));
  }

  // A submitted invoice keeps its status; one that failed extraction stays in review.
  const status =
    invoice.status === 'pending_approval' ? invoice.status : invoice.failureReason ? 'needs_review' : result.status;
  const checks = { blockers: result.blockers, checks: result.checks };
  const [updated] = await tx
    .update(invoices)
    .set({
      supplierId,
      poId: po?.id ?? null,
      status,
      checks,
      checksHash: createHash('sha256').update(JSON.stringify({ ...checks, anomalies: result.anomalies })).digest('hex'),
      version: invoice.version + 1,
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, invoiceId))
    .returning();
  return updated!;
}

/**
 * Runs the checks and stores the result, then re-checks later invoices with the same number,
 * so that the later upload is the one flagged whatever order extraction finished in.
 * Must be called inside a transaction.
 */
export async function verifyAndStore(tx: Db, invoiceId: number): Promise<'ready' | 'needs_review'> {
  const invoice = await checkOne(tx, invoiceId);

  if (invoice.supplierId !== null && invoice.invoiceNumberNormalized) {
    const later = await tx
      .select({ id: invoices.id })
      .from(invoices)
      .where(
        and(
          eq(invoices.supplierId, invoice.supplierId),
          eq(invoices.invoiceNumberNormalized, invoice.invoiceNumberNormalized),
          gt(invoices.id, invoice.id),
          inArray(invoices.status, ['ready', 'needs_review', 'pending_approval']),
        ),
      )
      .orderBy(asc(invoices.id));
    for (const { id } of later) await checkOne(tx, id);
  }
  return invoice.status as 'ready' | 'needs_review';
}
