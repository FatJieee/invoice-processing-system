import { expect, test } from 'vitest';
import { doneMessage, neighbours } from './navigate.js';

test('previous and next walk the list the invoice came from', () => {
  expect(neighbours([9, 8, 7], 8, false)).toEqual({ previous: 9, next: 7 });
  expect(neighbours([9, 8, 7], 9, false)).toEqual({ previous: null, next: 8 });
});

test('unsaved typing cannot be walked away from, and an unlisted invoice has no neighbours', () => {
  expect(neighbours([9, 8, 7], 8, true)).toEqual({ previous: null, next: null });
  expect(neighbours([9, 8], 3, false)).toBeNull();
});

test('actions that finish an invoice say so, the others keep it open', () => {
  expect(['submit', 'approve', 'reject', 'discard'].map(doneMessage)).toEqual([
    'Submitted for approval.', 'Approved.', 'Rejected.', 'Discarded.',
  ]);
  expect(doneMessage('withdraw')).toBeNull();
});
