import type { Anomaly } from '@ips/core';
import { formatMoney, formatQty, formatValue } from '../format.js';
import { ANOMALY, notChecked } from '../labels.js';

export type Side = { heading: string; value: string };
export type Problem = { title: string; note: string | null; expected: Side | null; actual: Side | null };

const FIELD: Record<string, string> = { invoiceDate: 'Invoice date', dueDate: 'Due date', taxAmount: 'Tax' };

/** What each side of a comparison is. Codes not listed have only what is on the invoice. */
const HEADINGS: Partial<Record<Anomaly['code'], [string, string]>> = {
  PRICE_MISMATCH: ['Purchase order', 'Invoice'],
  QTY_MISMATCH: ['Purchase order', 'Invoice'],
  QTY_EXCEEDS_RECEIVED: ['Received', 'Billed in total'],
  PO_OVERBILLED: ['Purchase order', 'Billed in total'],
  LINE_TOTAL_MISMATCH: ['Calculated', 'Invoice'],
  TOTAL_MISMATCH: ['Calculated', 'Invoice'],
  BANK_ACCOUNT_MISMATCH: ['Registered account', 'Account on invoice'],
  SUPPLIER_MISMATCH: ['Purchase order', 'Invoice'],
  UNSUPPORTED_CURRENCY: ['Required', 'Invoice'],
};

const groupAccounts = (accounts: string) =>
  accounts
    .split(', ')
    .map((account) => (/^\d+$/.test(account) ? account.replace(/(\d{4})(?=\d)/g, '$1 ') : account))
    .join(', ');

function difference({ code, diffValue }: Anomaly, currency: string | null): string | null {
  if (code === 'BANK_ACCOUNT_MISMATCH') return 'Check with the supplier';
  if (diffValue === null) return null;
  const size = Math.abs(diffValue);
  const way = diffValue > 0 ? 'more' : 'less';
  if (code === 'QTY_MISMATCH') return `${formatQty(size)} ${way} than ordered`;
  if (code === 'QTY_EXCEEDS_RECEIVED') return `${formatQty(size)} more than received`;
  if (code === 'PO_OVERBILLED') return `${formatMoney(size, currency)} over the purchase order`;
  return `${formatMoney(size, currency)} ${way}${code === 'PRICE_MISMATCH' ? ' each' : ''}`;
}

/** An anomaly as "what it should be" against "what the invoice says". */
export function problemCard(anomaly: Anomaly, currency: string | null): Problem {
  const { code, lineNo, expected, actual, diffUnit } = anomaly;
  const title = ANOMALY[code] ?? code;
  if (code === 'MISSING_FIELD') {
    return { title, note: FIELD[expected ?? ''] ?? expected, expected: null, actual: null };
  }
  const value = (raw: string) =>
    code === 'BANK_ACCOUNT_MISMATCH' ? groupAccounts(raw) : formatValue(raw, diffUnit, currency);
  const side = (heading: string, raw: string | null) => (raw === null ? null : { heading, value: value(raw) });
  const [left, right] = HEADINGS[code] ?? ['', 'On invoice'];
  const parts = [lineNo === null ? null : `Line ${lineNo}`, difference(anomaly, currency)].filter(Boolean);
  return { title, note: parts.join(', ') || null, expected: side(left, expected), actual: side(right, actual) };
}

const PASSED: Record<string, string> = {
  lineTotals: 'Line amounts', total: 'Total', po: 'Purchase order', supplier: 'Supplier matches the PO',
  quantity: 'Quantity', price: 'Unit price', duplicate: 'Not a duplicate', bankAccount: 'Bank account',
  received: 'Goods received', poBalance: 'Purchase order balance',
};

/** Failed checks are not here: each is already shown as a problem. */
export function checkSummary(checks: Record<string, string> | null): { passed: string[]; notChecked: string[] } {
  const passed = Object.entries(checks ?? {})
    .filter(([, result]) => result === 'pass')
    .map(([name]) => PASSED[name] ?? name);
  return { passed, notChecked: notChecked(checks) };
}
