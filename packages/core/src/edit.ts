import { parseAmount, parseDate, parseQuantityMilli } from './parse.js';
import type { InvoiceData } from './types.js';

/** A whole invoice as a person typed it. */
export type InvoiceEdit = {
  version: number;
  /** A supplier picked by hand; null matches the printed name. */
  supplierId: number | null;
  supplierName: string | null;
  invoiceNumber: string | null;
  poNumber: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  currency: string | null;
  taxAmount: string | null;
  totalAmount: string | null;
  bankAccounts: string[];
  lines: {
    itemCode: string | null;
    description: string | null;
    quantity: string | null;
    unitPrice: string | null;
    lineTotal: string | null;
    /** A PO line picked by hand; null matches by code or description. */
    poLineId: number | null;
  }[];
};

const text = (value: string | null) => value?.replaceAll('\u0000', '').trim() || null;

export function parseEdit(edit: InvoiceEdit): { ok: true; data: InvoiceData } | { ok: false; field: string } {
  let badField: string | null = null;
  const convert = <T>(field: string, value: string | null, parse: (input: string) => T | null): T | null => {
    const input = text(value);
    if (input === null) return null;
    const parsed = parse(input);
    if (parsed === null) badField ??= field;
    return parsed;
  };

  const stated = text(edit.currency)?.toUpperCase() ?? null;
  const currency = stated === 'RM' ? 'MYR' : stated;
  // A symbol typed beside an amount must agree with the currency field.
  const money = (field: string, value: string | null) =>
    convert(field, value, (input) => {
      const amount = parseAmount(input);
      return amount && (amount.currency === null || amount.currency === (currency ?? 'MYR')) ? amount.sen : null;
    });

  const data: InvoiceData = {
    supplierName: text(edit.supplierName),
    supplierId: edit.supplierId,
    invoiceNumber: text(edit.invoiceNumber),
    poNumber: text(edit.poNumber),
    invoiceDate: convert('invoiceDate', edit.invoiceDate, parseDate),
    dueDate: convert('dueDate', edit.dueDate, parseDate),
    currency,
    taxSen: money('taxAmount', edit.taxAmount),
    totalSen: money('totalAmount', edit.totalAmount),
    bankAccounts: edit.bankAccounts.map(text).filter((account): account is string => account !== null),
    lines: edit.lines.map((line, index) => ({
      lineNo: index + 1,
      itemCode: text(line.itemCode),
      description: text(line.description),
      quantityMilli: convert(`lines.${index}.quantity`, line.quantity, parseQuantityMilli),
      unitPriceSen: money(`lines.${index}.unitPrice`, line.unitPrice),
      lineTotalSen: money(`lines.${index}.lineTotal`, line.lineTotal),
      poLineId: line.poLineId,
    })),
  };
  return badField === null ? { ok: true, data } : { ok: false, field: badField };
}
