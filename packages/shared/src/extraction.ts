import { parseAmount, parseDate, parseQuantityMilli, type InvoiceData } from '@ips/core';
import { z } from 'zod';

/** A printed value. Numbers are tolerated; blank and absent both mean "not on the invoice". */
const printed = z
  .union([z.string().max(500), z.number().transform(String)])
  .nullish()
  .transform((value) => value?.replaceAll('\u0000', '').trim() || null);

export const extractionSchema = z.object({
  supplierName: printed,
  invoiceNumber: printed,
  poNumber: printed,
  invoiceDate: printed,
  dueDate: printed,
  currency: printed,
  taxAmount: printed,
  totalAmount: printed,
  bankAccounts: z.array(printed).max(10).nullish(),
  lines: z
    .array(z.object({ itemCode: printed, description: printed, quantity: printed, unitPrice: printed, lineTotal: printed }))
    .max(200),
  isInvoice: z.boolean(),
  containsMultipleInvoices: z.boolean(),
});

export type ParsedExtraction =
  | { ok: true; data: InvoiceData; isInvoice: boolean; multiple: boolean }
  | { ok: false; error: string };

function currencyCode(value: string): string {
  const upper = value.toUpperCase();
  if (/^(RM\.?|MYR|(MALAYSIAN? )?RINGGIT( MALAYSIA)?)( ?\((RM|MYR)\))?$/.test(upper)) return 'MYR';
  if (upper === '$' || upper === 'US$') return 'USD';
  return upper;
}

export function parseExtraction(content: string): ParsedExtraction {
  const body = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { ok: false, error: 'not JSON' };
  }
  const shape = extractionSchema.safeParse(json);
  if (!shape.success) return { ok: false, error: `wrong shape at ${shape.error.issues[0]?.path.join('.')}` };
  const raw = shape.data;

  const bad: string[] = [];
  const markers: string[] = [];
  const convert = <T>(name: string, value: string | null, parse: (text: string) => T | null): T | null => {
    if (value === null) return null;
    const parsed = parse(value);
    if (parsed === null) bad.push(name);
    return parsed;
  };
  const money = (name: string, value: string | null): number | null => {
    const parsed = convert(name, value, parseAmount);
    if (parsed?.currency) markers.push(parsed.currency);
    return parsed?.sen ?? null;
  };

  const data: InvoiceData = {
    supplierName: raw.supplierName,
    supplierId: null,
    invoiceNumber: raw.invoiceNumber,
    poNumber: raw.poNumber,
    invoiceDate: convert('invoiceDate', raw.invoiceDate, parseDate),
    dueDate: convert('dueDate', raw.dueDate, parseDate),
    currency: null,
    // A dash or "Nil" states no figure. It stays unknown rather than being assumed to be zero.
    taxSen: money('taxAmount', /^(-|–|—|nil|n\/a)$/i.test(raw.taxAmount ?? '') ? null : raw.taxAmount),
    totalSen: money('totalAmount', raw.totalAmount),
    bankAccounts: (raw.bankAccounts ?? []).filter((account): account is string => account !== null),
    lines: raw.lines.map((line, index) => ({
      lineNo: index + 1,
      itemCode: line.itemCode,
      description: line.description,
      quantityMilli: convert(`lines.${index}.quantity`, line.quantity, parseQuantityMilli),
      unitPriceSen: money(`lines.${index}.unitPrice`, line.unitPrice),
      lineTotalSen: money(`lines.${index}.lineTotal`, line.lineTotal),
      poLineId: null,
    })),
  };
  if (bad.length > 0) return { ok: false, error: `unreadable value in ${bad.join(', ')}` };

  // A foreign symbol beside any amount outranks the stated currency: never read it as ringgit.
  const stated = raw.currency === null ? null : currencyCode(raw.currency);
  data.currency = markers.find((marker) => marker !== 'MYR') ?? stated ?? markers[0] ?? null;

  return { ok: true, data, isInvoice: raw.isInvoice, multiple: raw.containsMultipleInvoices };
}
