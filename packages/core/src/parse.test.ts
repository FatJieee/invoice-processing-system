import { describe, expect, test } from 'vitest';
import { lineTotalSen, parseAmount, parseDate, parseQuantityMilli } from './parse.js';

describe('parseAmount', () => {
  test('reads ringgit amounts as integer sen', () => {
    expect(parseAmount('RM 1,234.50')).toEqual({ sen: 123450, currency: 'MYR' });
    expect(parseAmount('MYR1234.50')).toEqual({ sen: 123450, currency: 'MYR' });
    expect(parseAmount('1234.5')).toEqual({ sen: 123450, currency: null });
  });

  test('reports a foreign currency marker instead of treating it as ringgit', () => {
    expect(parseAmount('US$ 100.00')).toEqual({ sen: 10000, currency: 'USD' });
    expect(parseAmount('$100')?.currency).toBe('USD');
    expect(parseAmount('S$ 100')?.currency).toBe('SGD');
    expect(parseAmount('100.00 EUR')?.currency).toBe('EUR');
  });

  test('reads negative amounts', () => {
    expect(parseAmount('(50.00)')?.sen).toBe(-5000);
    expect(parseAmount('-50.00')?.sen).toBe(-5000);
    expect(parseAmount('RM -50.00')?.sen).toBe(-5000);
  });

  test.each(['1.234,50', '1,23.40', '12.345', '', 'abc', 'RM', '10000000000.01'])('rejects %j', (bad) => {
    expect(parseAmount(bad)).toBeNull();
  });
});

describe('parseQuantityMilli', () => {
  test('keeps up to three decimals', () => {
    expect(parseQuantityMilli('2.5')).toBe(2500);
    expect(parseQuantityMilli('1,000')).toBe(1_000_000);
    expect(parseQuantityMilli('1.2345')).toBeNull();
    expect(parseQuantityMilli('two')).toBeNull();
  });
});

describe('parseDate', () => {
  test.each(['03/04/2026', '3-4-2026', '3 April 2026', '3 Apr 2026', 'April 3, 2026', '2026-04-03'])(
    'reads %j as 3 April',
    (raw) => {
      expect(parseDate(raw)).toBe('2026-04-03');
    },
  );

  test.each(['31/02/2026', '03/04/26', '2026/13/01', '3 Smarch 2026', ''])('rejects %j', (bad) => {
    expect(parseDate(bad)).toBeNull();
  });
});

describe('lineTotalSen', () => {
  test('rounds half up to the sen', () => {
    expect(lineTotalSen(2500, 1001)).toBe(2503);
    expect(lineTotalSen(100_000, 1250)).toBe(125000);
  });

  test('stays exact beyond the safe integer range of the raw product', () => {
    expect(lineTotalSen(9_999_999_001, 1_000_001)).toBe(10_000_009_000_999);
  });
});

describe('common printed forms', () => {
  test.each([
    ['100 pcs', 100_000],
    ['3 months', 3000],
    ['2.5kg', 2500],
    ['10.0000', 10_000],
    ['4 pcs.', 4000],
  ])('quantity %j', (raw, milli) => {
    expect(parseQuantityMilli(raw)).toBe(milli);
  });

  test.each(['pcs', '2 x 3', '10.0001'])('quantity %j is still rejected', (raw) => {
    expect(parseQuantityMilli(raw)).toBeNull();
  });

  test.each(['03.04.2026', '3rd April 2026', 'April 3rd, 2026'])('date %j is 3 April', (raw) => {
    expect(parseDate(raw)).toBe('2026-04-03');
  });
});
