import { normalizeAccount } from './normalize.js';
import { lineTotalSen } from './parse.js';
import type {
  Anomaly, AnomalyCode, Blocker, CheckName, CheckResult, DiffUnit,
  InvoiceData, InvoiceLine, PoLine, Reference, Verification,
} from './types.js';

const isRinggit = (currency: string | null) => currency === null || /^(myr|rm)$/i.test(currency.trim());

const plainText = (value: string) => value.toLowerCase().replace(/\s+/g, ' ').trim();

function matchPoLine(line: InvoiceLine, poLines: PoLine[]): PoLine | null {
  const chosen = poLines.find((po) => po.id === line.poLineId);
  if (chosen) return chosen;
  const code = line.itemCode?.trim().toUpperCase();
  const byCode = code ? poLines.find((po) => po.itemCode.toUpperCase() === code) : undefined;
  if (byCode) return byCode;
  const description = line.description ? plainText(line.description) : '';
  return (description && poLines.find((po) => plainText(po.description) === description)) || null;
}

function blockersFor(invoice: InvoiceData, ref: Reference): Blocker[] {
  const blockers: Blocker[] = [];
  const { lines } = invoice;
  if (!ref.supplier) blockers.push('SUPPLIER_UNMATCHED');
  if (!invoice.invoiceNumber) blockers.push('MISSING_INVOICE_NUMBER');
  if (invoice.totalSen === null) blockers.push('MISSING_TOTAL');
  if (lines.length === 0) blockers.push('NO_LINES');
  if (lines.some((l) => l.quantityMilli === null || l.unitPriceSen === null || l.lineTotalSen === null)) {
    blockers.push('INCOMPLETE_LINE');
  }
  if (!isRinggit(invoice.currency)) blockers.push('UNSUPPORTED_CURRENCY');
  const mustBePositive = [
    invoice.totalSen,
    ...lines.flatMap((l) => [l.quantityMilli, l.unitPriceSen, l.lineTotalSen]),
  ];
  if (mustBePositive.some((v) => v !== null && v <= 0) || (invoice.taxSen ?? 0) < 0) {
    blockers.push('NON_POSITIVE_VALUE');
  }
  return blockers;
}

