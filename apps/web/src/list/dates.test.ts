import { expect, test } from 'vitest';
import { NO_FILTERS } from '../api.js';
import { apiFilters, parseDateText } from './dates.js';

test('a typed date is day-month-year', () => {
  expect(parseDateText('03/04/2026')).toBe('2026-04-03');
  expect(parseDateText('3/4/2026')).toBe('2026-04-03');
  expect(parseDateText('  ')).toBeNull();
});

test('an impossible or half-typed date is refused', () => {
  for (const bad of ['31/02/2026', '3/4/26', '2026-04-03', '03/04']) expect(parseDateText(bad)).toBe('invalid');
});

test('only readable dates reach the server', () => {
  expect(apiFilters({ ...NO_FILTERS, dateFrom: '03/04/2026', dateTo: '31/02/2026' })).toEqual({
    ...NO_FILTERS,
    dateFrom: '2026-04-03',
  });
});
