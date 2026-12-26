import { normalizeInvoiceNumber, parseEdit, type InvoiceData, type InvoiceEdit } from '@ips/core';
import { invoiceLines, invoices, suppliers, type Db } from '@ips/db';
import { asc, eq } from 'drizzle-orm';
import { writeAudit } from './audit.js';
import { ActionError } from './errors.js';
import { lockInvoices, type InvoiceRow } from './locks.js';
import { findSupplierId, loadPo, storedIdentity, verifyAndStore } from './verify-invoice.js';

const invalid = (field: string) => new ActionError(400, 'invalid_field', { field });

function checkEditable(invoice: InvoiceRow | undefined, version: number): asserts invoice is InvoiceRow {
  if (!invoice) throw new ActionError(404, 'not_found');
  if (invoice.status !== 'ready' && invoice.status !== 'needs_review') throw new ActionError(409, 'status_changed');
  if (invoice.version !== version) throw new ActionError(409, 'version_conflict');
}

/** What the audit log keeps of an invoice before and after a change. */
async function snapshot(tx: Db, id: number) {
  const [row] = await tx.select().from(invoices).where(eq(invoices.id, id));
  const lines = await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, id)).orderBy(asc(invoiceLines.lineNo));
  const invoice = row!;
  return {
    status: invoice.status,
    supplierName: invoice.supplierNameRaw,
    supplierId: invoice.supplierId,
    invoiceNumber: invoice.invoiceNumber,
    poNumber: invoice.poNumber,
    invoiceDate: invoice.invoiceDate,
    dueDate: invoice.dueDate,
    currency: invoice.currency,
    taxSen: invoice.taxSen,
    totalSen: invoice.totalSen,
    bankAccounts: invoice.bankAccounts,
    lines: lines.map((line) => ({
      lineNo: line.lineNo, itemCode: line.itemCode, description: line.description, quantityMilli: line.quantityMilli,
      unitPriceSen: line.unitPriceSen, lineTotalSen: line.lineTotalSen, poLineId: line.poLineId,
    })),
  };
}

async function store(tx: Db, id: number, data: InvoiceData, supplierId: number | null): Promise<void> {
  const [seen] = await tx.select().from(invoices).where(eq(invoices.id, id));
  await tx
    .update(invoices)
    .set({
      supplierNameRaw: data.supplierName,
      supplierId,
      supplierManual: data.supplierId !== null,
      invoiceNumber: data.invoiceNumber,
      invoiceNumberNormalized: data.invoiceNumber ? normalizeInvoiceNumber(data.invoiceNumber) : null,
      poNumber: data.poNumber,
      invoiceDate: data.invoiceDate,
      dueDate: data.dueDate,
      currency: data.currency,
      taxSen: data.taxSen,
      totalSen: data.totalSen,
      bankAccounts: data.bankAccounts,
      // A person has now looked at it.
      failureReason: null,
      version: seen!.version + 1,
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, id));
  await tx.delete(invoiceLines).where(eq(invoiceLines.invoiceId, id));
  if (data.lines.length > 0) {
    await tx.insert(invoiceLines).values(
      data.lines.map((line) => ({ ...line, invoiceId: id, poLineManual: line.poLineId === null ? 0 : 1 })),
    );
  }
}

export async function editInvoice(db: Db, id: number, edit: InvoiceEdit, actorId: number): Promise<void> {
  const parsed = parseEdit(edit);
  if (!parsed.ok) throw invalid(parsed.field);
  const { data } = parsed;

  await db.transaction(async (tx) => {
    const [seen] = await tx.select().from(invoices).where(eq(invoices.id, id));
    checkEditable(seen, edit.version);
    if (data.supplierId !== null) {
      const [known] = await tx.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, data.supplierId));
      if (!known) throw invalid('supplierId');
    }
    const supplierId = data.supplierId ?? (await findSupplierId(tx, data.supplierName));
    const number = data.invoiceNumber ? normalizeInvoiceNumber(data.invoiceNumber) : null;
    const po = await loadPo(tx, data.poNumber);
    const previous = storedIdentity(seen);

    const rows = await lockInvoices(tx, {
      invoiceId: id,
      identities: [supplierId !== null && number ? { supplierId, number } : null, previous],
      poIds: [po?.id, seen.poId],
    });
    checkEditable(rows.find((row) => row.id === id), edit.version);
    data.lines.forEach((line, index) => {
      if (line.poLineId !== null && !po?.lines.some((poLine) => poLine.id === line.poLineId)) {
        throw invalid(`lines.${index}.poLineId`);
      }
    });

    const before = await snapshot(tx, id);
    await store(tx, id, data, supplierId);
    await verifyAndStore(tx, id, { previous });
    await writeAudit(tx, { invoiceId: id, actorId, action: 'edit', before, after: await snapshot(tx, id) });
  });
}