export function verify(invoice: InvoiceData, ref: Reference): Verification {
  const anomalies: Anomaly[] = [];
  const poLineIds: Record<number, number | null> = {};
  const checks: Record<CheckName, CheckResult> = {
    total: 'pass', lineTotals: 'pass', po: 'pass', supplier: 'pass',
    quantity: 'pass', price: 'pass', duplicate: 'pass', bankAccount: 'pass',
    received: 'pass', poBalance: 'pass',
  };

  const report = (code: AnomalyCode, fields: Partial<Omit<Anomaly, 'code'>> = {}) =>
    anomalies.push({ code, lineNo: null, expected: null, actual: null, diffValue: null, diffUnit: null, ...fields });

  const differ = (code: AnomalyCode, unit: DiffUnit, expected: number, actual: number, lineNo: number | null) =>
    report(code, { lineNo, expected: String(expected), actual: String(actual), diffValue: actual - expected, diffUnit: unit });

  /** A failure is final; "could not check" only downgrades a pass. */
  const mark = (name: CheckName, result: 'fail' | 'not_checkable') => {
    if (checks[name] !== 'fail') checks[name] = result;
  };

  const { lines } = invoice;

  if (!isRinggit(invoice.currency)) report('UNSUPPORTED_CURRENCY', { expected: 'MYR', actual: invoice.currency });

  for (const [field, value] of [
    ['invoiceDate', invoice.invoiceDate],
    ['dueDate', invoice.dueDate],
    ['taxAmount', invoice.taxSen],
  ] as const) {
    if (value === null) report('MISSING_FIELD', { expected: field });
  }

  if (lines.length === 0) mark('lineTotals', 'not_checkable');
  for (const line of lines) {
    if (line.quantityMilli === null || line.unitPriceSen === null || line.lineTotalSen === null) {
      mark('lineTotals', 'not_checkable');
      continue;
    }
    const expected = lineTotalSen(line.quantityMilli, line.unitPriceSen);
    if (expected !== line.lineTotalSen) {
      mark('lineTotals', 'fail');
      differ('LINE_TOTAL_MISMATCH', 'sen', expected, line.lineTotalSen, line.lineNo);
    }
  }

  if (invoice.totalSen === null || invoice.taxSen === null || lines.length === 0 || lines.some((l) => l.lineTotalSen === null)) {
    mark('total', 'not_checkable');
  } else {
    const expected = lines.reduce((sum, l) => sum + l.lineTotalSen!, invoice.taxSen);
    if (expected !== invoice.totalSen) {
      mark('total', 'fail');
      differ('TOTAL_MISMATCH', 'sen', expected, invoice.totalSen, null);
    }
  }

  if (!ref.supplier) report('SUPPLIER_UNKNOWN', { actual: invoice.supplierName });

  const { po } = ref;
  if (!po) {
    mark('po', 'fail');
    report('PO_NOT_FOUND', { actual: invoice.poNumber });
  }
  if (!po || !ref.supplier) {
    mark('supplier', 'not_checkable');
  } else if (po.supplierId !== ref.supplier.id) {
    mark('supplier', 'fail');
    report('SUPPLIER_MISMATCH', { expected: po.supplierName, actual: invoice.supplierName });
  }

  // A price in another currency cannot be compared with the ringgit price on the PO.
  const foreign = invoice.currency !== null && !/^(RM|MYR)$/i.test(invoice.currency);
  const billed = new Map<number, { poLine: PoLine; quantityMilli: number; lineNo: number }>();
  if (!po || lines.length === 0) {
    mark('quantity', 'not_checkable');
    mark('price', 'not_checkable');
    mark('received', 'not_checkable');
  }
  for (const line of lines) {
    const poLine = po ? matchPoLine(line, po.lines) : null;
    poLineIds[line.lineNo] = poLine?.id ?? null;
    if (!po) continue;
    if (!poLine) {
      mark('quantity', 'not_checkable');
      mark('price', 'not_checkable');
      mark('received', 'not_checkable');
      report('PO_LINE_UNMATCHED', { lineNo: line.lineNo, actual: line.itemCode ?? line.description });
      continue;
    }
    if (line.quantityMilli === null) {
      mark('quantity', 'not_checkable');
      mark('received', 'not_checkable');
    } else {
      const entry = billed.get(poLine.id) ?? { poLine, quantityMilli: 0, lineNo: line.lineNo };
      entry.quantityMilli += line.quantityMilli;
      billed.set(poLine.id, entry);
    }
    if (line.unitPriceSen === null || foreign) {
      mark('price', 'not_checkable');
    } else if (line.unitPriceSen !== poLine.unitPriceSen) {
      mark('price', 'fail');
      differ('PRICE_MISMATCH', 'sen', poLine.unitPriceSen, line.unitPriceSen, line.lineNo);
    }
  }
  for (const { poLine, quantityMilli, lineNo } of billed.values()) {
    if (quantityMilli > poLine.quantityMilli) {
      mark('quantity', 'fail');
      differ('QTY_MISMATCH', 'qty_milli', poLine.quantityMilli, quantityMilli, lineNo);
    }
  }
  for (const { poLine, quantityMilli, lineNo } of billed.values()) {
    const total = poLine.approvedMilli + quantityMilli;
    if (total > poLine.receivedMilli) {
      mark('received', 'fail');
      differ('QTY_EXCEEDS_RECEIVED', 'qty_milli', poLine.receivedMilli, total, lineNo);
    }
  }

  if (!po || foreign || lines.length === 0 || lines.some((l) => l.lineTotalSen === null)) {
    mark('poBalance', 'not_checkable');
  } else {
    const total = lines.reduce((sum, l) => sum + l.lineTotalSen!, po.approvedSen);
    if (total > po.subtotalSen) {
      mark('poBalance', 'fail');
      differ('PO_OVERBILLED', 'sen', po.subtotalSen, total, null);
    }
  }

  if (!ref.supplier || !invoice.invoiceNumber) {
    mark('duplicate', 'not_checkable');
  } else if (ref.isDuplicate) {
    mark('duplicate', 'fail');
    report('DUPLICATE_INVOICE', { actual: invoice.invoiceNumber });
  }

  if (!ref.supplier || invoice.bankAccounts.length === 0) {
    mark('bankAccount', 'not_checkable');
  } else {
    const registered = ref.supplier.bankAccounts.map(normalizeAccount);
    for (const account of invoice.bankAccounts) {
      if (!registered.includes(normalizeAccount(account))) {
        mark('bankAccount', 'fail');
        report('BANK_ACCOUNT_MISMATCH', { expected: registered.join(', '), actual: account });
      }
    }
  }

  const blockers = blockersFor(invoice, ref);
  return {
    anomalies,
    blockers,
    checks,
    poLineIds,
    status: anomalies.length === 0 && blockers.length === 0 ? 'ready' : 'needs_review',
  };
}
