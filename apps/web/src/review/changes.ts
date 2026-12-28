import type { SupplierOption } from '@ips/shared';
import { formatDate, formatMoney, formatQty } from '../format.js';
import { STATUS } from '../labels.js';

type Values = Record<string, unknown>;
type Format = (value: unknown) => string;

const text: Format = (value) => (value === null || value === undefined || value === '' ? 'none' : String(value));
const date: Format = (value) => (value ? formatDate(value as string) : 'none');
const quantity: Format = (value) => (value === null || value === undefined ? 'none' : formatQty(value as number));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** One changed value. `from` is null for something new, `to` for something gone. */
export type ChangeRow = { field: string; from: string | null; to: string | null };

/** What an edit changed, old value and new, from the two snapshots in the audit log. */
export function describeChanges(before: unknown, after: unknown, suppliers: SupplierOption[]): ChangeRow[] {
  const old = (before ?? {}) as Values;
  const now = (after ?? {}) as Values;
  const currency = (now.currency ?? old.currency ?? null) as string | null;
  const money: Format = (value) =>
    value === null || value === undefined ? 'none' : formatMoney(value as number, currency);
  const supplier: Format = (value) => suppliers.find((s) => s.id === value)?.name ?? text(value);

  const changed = (prefix: string, from: Values, to: Values, fields: [string, string, Format][]): ChangeRow[] =>
    fields
      .filter(([key]) => !same(from[key], to[key]))
      .map(([key, label, format]) => ({ field: `${prefix}${label}`, from: format(from[key]), to: format(to[key]) }));

  const out = changed('', old, now, [
    ['status', 'Status', (value) => STATUS[value as string] ?? text(value)],
    ['supplierName', 'Supplier name', text],
    ['supplierId', 'Supplier', supplier],
    ['invoiceNumber', 'Invoice number', text],
    ['poNumber', 'PO number', text],
    ['invoiceDate', 'Invoice date', date],
    ['dueDate', 'Due date', date],
    ['currency', 'Currency', text],
    ['bankAccounts', 'Bank account', (value) => text((value as string[] | undefined)?.join(', '))],
    ['taxSen', 'Tax', money],
    ['totalSen', 'Total', money],
  ]);

  const describe = (line: Values) =>
    `${[line.itemCode, line.description].filter(Boolean).join(' ')}, ${quantity(line.quantityMilli)} × ` +
    `${money(line.unitPriceSen)} = ${money(line.lineTotalSen)}`;
  const oldLines = (old.lines ?? []) as Values[];
  const newLines = (now.lines ?? []) as Values[];
  for (let index = 0; index < Math.max(oldLines.length, newLines.length); index++) {
    const from = oldLines[index];
    const to = newLines[index];
    const name = `Line ${index + 1}`;
    if (!from) out.push({ field: `${name} added`, from: null, to: describe(to!) });
    else if (!to) out.push({ field: `${name} removed`, from: describe(from), to: null });
    else {
      out.push(
        ...changed(`${name} `, from, to, [
          ['itemCode', 'code', text],
          ['description', 'description', text],
          ['quantityMilli', 'quantity', quantity],
          ['unitPriceSen', 'unit price', money],
          ['lineTotalSen', 'amount', money],
        ]),
      );
      if (!same(from.poLineId, to.poLineId)) out.push({ field: `${name} PO line`, from: null, to: 'changed' });
    }
  }
  return out;
}
