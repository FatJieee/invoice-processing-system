import { describe, expect, test } from 'vitest';
import type { InvoiceData, InvoiceLine, Reference } from './types.js';
import { verify } from './verify.js';

const paper: InvoiceLine = {
  lineNo: 1, itemCode: 'PAP-A4', description: 'A4 Paper 80gsm (Ream)',
  quantityMilli: 100_000, unitPriceSen: 1250, lineTotalSen: 125_000, poLineId: null,
};
const toner: InvoiceLine = {
  lineNo: 2, itemCode: 'TON-BK', description: 'Black Toner Cartridge',
  quantityMilli: 10_000, unitPriceSen: 18_000, lineTotalSen: 180_000, poLineId: null,
};

const goodInvoice: InvoiceData = {
  supplierName: 'Acme Office Supplies Sdn Bhd', supplierId: 1,
  invoiceNumber: 'INV-1001', poNumber: 'PO-2026-0001',
  invoiceDate: '2026-04-03', dueDate: '2026-05-03',
  currency: 'MYR', taxSen: 18_300, totalSen: 323_300,
  bankAccounts: ['5123 4567 8901'],
  lines: [paper, toner],
};

const goodRef: Reference = {
  supplier: { id: 1, bankAccounts: ['512345678901'] },
  po: {
    id: 10, supplierId: 1, supplierName: 'Acme Office Supplies Sdn Bhd',
    lines: [
      { id: 101, itemCode: 'PAP-A4', description: 'A4 Paper 80gsm (Ream)', quantityMilli: 100_000, unitPriceSen: 1250, receivedMilli: 100_000, approvedMilli: 0 },
      { id: 102, itemCode: 'TON-BK', description: 'Black Toner Cartridge', quantityMilli: 10_000, unitPriceSen: 18_000, receivedMilli: 10_000, approvedMilli: 0 },
    ],
    subtotalSen: 305_000, approvedSen: 0,
  },
  isDuplicate: false,
};

const run = (invoice: Partial<InvoiceData> = {}, ref: Partial<Reference> = {}) =>
  verify({ ...goodInvoice, ...invoice }, { ...goodRef, ...ref });

/** Plenty received and plenty of budget, for tests about one other rule. */
const roomy: NonNullable<Reference['po']> = {
  ...goodRef.po!,
  subtotalSen: 1_000_000,
  lines: goodRef.po!.lines.map((line) => ({ ...line, receivedMilli: 1_000_000 })),
};

const codes = (result: ReturnType<typeof run>) => result.anomalies.map((a) => a.code);

test('clean invoice is ready', () => {
  const result = run();
  expect(result.anomalies).toEqual([]);
  expect(result.blockers).toEqual([]);
  expect(result.status).toBe('ready');
  expect(result.checks).toEqual({
    total: 'pass', lineTotals: 'pass', po: 'pass', supplier: 'pass',
    quantity: 'pass', price: 'pass', duplicate: 'pass', bankAccount: 'pass',
    received: 'pass', poBalance: 'pass',
  });
  expect(result.poLineIds).toEqual({ 1: 101, 2: 102 });
});

describe('amounts', () => {
  test('total mismatch', () => {
    const result = run({ totalSen: 323_400 });
    expect(result.anomalies).toEqual([
      { code: 'TOTAL_MISMATCH', lineNo: null, expected: '323300', actual: '323400', diffValue: 100, diffUnit: 'sen' },
    ]);
    expect(result.status).toBe('needs_review');
  });

  test('line total mismatch', () => {
    const result = run({ lines: [{ ...paper, lineTotalSen: 125_100 }, toner], totalSen: 323_400 }, { po: roomy });
    expect(result.anomalies).toEqual([
      { code: 'LINE_TOTAL_MISMATCH', lineNo: 1, expected: '125000', actual: '125100', diffValue: 100, diffUnit: 'sen' },
    ]);
  });

  test.each([
    [1251, 125_100, 323_400, 1],
    [1249, 124_900, 323_200, -1],
  ])('unit price %i differs from the PO', (unitPriceSen, lineTotal, total, diff) => {
    const result = run({ lines: [{ ...paper, unitPriceSen, lineTotalSen: lineTotal }, toner], totalSen: total }, { po: roomy });
    expect(result.anomalies).toEqual([
      { code: 'PRICE_MISMATCH', lineNo: 1, expected: '1250', actual: String(unitPriceSen), diffValue: diff, diffUnit: 'sen' },
    ]);
    expect(result.checks.price).toBe('fail');
  });
});

