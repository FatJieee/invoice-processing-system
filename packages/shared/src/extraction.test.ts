import { describe, expect, test } from 'vitest';
import { parseExtraction } from './extraction.js';

const base = {
  supplierName: ' Acme Office Supplies Sdn Bhd ', invoiceNumber: 'INV-1001', poNumber: 'PO-2026-0001',
  invoiceDate: '03/04/2026', dueDate: '3 May 2026', currency: 'RM', taxAmount: 'RM 183.00',
  totalAmount: '3,233.00', bankAccounts: ['5123 4567 8901'],
  lines: [{ itemCode: 'PAP-A4', description: 'A4 Paper', quantity: '100', unitPrice: '12.50', lineTotal: '1,250.00' }],
  isInvoice: true, containsMultipleInvoices: false,
};
const parse = (change: Record<string, unknown> = {}) => parseExtraction(JSON.stringify({ ...base, ...change }));
const data = (change: Record<string, unknown> = {}) => {
  const result = parse(change);
  if (!result.ok) throw new Error(result.error);
  return result.data;
};

test('turns printed strings into sen, thousandths and ISO dates', () => {
  expect(data()).toEqual({
    supplierName: 'Acme Office Supplies Sdn Bhd', supplierId: null, invoiceNumber: 'INV-1001',
    poNumber: 'PO-2026-0001', invoiceDate: '2026-04-03', dueDate: '2026-05-03', currency: 'MYR',
    taxSen: 18_300, totalSen: 323_300, bankAccounts: ['5123 4567 8901'],
    lines: [{ lineNo: 1, itemCode: 'PAP-A4', description: 'A4 Paper', quantityMilli: 100_000,
      unitPriceSen: 1250, lineTotalSen: 125_000, poLineId: null }],
  });
});

test('accepts a code fence and ignores extra fields', () => {
  const fenced = '```json\n' + JSON.stringify({ ...base, note: 'hello' }) + '\n```';
  expect(parseExtraction(fenced).ok).toBe(true);
});

test('treats missing and empty values as null', () => {
  const rest: Record<string, unknown> = { ...base };
  delete rest.dueDate;
  const result = parseExtraction(JSON.stringify({ ...rest, poNumber: '  ' }));
  expect(result.ok && result.data.dueDate).toBeNull();
  expect(result.ok && result.data.poNumber).toBeNull();
});

test('accepts JSON numbers where a string was asked for', () => {
  expect(data({ totalAmount: 3233 }).totalSen).toBe(323_300);
});

describe('currency', () => {
  test('a foreign symbol on an amount wins over an absent or ringgit currency', () => {
    expect(data({ currency: null, totalAmount: 'US$ 100.00' }).currency).toBe('USD');
    expect(data({ currency: 'RM', totalAmount: 'US$ 100.00' }).currency).toBe('USD');
  });
  test('keeps a foreign currency code', () => {
    expect(data({ currency: 'sgd', taxAmount: '1', totalAmount: '2' }).currency).toBe('SGD');
    expect(data({ currency: '$', taxAmount: '1', totalAmount: '2' }).currency).toBe('USD');
  });
  test('stays null when nothing states one', () => {
    expect(data({ currency: null, taxAmount: '1', totalAmount: '2' }).currency).toBeNull();
  });
});

test.each([
  ['blank content', '   '],
  ['text that is not JSON', 'I could not read this'],
  ['a JSON array', '[]'],
  ['no lines field', JSON.stringify({ ...base, lines: undefined })],
  ['an amount with three decimals', JSON.stringify({ ...base, totalAmount: '12.345' })],
  ['an impossible date', JSON.stringify({ ...base, invoiceDate: '31/02/2026' })],
  ['too many lines', JSON.stringify({ ...base, lines: Array.from({ length: 201 }, () => base.lines[0]) })],
])('rejects %s', (_name, content) => {
  expect(parseExtraction(content).ok).toBe(false);
});

test('passes on the two document flags', () => {
  const result = parse({ isInvoice: false, containsMultipleInvoices: true });
  expect(result).toMatchObject({ ok: true, isInvoice: false, multiple: true });
});

test('drops NUL characters, which PostgreSQL cannot store', () => {
  expect(data({ invoiceNumber: 'INV\u0000-1' }).invoiceNumber).toBe('INV-1');
});

test.each(['-', 'Nil', 'N/A', '—'])('tax printed as %j means no tax figure, not a failed reading', (taxAmount) => {
  expect(data({ taxAmount }).taxSen).toBeNull();
});

test.each(['Malaysian Ringgit', 'Ringgit Malaysia (RM)', 'RM.', 'Malaysia Ringgit (MYR)'])('currency %j is ringgit', (currency) => {
  expect(data({ currency }).currency).toBe('MYR');
});
