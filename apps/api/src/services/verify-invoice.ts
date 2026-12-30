import { createHash } from 'node:crypto';
import { normalizeAccount, normalizePoNumber, normalizeSupplierName, verify, type Blocker, type InvoiceData, type Reference } from '@ips/core';
import {
  goodsReceiptLines, goodsReceipts, invoiceAnomalies, invoiceLines, invoices, poLines, purchaseOrders,
  supplierAliases, supplierBankAccounts, suppliers, type Db,
} from '@ips/db';
import { and, asc, eq, lt, ne, notInArray, or, sum } from 'drizzle-orm';
import { writeAudit } from './audit.js';
import { ConflictError, lockInvoices, type Identity, type InvoiceRow } from './locks.js';

/** Decided and discarded invoices are records: they are never checked or changed again. */
const FINAL = new Set(['approved', 'rejected', 'discarded']);

export async function findSupplierId(tx: Db, name: string | null): Promise<number | null> {
  const normalized = name ? normalizeSupplierName(name) : '';
  if (!normalized) return null;
  const [byName] = await tx.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.nameNormalized, normalized));
  if (byName) return byName.id;
  const [byAlias] = await tx
    .select({ id: supplierAliases.supplierId }).from(supplierAliases).where(eq(supplierAliases.aliasNormalized, normalized));
  return byAlias?.id ?? null;
}

/** A purchase order as ordered, without what has happened to it since. */
export async function loadPo(tx: Db, poNumber: string | null) {
  if (!poNumber) return null;
  const [po] = await tx
    .select({
      id: purchaseOrders.id, supplierId: purchaseOrders.supplierId, supplierName: suppliers.name,
      subtotalSen: purchaseOrders.subtotalSen,
    })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(eq(purchaseOrders.poNumber, normalizePoNumber(poNumber)));
  if (!po) return null;
  const lines = await tx.select().from(poLines).where(eq(poLines.poId, po.id)).orderBy(asc(poLines.lineNo));
  return { ...po, lines };
}

/** Adds what has arrived and what other invoices have already been approved to bill. */
async function withTotals(
  tx: Db,
  po: Awaited<ReturnType<typeof loadPo>>,
  invoiceId: number,
): Promise<Reference['po']> {
  if (!po) return null;
  const received = await tx
    .select({ poLineId: goodsReceiptLines.poLineId, total: sum(goodsReceiptLines.quantityMilli) })
    .from(goodsReceiptLines)
    .innerJoin(goodsReceipts, eq(goodsReceipts.id, goodsReceiptLines.receiptId))
    .where(eq(goodsReceipts.poId, po.id))
    .groupBy(goodsReceiptLines.poLineId);
  const approved = await tx
    .select({
      poLineId: invoiceLines.poLineId,
      quantity: sum(invoiceLines.quantityMilli),
      amount: sum(invoiceLines.lineTotalSen),
    })
    .from(invoiceLines)
    .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
    .where(and(eq(invoices.poId, po.id), eq(invoices.status, 'approved'), ne(invoices.id, invoiceId)))
    .groupBy(invoiceLines.poLineId);
  // Sums of bigint columns come back as text.
  const arrived = new Map(received.map((row) => [row.poLineId, Number(row.total)]));
  const billed = new Map(approved.map((row) => [row.poLineId, Number(row.quantity)]));
  return {
    ...po,
    approvedSen: approved.reduce((total, row) => total + Number(row.amount), 0),
    lines: po.lines.map((line) => ({
      ...line,
      receivedMilli: arrived.get(line.id) ?? 0,
      approvedMilli: billed.get(line.id) ?? 0,
    })),
  };
}

/** The identity an invoice will have once checked: a hand-picked supplier wins over the printed name. */
export async function resolveIdentity(
  tx: Db,
  invoice: Pick<InvoiceRow, 'supplierManual' | 'supplierId' | 'supplierNameRaw' | 'invoiceNumberNormalized'>,
): Promise<Identity | null> {
  const supplierId = invoice.supplierManual ? invoice.supplierId : await findSupplierId(tx, invoice.supplierNameRaw);
  const number = invoice.invoiceNumberNormalized;
  return supplierId !== null && number ? { supplierId, number } : null;
}

export const storedIdentity = (invoice: InvoiceRow): Identity | null =>
  invoice.supplierId !== null && invoice.invoiceNumberNormalized
    ? { supplierId: invoice.supplierId, number: invoice.invoiceNumberNormalized }
    : null;

