import type { InvoiceEdit } from '@ips/core';
import { z } from 'zod';

export type { InvoiceEdit };

const typed = z.string().max(500).nullable();
const chosen = z.number().int().positive().nullable();

/** The shape of an edit; `parseEdit` in core reads the values. */
export const editSchema: z.ZodType<InvoiceEdit> = z.object({
  version: z.number().int().positive(),
  supplierId: chosen,
  supplierName: typed,
  invoiceNumber: typed,
  poNumber: typed,
  invoiceDate: typed,
  dueDate: typed,
  currency: z.string().max(10).nullable(),
  taxAmount: typed,
  totalAmount: typed,
  bankAccounts: z.array(z.string().max(100)).max(10),
  lines: z
    .array(z.object({ itemCode: typed, description: typed, quantity: typed, unitPrice: typed, lineTotal: typed, poLineId: chosen }))
    .max(200),
});
