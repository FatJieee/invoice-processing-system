import { expect, test } from 'vitest';
import { describeChanges } from './changes.js';

const suppliers = [{ id: 1, name: 'Acme' }];
const line = { lineNo: 1, itemCode: 'A', description: 'Paper', quantityMilli: 1000, unitPriceSen: 100, lineTotalSen: 100, poLineId: 1 };
const before = { status: 'needs_review', supplierId: null, bankAccounts: ['999'], totalSen: 999, currency: 'MYR', lines: [line] };

test('says what each changed value was and is', () => {
  const after = { ...before, status: 'ready', supplierId: 1, bankAccounts: ['123'], totalSen: 323_300 };
  expect(describeChanges(before, after, suppliers)).toEqual([
    'Status: Needs review → Ready',
    'Supplier: none → Acme',
    'Bank account: 999 → 123',
    'Total: RM 9.99 → RM 3,233.00',
  ]);
});

test('names the line that changed, was added or was removed', () => {
  const changed = { ...before, lines: [{ ...line, quantityMilli: 2500, poLineId: 2 }, { ...line, lineNo: 2 }] };
  expect(describeChanges(before, changed, suppliers)).toEqual([
    'Line 1 quantity: 1 → 2.5',
    'Line 1 PO line: changed',
    'Line 2 added: A Paper, 1 × RM 1.00 = RM 1.00',
  ]);
  expect(describeChanges(before, { ...before, lines: [] }, suppliers)).toEqual(['Line 1 removed: A Paper, 1 × RM 1.00 = RM 1.00']);
});
