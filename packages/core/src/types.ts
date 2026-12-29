export type InvoiceLine = {
  lineNo: number;
  itemCode: string | null;
  description: string | null;
  quantityMilli: number | null;
  unitPriceSen: number | null;
  lineTotalSen: number | null;
  /** Set when a person has chosen the PO line by hand. */
  poLineId: number | null;
};

export type InvoiceData = {
  supplierName: string | null;
  supplierId: number | null;
  invoiceNumber: string | null;
  poNumber: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  currency: string | null;
  taxSen: number | null;
  totalSen: number | null;
  bankAccounts: string[];
  lines: InvoiceLine[];
};

export type PoLine = {
  id: number;
  itemCode: string;
  description: string;
  quantityMilli: number;
  unitPriceSen: number;
  /** From goods receipts; nothing recorded means nothing arrived. */
  receivedMilli: number;
  /** Billed on this line by invoices already approved. */
  approvedMilli: number;
};

export type Reference = {
  supplier: { id: number; bankAccounts: string[] } | null;
  po: {
    id: number;
    supplierId: number;
    supplierName: string;
    lines: PoLine[];
    subtotalSen: number;
    /** Line amounts, before tax, of invoices already approved against this order. */
    approvedSen: number;
  } | null;
  isDuplicate: boolean;
};

export type AnomalyCode =
  | 'TOTAL_MISMATCH'
  | 'LINE_TOTAL_MISMATCH'
  | 'MISSING_FIELD'
  | 'UNSUPPORTED_CURRENCY'
  | 'SUPPLIER_UNKNOWN'
  | 'SUPPLIER_MISMATCH'
  | 'PO_NOT_FOUND'
  | 'PO_LINE_UNMATCHED'
  | 'QTY_MISMATCH'
  | 'QTY_EXCEEDS_RECEIVED'
  | 'PO_OVERBILLED'
  | 'PRICE_MISMATCH'
  | 'DUPLICATE_INVOICE'
  | 'BANK_ACCOUNT_MISMATCH';

export type DiffUnit = 'sen' | 'qty_milli';

export type Anomaly = {
  code: AnomalyCode;
  lineNo: number | null;
  /** Amounts and quantities are raw integers as text; `diffUnit` says which. */
  expected: string | null;
  actual: string | null;
  /** actual − expected */
  diffValue: number | null;
  diffUnit: DiffUnit | null;
};

export type Blocker =
  | 'SUPPLIER_UNMATCHED'
  | 'MISSING_INVOICE_NUMBER'
  | 'MISSING_TOTAL'
  | 'NO_LINES'
  | 'INCOMPLETE_LINE'
  | 'UNSUPPORTED_CURRENCY'
  | 'NON_POSITIVE_VALUE'
  /** Extraction failed and nobody has saved the invoice since. */
  | 'NOT_REVIEWED';

export type CheckName =
  | 'total'
  | 'lineTotals'
  | 'po'
  | 'supplier'
  | 'quantity'
  | 'price'
  | 'duplicate'
  | 'bankAccount'
  | 'received'
  | 'poBalance';

export type CheckResult = 'pass' | 'fail' | 'not_checkable';

export type Verification = {
  anomalies: Anomaly[];
  blockers: Blocker[];
  checks: Record<CheckName, CheckResult>;
  poLineIds: Record<number, number | null>;
  status: 'ready' | 'needs_review';
};
