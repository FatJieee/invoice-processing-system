import { expect, test } from 'vitest';
import { REFUSED } from './labels.js';

// The system re-checks invoices too, so a changed version is not always another person.
test('a changed invoice is not blamed on someone else', () => {
  expect(REFUSED.version_conflict).toBe('This invoice has changed since you opened it.');
});
