import { expect, test } from 'vitest';
import { currentMonth, figures, statsQuery } from './figures.js';

test('the month so far, on the Malaysian calendar', () => {
  expect(currentMonth(new Date('2026-12-29T03:00:00Z'))).toEqual({ from: '01/12/2026', to: '29/12/2026' });
  // 16:30 on 30 November in UTC is already December in Malaysia.
  expect(currentMonth(new Date('2026-11-30T16:30:00Z'))).toEqual({ from: '01/12/2026', to: '01/12/2026' });
});

test('a readable range becomes a query', () => {
  expect(statsQuery('1/12/2026', '29/12/2026')).toEqual({ query: 'from=2026-12-01&to=2026-12-29' });
});

test.each([
  ['', '29/12/2026', 'Enter both dates as DD/MM/YYYY.'],
  ['01/12/2026', '31/02/2027', 'Enter both dates as DD/MM/YYYY.'],
  ['02/12/2026', '01/12/2026', 'From is after To.'],
])('refuses %j to %j', (from, to, error) => {
  expect(statsQuery(from, to)).toEqual({ error });
});

test('figures say what they are out of', () => {
  expect(figures({ invoices: 5, verified: 4, withProblems: 1, costedInvoices: 3, costMicroUsd: 9300 })).toEqual([
    { label: 'Invoices', value: '5', note: '' },
    { label: 'With problems', value: '25%', note: '1 of 4 checked' },
    { label: 'Average AI cost', value: 'US$0.0031', note: 'over 3 invoices' },
  ]);
});

test('nothing to divide by is not a zero rate', () => {
  expect(figures({ invoices: 0, verified: 0, withProblems: 0, costedInvoices: 0, costMicroUsd: 0 })).toEqual([
    { label: 'Invoices', value: '0', note: '' },
    { label: 'With problems', value: 'No data', note: '' },
    { label: 'Average AI cost', value: 'No data', note: '' },
  ]);
});
