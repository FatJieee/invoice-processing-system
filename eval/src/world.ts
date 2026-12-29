import {
  normalizeInvoiceNumber, normalizePoNumber, normalizeSupplierName,
  type Anomaly, type InvoiceData, type PoLine, type Reference,
} from '@ips/core';

export type Supplier = { id: number; name: string; aliases: string[]; accounts: string[] };
export type Order = {
  id: number;
  poNumber: string;
  supplierId: number;
  subtotalSen: number;
  approvedSen: number;
  lines: PoLine[];
};
/** What the system would already know when one invoice arrives. */
export type World = { suppliers: Supplier[]; orders: Order[]; usedNumbers: { supplierId: number; number: string }[] };

/** Matches by name, order number and invoice number the way the application does. */
export function referenceFor(data: InvoiceData, world: World): { data: InvoiceData; reference: Reference } {
  const name = data.supplierName ? normalizeSupplierName(data.supplierName) : '';
  const supplier =
    world.suppliers.find((s) => [s.name, ...s.aliases].some((known) => normalizeSupplierName(known) === name)) ?? null;
  const poNumber = data.poNumber ? normalizePoNumber(data.poNumber) : '';
  const order = world.orders.find((o) => normalizePoNumber(o.poNumber) === poNumber);
  const number = data.invoiceNumber ? normalizeInvoiceNumber(data.invoiceNumber) : null;
  return {
    data: { ...data, supplierId: supplier?.id ?? null },
    reference: {
      supplier: supplier && { id: supplier.id, bankAccounts: supplier.accounts },
      po: order
        ? {
            id: order.id,
            supplierId: order.supplierId,
            supplierName: world.suppliers.find((s) => s.id === order.supplierId)!.name,
            lines: order.lines,
            subtotalSen: order.subtotalSen,
            approvedSen: order.approvedSen,
          }
        : null,
      isDuplicate: world.usedNumbers.some(
        (used) => used.supplierId === supplier?.id && normalizeInvoiceNumber(used.number) === number,
      ),
    },
  };
}

/** Identifies a problem well enough to compare what was expected with what was found. */
export const problemKey = ({ code, lineNo, expected }: Anomaly): string =>
  `${code}:${lineNo ?? ''}:${code === 'MISSING_FIELD' ? expected : ''}`;
