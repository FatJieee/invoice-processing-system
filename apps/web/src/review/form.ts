import type { InvoiceDetail, InvoiceEdit, SessionUser, SupplierOption } from '@ips/shared';
import { formatDate, formatQty } from '../format.js';

/** Grouped figures without a currency symbol; the server reads them back exactly. */
function money(sen: number | null): string {
  if (sen === null) return '';
  const value = Math.abs(sen);
  return `${sen < 0 ? '-' : ''}${Math.trunc(value / 100).toLocaleString('en-US')}.${String(value % 100).padStart(2, '0')}`;
}
const date = (iso: string | null) => (iso ? formatDate(iso) : '');

export function toForm(invoice: InvoiceDetail): InvoiceEdit {
  return {
    version: invoice.version,
    supplierId: invoice.supplierManual ? invoice.supplierId : null,
    supplierName: invoice.supplierName ?? '',
    invoiceNumber: invoice.invoiceNumber ?? '',
    poNumber: invoice.poNumber ?? '',
    invoiceDate: date(invoice.invoiceDate),
    dueDate: date(invoice.dueDate),
    currency: invoice.currency ?? '',
    taxAmount: money(invoice.taxSen),
    totalAmount: money(invoice.totalSen),
    bankAccounts: invoice.bankAccounts,
    lines: invoice.lines.map((line) => ({
      itemCode: line.itemCode ?? '',
      description: line.description ?? '',
      quantity: line.quantityMilli === null ? '' : formatQty(line.quantityMilli),
      unitPrice: money(line.unitPriceSen),
      lineTotal: money(line.lineTotalSen),
      poLineId: line.poLineManual ? line.poLineId : null,
    })),
  };
}

/** What the buttons offer. The server decides again when one is pressed. */
export function allowedActions(invoice: InvoiceDetail, user: SessionUser) {
  const open = invoice.status === 'ready' || invoice.status === 'needs_review';
  const pending = invoice.status === 'pending_approval';
  const manager = user.role === 'manager';
  return {
    edit: open,
    submit: open && invoice.blockers.length === 0,
    withdraw: pending && (!manager || invoice.submittedBy === user.id),
    approve: pending && manager && !invoice.involvedUserIds.includes(user.id),
    reject: pending && manager,
    discard: open,
  };
}

/** Saving also says "a person has looked", which a failed extraction needs even with nothing to change. */
export const canSave = (invoice: InvoiceDetail, changed: boolean): boolean =>
  changed || invoice.blockers.includes('NOT_REVIEWED');

/** The printed name, and the supplier a person picked for it, which decides which bank account is expected. */
export function supplierLabel(invoice: InvoiceDetail, suppliers: SupplierOption[]): string {
  const printed = invoice.supplierName ?? '—';
  if (!invoice.supplierManual) return printed;
  const chosen = suppliers.find((supplier) => supplier.id === invoice.supplierId)?.name ?? 'another supplier';
  return `${printed} (matched by hand to ${chosen})`;
}