async function isDuplicate(tx: Db, invoice: InvoiceRow, supplierId: number): Promise<boolean> {
  const [other] = await tx
    .select({ id: invoices.id })
    .from(invoices)
    .where(
      and(
        eq(invoices.supplierId, supplierId),
        eq(invoices.invoiceNumberNormalized, invoice.invoiceNumberNormalized!),
        ne(invoices.id, invoice.id),
        notInArray(invoices.status, ['rejected', 'discarded']),
        or(lt(invoices.id, invoice.id), eq(invoices.status, 'approved')),
      ),
    )
    .limit(1);
  return other !== undefined;
}

/** Why an invoice cannot be submitted: from the checks, and whether anyone has looked at a failed extraction. */
export function blockersOf(invoice: Pick<InvoiceRow, 'checks' | 'failureReason'>): Blocker[] {
  const stored = (invoice.checks as { blockers: Blocker[] } | null)?.blockers ?? [];
  return invoice.failureReason ? [...stored, 'NOT_REVIEWED'] : stored;
}

/** The accounts on the invoice now and those read from its PDF, each once. */
function accountsToCheck({ bankAccounts, bankAccountsRead }: InvoiceRow): string[] {
  const byNumber = new Map([...bankAccountsRead, ...bankAccounts].map((account) => [normalizeAccount(account), account]));
  return [...byNumber.values()];
}

/** Checks one invoice whose row is already locked, and stores the result. */
async function checkOne(tx: Db, invoice: InvoiceRow): Promise<InvoiceRow> {
  if (FINAL.has(invoice.status)) return invoice;
  const invoiceId = invoice.id;
  const lines = await tx
    .select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId)).orderBy(asc(invoiceLines.lineNo));

  const supplierId = invoice.supplierManual ? invoice.supplierId : await findSupplierId(tx, invoice.supplierNameRaw);
  let supplier: Reference['supplier'] = null;
  let duplicate = false;
  if (supplierId !== null) {
    const accounts = await tx
      .select().from(supplierBankAccounts).where(eq(supplierBankAccounts.supplierId, supplierId));
    supplier = { id: supplierId, bankAccounts: accounts.map((a) => a.accountNormalized) };
    if (invoice.invoiceNumberNormalized) duplicate = await isDuplicate(tx, invoice, supplierId);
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
    bankAccounts: accountsToCheck(invoice),
    lines: lines.map((line) => ({ ...line, poLineId: line.poLineManual ? line.poLineId : null })),
  };
  const result = verify(data, { supplier, po: await withTotals(tx, po, invoiceId), isDuplicate: duplicate });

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
  const checksHash = createHash('sha256').update(JSON.stringify({ ...checks, anomalies: result.anomalies })).digest('hex');
  const poId = po?.id ?? null;
  // The version guards people's edits, so it only moves when something they see has changed.
  const changed =
    status !== invoice.status || supplierId !== invoice.supplierId || poId !== invoice.poId || checksHash !== invoice.checksHash;
  if (!changed) return invoice;
  const [updated] = await tx
    .update(invoices)
    .set({ supplierId, poId, status, checks, checksHash, version: invoice.version + 1, updatedAt: new Date() })
    .where(eq(invoices.id, invoiceId))
    .returning();
  return updated!;
}

/**
 * Runs the checks and stores the result, then re-checks every other open invoice with the
 * same identity, now or before the change, so that duplicate flags follow the data.
 * `samePo` also re-checks the open invoices on its purchase order, for when what has been
 * billed against that order changes.
 * Must be called inside a transaction. A caller that changes identity fields takes
 * `lockInvoices` first and passes the identity the invoice had.
 */
export async function verifyAndStore(
  tx: Db,
  invoiceId: number,
  options: { previous?: Identity | null; samePo?: boolean } = {},
): Promise<InvoiceRow['status']> {
  const [seen] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!seen) throw new Error(`Invoice ${invoiceId} not found`);
  const po = await loadPo(tx, seen.poNumber);
  const rows = await lockInvoices(tx, {
    invoiceId,
    identities: [await resolveIdentity(tx, seen), storedIdentity(seen), options.previous ?? null],
    poIds: [po?.id, seen.poId],
    openOnPo: options.samePo ? po?.id : null,
  });
  const target = rows.find((row) => row.id === invoiceId)!;
  if (
    target.supplierNameRaw !== seen.supplierNameRaw ||
    target.invoiceNumberNormalized !== seen.invoiceNumberNormalized ||
    target.supplierId !== seen.supplierId
  ) {
    throw new ConflictError(`Invoice ${invoiceId} changed while being locked`);
  }

  const checked = await checkOne(tx, target);
  for (const other of rows) {
    if (other.id === invoiceId) continue;
    const after = await checkOne(tx, other);
    if (after.status !== other.status) {
      await writeAudit(tx, {
        invoiceId: other.id, actorId: null, action: 'rechecked',
        before: { status: other.status }, after: { status: after.status },
      });
    }
  }
  return checked.status;
}
