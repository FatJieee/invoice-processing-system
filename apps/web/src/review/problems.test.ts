import type { Anomaly } from '@ips/core';
import { expect, test } from 'vitest';
import { checkSummary, problemCard } from './problems.js';

const anomaly = (change: Partial<Anomaly>): Anomaly => ({
  code: 'PRICE_MISMATCH', lineNo: 1, expected: null, actual: null, diffValue: null, diffUnit: null, ...change,
});

test('a price difference shows both prices and how far apart they are', () => {
  expect(problemCard(anomaly({ expected: '1250', actual: '1350', diffValue: 100, diffUnit: 'sen' }), 'MYR')).toEqual({
    title: 'Unit price differs from the PO',
    note: 'Line 1, RM 1.00 more each',
    expected: { heading: 'Purchase order', value: 'RM 12.50' },
    actual: { heading: 'Invoice', value: 'RM 13.50' },
  });
  expect(problemCard(anomaly({ expected: '1250', actual: '1150', diffValue: -100, diffUnit: 'sen' }), null).note).toBe(
    'Line 1, RM 1.00 less each',
  );
});

test('quantities and totals say what they are compared with', () => {
  expect(problemCard(anomaly({ code: 'QTY_MISMATCH', expected: '5000', actual: '8000', diffValue: 3000, diffUnit: 'qty_milli' }), null).note)
    .toBe('Line 1, 3 more than ordered');
  expect(problemCard(anomaly({ code: 'TOTAL_MISMATCH', lineNo: null, expected: '1000', actual: '1500', diffValue: 500, diffUnit: 'sen' }), null))
    .toMatchObject({ note: 'RM 5.00 more', expected: { heading: 'Calculated' } });
});

test('registered accounts are grouped, a printed one is left as printed', () => {
  const card = problemCard(
    anomaly({ code: 'BANK_ACCOUNT_MISMATCH', lineNo: null, expected: '512345678901, 700055667788', actual: '7777-8888' }),
    null,
  );
  expect(card).toMatchObject({
    note: 'Check with the supplier',
    expected: { value: '5123 4567 8901, 7000 5566 7788' },
    actual: { value: '7777-8888' },
  });
});

test('a problem with one value or none has no empty half', () => {
  expect(problemCard(anomaly({ code: 'PO_NOT_FOUND', lineNo: null }), null)).toMatchObject({ note: null, expected: null, actual: null });
  expect(problemCard(anomaly({ code: 'DUPLICATE_INVOICE', lineNo: null, actual: 'A-1' }), null)).toMatchObject({
    expected: null,
    actual: { heading: 'On invoice', value: 'A-1' },
  });
  expect(problemCard(anomaly({ code: 'MISSING_FIELD', lineNo: null, expected: 'dueDate' }), null)).toMatchObject({
    note: 'Due date', expected: null, actual: null,
  });
});

test('checks that passed are kept apart from checks that could not run', () => {
  expect(checkSummary({ total: 'pass', duplicate: 'pass', price: 'fail', bankAccount: 'not_checkable' })).toEqual({
    passed: ['Total', 'Not a duplicate'],
    notChecked: ['Bank account'],
  });
  expect(checkSummary(null)).toEqual({ passed: [], notChecked: [] });
});

test('billing more than was received shows both quantities', () => {
  const card = problemCard(
    anomaly({ code: 'QTY_EXCEEDS_RECEIVED', expected: '3000', actual: '5000', diffValue: 2000, diffUnit: 'qty_milli' }),
    'MYR',
  );
  expect(card).toEqual({
    title: 'More billed than received',
    note: 'Line 1, 2 more than received',
    expected: { heading: 'Received', value: '3' },
    actual: { heading: 'Billed in total', value: '5' },
  });
});

test('an over-billed purchase order shows its amount and the total billed', () => {
  const card = problemCard(
    anomaly({ code: 'PO_OVERBILLED', lineNo: null, expected: '305000', actual: '315000', diffValue: 10_000, diffUnit: 'sen' }),
    'MYR',
  );
  expect(card).toEqual({
    title: 'Purchase order over-billed',
    note: 'RM 100.00 over the purchase order',
    expected: { heading: 'Purchase order', value: 'RM 3,050.00' },
    actual: { heading: 'Billed in total', value: 'RM 3,150.00' },
  });
});

test('the received and balance checks have names', () => {
  expect(checkSummary({ received: 'pass', poBalance: 'not_checkable' })).toEqual({
    passed: ['Goods received'],
    notChecked: ['Purchase order balance'],
  });
});
