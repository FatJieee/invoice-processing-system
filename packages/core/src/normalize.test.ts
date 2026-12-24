import { expect, test } from 'vitest';
import { normalizeAccount, normalizeInvoiceNumber, normalizePoNumber, normalizeSupplierName } from './normalize.js';

test('supplier names ignore case, punctuation and spacing', () => {
  expect(normalizeSupplierName('  ACME Office Supplies, Sdn. Bhd. ')).toBe('acme office supplies sdn bhd');
});

test('invoice numbers ignore only case and surrounding spaces', () => {
  expect(normalizeInvoiceNumber(' Inv-001 ')).toBe('inv-001');
});

test('PO numbers ignore case and all spaces', () => {
  expect(normalizePoNumber('po-2026-0001 ')).toBe('PO-2026-0001');
  expect(normalizePoNumber('PO - 2026 - 0001')).toBe('PO-2026-0001');
});

test('bank accounts ignore spaces and hyphens', () => {
  expect(normalizeAccount('5123-4567 8901')).toBe('512345678901');
});
