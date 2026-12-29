import { expect, test } from 'vitest';
import { toCsv } from './csv.js';

const BOM = '\uFEFF';

test('starts with a byte order mark and ends every row with CRLF', () => {
  expect(toCsv([['a', 'b'], ['c', null]])).toBe(`${BOM}a,b\r\nc,\r\n`);
});

test('quotes commas, quotes and line breaks', () => {
  expect(toCsv([['A, B', 'say "hi"', 'two\nlines']])).toBe(`${BOM}"A, B","say ""hi""","two\nlines"\r\n`);
});

test.each(['=1+1', '+60 12', '-cmd', '@sum', '\tx'])('does not let %j run as a formula', (text) => {
  expect(toCsv([[text]])).toBe(`${BOM}'${text}\r\n`);
});

test('a leading return is both disarmed and quoted', () => {
  expect(toCsv([['\rx']])).toBe(`${BOM}"'\rx"\r\n`);
});

test('a number is written as it is, negative or not', () => {
  expect(toCsv([[{ sen: -500 }, { sen: 123_450 }, 7]])).toBe(`${BOM}-5.00,1234.50,7\r\n`);
});

test.each(['0012345', '1234567890123456', '12-5', '3/4/2026', '1E5', '1.50', 'MAR-1', '1-Mar'])(
  'keeps the identifier %s as text',
  (text) => {
    expect(toCsv([[{ text }]])).toBe(`\uFEFF'${text}\r\n`);
  },
);

test.each(['INV-A-1001', 'PO-2026-0001', '12345', '0', 'BT-7781', '1.5'])('leaves the identifier %s alone', (text) => {
  expect(toCsv([[{ text }]])).toBe(`\uFEFF${text}\r\n`);
});