describe('quantities and PO lines', () => {
  test('quantity over PO', () => {
    const result = run({ lines: [paper, { ...toner, quantityMilli: 11_000, lineTotalSen: 198_000 }], totalSen: 341_300 }, { po: roomy });
    expect(result.anomalies).toEqual([
      { code: 'QTY_MISMATCH', lineNo: 2, expected: '10000', actual: '11000', diffValue: 1000, diffUnit: 'qty_milli' },
    ]);
  });

  test('partial quantity is fine', () => {
    const result = run({ lines: [paper, { ...toner, quantityMilli: 4000, lineTotalSen: 72_000 }], totalSen: 215_300 });
    expect(result.anomalies).toEqual([]);
  });

  test('same PO line split in two is added up', () => {
    const half = { ...toner, quantityMilli: 6000, lineTotalSen: 108_000 };
    const result = run({ lines: [paper, half, { ...half, lineNo: 3 }], totalSen: 359_300 }, { po: roomy });
    expect(result.anomalies).toEqual([
      { code: 'QTY_MISMATCH', lineNo: 2, expected: '10000', actual: '12000', diffValue: 2000, diffUnit: 'qty_milli' },
    ]);
  });

  test('match by description when there is no item code', () => {
    const result = run({ lines: [{ ...paper, itemCode: null, description: 'a4 paper  80gsm (ream)' }, toner] });
    expect(result.poLineIds[1]).toBe(101);
    expect(result.anomalies).toEqual([]);
  });

  test('manual PO line wins over automatic matching', () => {
    const result = run({ lines: [{ ...paper, itemCode: 'OTHER', description: 'x', poLineId: 101 }, toner] });
    expect(result.poLineIds[1]).toBe(101);
    expect(result.anomalies).toEqual([]);
  });

  test('unmatched line', () => {
    const result = run({ lines: [{ ...paper, itemCode: 'ZZZ', description: 'Stapler' }, toner] });
    expect(result.anomalies).toEqual([
      { code: 'PO_LINE_UNMATCHED', lineNo: 1, expected: null, actual: 'ZZZ', diffValue: null, diffUnit: null },
    ]);
    expect(result.checks.quantity).toBe('not_checkable');
    expect(result.checks.price).toBe('not_checkable');
    expect(result.poLineIds[1]).toBeNull();
  });
});

describe('purchase order and supplier', () => {
  test('PO missing', () => {
    const result = run({ poNumber: null }, { po: null });
    expect(codes(result)).toEqual(['PO_NOT_FOUND']);
    expect(result.checks.supplier).toBe('not_checkable');
  });

  test('supplier mismatch', () => {
    const result = run({}, { po: { ...goodRef.po!, supplierId: 2, supplierName: 'Bright Tech Trading' } });
    expect(result.anomalies).toEqual([
      { code: 'SUPPLIER_MISMATCH', lineNo: null, expected: 'Bright Tech Trading', actual: 'Acme Office Supplies Sdn Bhd', diffValue: null, diffUnit: null },
    ]);
  });

  test('supplier unknown', () => {
    const result = run({ supplierId: null }, { supplier: null });
    expect(codes(result)).toEqual(['SUPPLIER_UNKNOWN']);
    expect(result.blockers).toEqual(['SUPPLIER_UNMATCHED']);
    expect(result.checks.bankAccount).toBe('not_checkable');
  });
});

describe('bank account', () => {
  test('any unregistered account is reported even beside the registered one', () => {
    const result = run({ bankAccounts: ['5123 4567 8901', '9999 0000'] });
    expect(result.anomalies).toEqual([
      { code: 'BANK_ACCOUNT_MISMATCH', lineNo: null, expected: '512345678901', actual: '9999 0000', diffValue: null, diffUnit: null },
    ]);
  });

  test('no account is not an anomaly', () => {
    const result = run({ bankAccounts: [] });
    expect(result.anomalies).toEqual([]);
    expect(result.checks.bankAccount).toBe('not_checkable');
  });
});

describe('currency, missing fields, duplicates', () => {
  test('foreign currency', () => {
    const result = run({ currency: 'USD' });
    expect(codes(result)).toEqual(['UNSUPPORTED_CURRENCY']);
    expect(result.blockers).toEqual(['UNSUPPORTED_CURRENCY']);
  });

  test.each([null, 'RM', 'myr'])('currency %j is ringgit', (currency) => {
    expect(run({ currency }).anomalies).toEqual([]);
  });

  test('missing dates and tax', () => {
    const result = run({ invoiceDate: null, dueDate: null, taxSen: null });
    expect(codes(result)).toEqual(['MISSING_FIELD', 'MISSING_FIELD', 'MISSING_FIELD']);
    expect(result.anomalies.map((a) => a.expected)).toEqual(['invoiceDate', 'dueDate', 'taxAmount']);
    expect(result.checks.total).toBe('not_checkable');
  });

  test('duplicate', () => {
    expect(codes(run({}, { isDuplicate: true }))).toEqual(['DUPLICATE_INVOICE']);
  });

  test('reports every problem, not just the first', () => {
    expect(codes(run({ totalSen: 1, bankAccounts: ['1'] }))).toEqual(['TOTAL_MISMATCH', 'BANK_ACCOUNT_MISMATCH']);
  });
});

