import { expect, test } from 'vitest';
import { formatDate, formatDateTime, formatMoney, formatQty, formatRM, formatValue } from './format.js';
import { notChecked } from './labels.js';

test('money is shown in ringgit from integer sen', () => {
  expect(formatRM(123450)).toBe('RM 1,234.50');
  expect(formatRM(-5)).toBe('-RM 0.05');
  expect(formatRM(0)).toBe('RM 0.00');
  expect(formatRM(null)).toBe('—');
});

test('quantities drop needless decimals', () => {
  expect(formatQty(100_000)).toBe('100');
  expect(formatQty(2500)).toBe('2.5');
  expect(formatQty(1_000_001)).toBe('1,000.001');
  expect(formatQty(null)).toBe('—');
});

test('dates are day-month-year', () => {
  expect(formatDate('2026-04-03')).toBe('03/04/2026');
  expect(formatDate(null)).toBe('—');
});

test('anomaly values follow their unit', () => {
  expect(formatValue('323300', 'sen')).toBe('RM 3,233.00');
  expect(formatValue('11000', 'qty_milli')).toBe('11');
  expect(formatValue('9999 0000', null)).toBe('9999 0000');
  expect(formatValue(null, 'sen')).toBe('—');
});

test('money in another currency is never labelled RM', () => {
  expect(formatMoney(10_000, 'USD')).toBe('USD 100.00');
  expect(formatMoney(-5, 'SGD')).toBe('-SGD 0.05');
  expect(formatMoney(10_000, 'MYR')).toBe('RM 100.00');
  expect(formatMoney(10_000, null)).toBe('RM 100.00');
  expect(formatValue('10000', 'sen', 'USD')).toBe('USD 100.00');
});

test('every check that could not be done is named', () => {
  expect(notChecked(null)).toEqual([]);
  expect(notChecked({ total: 'not_checkable', price: 'pass', duplicate: 'not_checkable', po: 'fail' })).toEqual([
    'Total',
    'Duplicate invoice',
  ]);
});

test('a time is shown with its Malaysian date', () => {
  expect(formatDateTime('2026-12-26T23:30:00.000Z')).toBe('27/12/2026, 07:30:00');
});
