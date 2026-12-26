import { expect, test } from 'vitest';
import { parseEdit, type InvoiceEdit } from './edit.js';

const edit = (change: Partial<InvoiceEdit> = {}): InvoiceEdit => ({
  version: 1, supplierId: null, supplierName: ' Acme ', invoiceNumber: 'INV-1', poNumber: 'PO-1',
  invoiceDate: '03/04/2026', dueDate: '', currency: 'rm', taxAmount: '0.00', totalAmount: '1,234.50',
  bankAccounts: ['123', ' '],
  lines: [{ itemCode: 'A', description: '', quantity: '2.5', unitPrice: '1,234.50', lineTotal: 'RM 3,086.25', poLineId: null }],
  ...change,
});

const line = (change: Partial<InvoiceEdit['lines'][number]>) => ({ lines: [{ ...edit().lines[0]!, ...change }] });

test('reads typed values the same way as printed ones', () => {
  expect(parseEdit(edit())).toMatchObject({
    ok: true,
    data: {
      supplierName: 'Acme', invoiceDate: '2026-04-03', dueDate: null, currency: 'MYR', taxSen: 0, totalSen: 123_450,
      bankAccounts: ['123'],
      lines: [{ lineNo: 1, description: null, quantityMilli: 2500, unitPriceSen: 123_450, lineTotalSen: 308_625 }],
    },
  });
});

test.each<[string, Partial<InvoiceEdit>]>([
  ['totalAmount', { totalAmount: '12.345' }],
  ['taxAmount', { taxAmount: 'abc' }],
  ['totalAmount', { totalAmount: 'US$ 5.00' }],
  ['invoiceDate', { invoiceDate: '31/02/2026' }],
  ['lines.0.unitPrice', line({ unitPrice: '12.345' })],
  ['lines.0.quantity', line({ quantity: 'two' })],
])('names the field it cannot read: %s', (field, change) => {
  expect(parseEdit(edit(change))).toEqual({ ok: false, field });
});

test('accepts the symbol of the stated foreign currency', () => {
  const change = { currency: 'USD', totalAmount: 'US$ 5.00', ...line({ lineTotal: '1.00' }) };
  expect(parseEdit(edit(change))).toMatchObject({ ok: true, data: { currency: 'USD', totalSen: 500 } });
});