describe('blockers', () => {
  test.each<[string, Partial<InvoiceData>, string]>([
    ['no invoice number', { invoiceNumber: null }, 'MISSING_INVOICE_NUMBER'],
    ['no total', { totalSen: null }, 'MISSING_TOTAL'],
    ['no lines', { lines: [] }, 'NO_LINES'],
    ['line without price', { lines: [{ ...paper, unitPriceSen: null }, toner] }, 'INCOMPLETE_LINE'],
    ['zero quantity', { lines: [{ ...paper, quantityMilli: 0 }, toner] }, 'NON_POSITIVE_VALUE'],
    ['negative total', { totalSen: -1 }, 'NON_POSITIVE_VALUE'],
    ['negative tax', { taxSen: -1 }, 'NON_POSITIVE_VALUE'],
  ])('%s', (_name, change, blocker) => {
    const result = run(change);
    expect(result.blockers).toContain(blocker);
    expect(result.status).toBe('needs_review');
  });

  test('zero tax is allowed', () => {
    expect(run({ taxSen: 0, totalSen: 305_000 }).blockers).toEqual([]);
  });
});

test('a price in another currency is not compared with the ringgit PO price', () => {
  const result = run({ currency: 'USD' });
  expect(result.checks.price).toBe('not_checkable');
  expect(codes(result)).not.toContain('PRICE_MISMATCH');
});

type Po = NonNullable<Reference['po']>;
/** The good purchase order with other totals: one change per line, then on the order itself. */
const po = (paperTotals: Partial<Po['lines'][number]> = {}, order: Partial<Po> = {}): Po => ({
  ...goodRef.po!,
  lines: [{ ...goodRef.po!.lines[0]!, ...paperTotals }, goodRef.po!.lines[1]!],
  ...order,
});

describe('goods received', () => {
  const overReceived = (expected: string, actual: string) => ({
    code: 'QTY_EXCEEDS_RECEIVED', lineNo: 1, expected, actual,
    diffValue: Number(actual) - Number(expected), diffUnit: 'qty_milli',
  });

  test('billing more than has arrived', () => {
    const result = run({}, { po: po({ receivedMilli: 99_000 }) });
    expect(result.anomalies).toEqual([overReceived('99000', '100000')]);
    expect(result.checks.received).toBe('fail');
    expect(result.status).toBe('needs_review');
    expect(result.blockers).toEqual([]);
  });

  test('what was approved before counts', () => {
    const result = run({}, { po: po({ approvedMilli: 1 }) });
    expect(result.anomalies).toEqual([overReceived('100000', '100001')]);
  });

  test('nothing received is zero, on every line', () => {
    const order = po();
    const none = { ...order, lines: order.lines.map((line) => ({ ...line, receivedMilli: 0 })) };
    expect(codes(run({}, { po: none }))).toEqual(['QTY_EXCEEDS_RECEIVED', 'QTY_EXCEEDS_RECEIVED']);
  });

  test('two invoice lines for one PO line are added up', () => {
    const half = { ...paper, quantityMilli: 60_000, lineTotalSen: 75_000 };
    const result = run({ lines: [half, { ...half, lineNo: 2 }], totalSen: 168_300 });
    expect(result.anomalies.filter((a) => a.code === 'QTY_EXCEEDS_RECEIVED')).toEqual([
      overReceived('100000', '120000'),
    ]);
  });

  test('could not check without a PO or with an unmatched line', () => {
    expect(run({}, { po: null }).checks.received).toBe('not_checkable');
    const unmatched = { ...paper, itemCode: 'NOPE', description: 'Something else' };
    expect(run({ lines: [unmatched, toner] }).checks.received).toBe('not_checkable');
  });
});

describe('purchase order balance', () => {
  test('one sen over, counting what was approved before', () => {
    const result = run({}, { po: po({}, { approvedSen: 1 }) });
    expect(result.anomalies).toEqual([
      { code: 'PO_OVERBILLED', lineNo: null, expected: '305000', actual: '305001', diffValue: 1, diffUnit: 'sen' },
    ]);
    expect(result.checks.poBalance).toBe('fail');
    expect(result.blockers).toEqual([]);
  });

  test('could not check without a PO, a line amount, or ringgit', () => {
    expect(run({}, { po: null }).checks.poBalance).toBe('not_checkable');
    expect(run({ lines: [{ ...paper, lineTotalSen: null }, toner] }).checks.poBalance).toBe('not_checkable');
    const foreign = run({ currency: 'USD' }, { po: po({}, { approvedSen: 1 }) });
    expect(foreign.checks.poBalance).toBe('not_checkable');
    expect(codes(foreign)).not.toContain('PO_OVERBILLED');
  });
});
