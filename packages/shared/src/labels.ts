/** Names shown on screen and written into exports. */
export const STATUS: Record<string, string> = {
  received: 'Received',
  extracting: 'Extracting',
  needs_review: 'Needs review',
  ready: 'Ready',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  rejected: 'Rejected',
  discarded: 'Discarded',
};

export const ANOMALY: Record<string, string> = {
  TOTAL_MISMATCH: 'Total does not add up',
  LINE_TOTAL_MISMATCH: 'Line amount is wrong',
  MISSING_FIELD: 'Field missing',
  UNSUPPORTED_CURRENCY: 'Currency is not MYR',
  SUPPLIER_UNKNOWN: 'Supplier not registered',
  SUPPLIER_MISMATCH: 'Supplier differs from the PO',
  PO_NOT_FOUND: 'Purchase order not found',
  PO_LINE_UNMATCHED: 'Line is not on the PO',
  QTY_MISMATCH: 'Quantity exceeds the PO',
  QTY_EXCEEDS_RECEIVED: 'More billed than received',
  PO_OVERBILLED: 'Purchase order over-billed',
  PRICE_MISMATCH: 'Unit price differs from the PO',
  DUPLICATE_INVOICE: 'Duplicate invoice number',
  BANK_ACCOUNT_MISMATCH: 'Bank account not registered',
};
