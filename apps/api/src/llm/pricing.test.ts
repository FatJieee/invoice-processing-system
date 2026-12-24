import { expect, test } from 'vitest';
import { costMicroUsd, hasPrice } from './pricing.js';

const usage = { cacheHit: 1000, cacheMiss: 2000, output: 1500 };

test.each([
  ['weekday peak', '2026-12-24T02:00:00Z', 2406],
  ['same usage on Saturday', '2026-12-26T02:00:00Z', 1203],
  ['04:00 is already off-peak', '2026-12-24T04:00:00Z', 1203],
  ['second peak window', '2026-12-24T06:00:00Z', 2406],
  ['10:00 is off-peak', '2026-12-24T10:00:00Z', 1203],
])('%s', (_name, at, cost) => {
  expect(costMicroUsd('deepseek-flash', usage, new Date(at))).toBe(cost);
});

test('rounds up to a whole micro-dollar', () => {
  expect(costMicroUsd('deepseek-flash', { cacheHit: 1, cacheMiss: 0, output: 0 }, new Date('2026-12-24T02:00:00Z'))).toBe(1);
});

test('knows which models have a price', () => {
  expect(hasPrice('deepseek-v4-pro')).toBe(true);
  expect(hasPrice('something-else')).toBe(false);
});

test('an unpriced model is an error, not free', () => {
  expect(() => costMicroUsd('something-else', usage, new Date())).toThrow('No price');
});
