import type { InvoiceEdit } from '@ips/core';
import { users, type Db } from '@ips/db';
import { eq } from 'drizzle-orm';
import { loadInvoice } from './invoice-data.js';
import type { TestUser } from './session.js';

export const userId = async (db: Db, user: TestUser) =>
  (await db.select().from(users).where(eq(users.email, `${user}@example.test`)))[0]!.id;

const money = (sen: number | null) =>
  sen === null ? '' : (sen / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
const date = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '');

/** The edit a person would send if they changed nothing. */
export async function editForm(db: Db, id: number): Promise<InvoiceEdit> {
  const invoice = await loadInvoice(db, id);
  return {
    version: invoice.version,
    supplierId: invoice.supplierManual ? invoice.supplierId : null,
    supplierName: invoice.supplierNameRaw,
    invoiceNumber: invoice.invoiceNumber,
    poNumber: invoice.poNumber,
    invoiceDate: date(invoice.invoiceDate),
    dueDate: date(invoice.dueDate),
    currency: invoice.currency,
    taxAmount: money(invoice.taxSen),
    totalAmount: money(invoice.totalSen),
    bankAccounts: invoice.bankAccounts,
    lines: invoice.lines.map((line) => ({
      itemCode: line.itemCode,
      description: line.description,
      quantity: line.quantityMilli === null ? '' : String(line.quantityMilli / 1000),
      unitPrice: money(line.unitPriceSen),
      lineTotal: money(line.lineTotalSen),
      poLineId: line.poLineManual ? line.poLineId : null,
    })),
  };
}
