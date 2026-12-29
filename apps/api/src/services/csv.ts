/**
 * An amount is given in sen, so that it is written as a plain number and never treated as text.
 * An identifier is given as `{ text }`, so that it is never read as a number or a date.
 */
export type Cell = string | number | { sen: number } | { text: string | null } | null;

/** Spreadsheets run a cell that starts with one of these as a formula. */
const FORMULA = /^[=+\-@\t\r]/;

const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
/** What Excel rewrites on opening: leading zeros, long digit runs, dates, exponents, trailing zeros. */
const REWRITTEN = new RegExp(
  `^(0\\d+|\\d{16,}|\\d{1,4}([-/]\\d{1,4}){1,2}|\\d+(\\.\\d+)?e\\d+|\\d+\\.\\d*0|${MONTH}[-/ ]\\d+|\\d+[-/ ]${MONTH})$`,
  'i',
);

const amount = (sen: number) =>
  `${sen < 0 ? '-' : ''}${Math.trunc(Math.abs(sen) / 100)}.${String(Math.abs(sen) % 100).padStart(2, '0')}`;

function field(cell: Cell): string {
  if (cell === null) return '';
  if (typeof cell === 'number') return String(cell);
  if (typeof cell === 'object' && 'sen' in cell) return amount(cell.sen);
  const identifier = typeof cell === 'object';
  const value = identifier ? cell.text : cell;
  if (value === null) return '';
  const text = FORMULA.test(value) || (identifier && REWRITTEN.test(value)) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** RFC 4180 with a byte order mark, without which Excel does not read UTF-8. */
export const toCsv = (rows: Cell[][]): string =>
  `\uFEFF${rows.map((row) => `${row.map(field).join(',')}\r\n`).join('')}`;
