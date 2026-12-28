import { expect, test } from 'vitest';
import { describeChanges } from './changes.js';

const suppliers = [{ id: 1, name: 'Acme' }];
const line = { lineNo: 1, itemCode: 'A', description: 'Paper', quantityMilli: 1000, unitPriceSen: 100, lineTotalSen: 100, poLineId: 1 };
const before = { status: 'needs_review', supplierId: null, bankAccounts: ['999'], totalSen: 999, currency: 'MYR', lines: [line] };
const paper = 'A Paper, 1 × RM 1.00 = RM 1.00';

test('says what each changed value was and is', () => {
  const after = { ...before, status: 'ready', supplierId: 1, bankAccounts: ['123'], totalSen: 323_300 };
  expect(describeChanges(before, after, suppliers)).toEqual([
    { field: 'Status', from: 'Needs review', to: 'Ready' },
    { field: 'Supplier', from: 'none', to: 'Acme' },
    { field: 'Bank account', from: '999', to: '123' },
    { field: 'Total', from: 'RM 9.99', to: 'RM 3,233.00' },
  ]);
});

test('names the line that changed, was added or was removed', () => {
  const changed = { ...before, lines: [{ ...line, quantityMilli: 2500, poLineId: 2 }, { ...line, lineNo: 2 }] };
  expect(describeChanges(before, changed, suppliers)).toEqual([
    { field: 'Line 1 quantity', from: '1', to: '2.5' },
    { field: 'Line 1 PO line', from: null, to: 'changed' },
    { field: 'Line 2 added', from: null, to: paper },
  ]);
  expect(describeChanges(before, { ...before, lines: [] }, suppliers)).toEqual([
    { field: 'Line 1 removed', from: paper, to: null },
  ]);
});
