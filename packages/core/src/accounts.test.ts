import { expect, test } from 'vitest';
import { accountsInText, isPrinted } from './accounts.js';

test.each([
  ['Pay to: Maybank 5123 4567 8901'],
  ['CIMB account 5123-4567-8901'],
  ['Akaun RHB: 512345678901'],
  ['Bank: Public Bank, A/C 5123 4567 8901'],
  ['Remit to Hong Leong Bank 5123 4567 8901'],
  ['Account No:\n5123 4567 8901'],
])('finds the account in %j', (text) => {
  expect(accountsInText([text]).map((a) => a.replace(/\D/g, ''))).toEqual(['512345678901']);
});

test('finds every account on every page', () => {
  expect(accountsInText(['Pay to 5123 4567 8901', 'Or bank to 9999 0000 1111'])).toEqual([
    '5123 4567 8901', '9999 0000 1111',
  ]);
});

test.each([
  ['Invoice No: 202600012345'],
  ['Tel: 03-1234 5678'],
  ['Payment enquiries, phone 03 1234 5678'],
  ['Bank charges 1,234,567,890.00'],
  ['Total payable: RM 1234567890.00'],
  ['Payment due 2026-04-03'],
  ['Bank details\nTel: 03-1234 5678'],
  ['Payment terms 30 days. Company No. 201901000005'],
])('takes no account from %j', (text) => {
  expect(accountsInText([text])).toEqual([]);
});

test('an account counts as printed however it is spaced', () => {
  expect(isPrinted('512345678901', ['Pay to 5123 4567\n8901'])).toBe(true);
  expect(isPrinted('5123 4567 8901', ['Pay to 9999 0000 1111'])).toBe(false);
});
