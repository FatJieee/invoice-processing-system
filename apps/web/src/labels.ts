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

export const BLOCKER: Record<string, string> = {
  SUPPLIER_UNMATCHED: 'The supplier is not registered',
  MISSING_INVOICE_NUMBER: 'No invoice number',
  MISSING_TOTAL: 'No total',
  NO_LINES: 'No line items',
  INCOMPLETE_LINE: 'A line is missing quantity, price or amount',
  UNSUPPORTED_CURRENCY: 'The currency is not MYR',
  NON_POSITIVE_VALUE: 'Zero or negative values are not supported',
  NOT_REVIEWED: 'Extraction failed: check the fields and save first',
};

export const FAILURE: Record<string, string> = {
  no_text: 'No readable text (scanned or picture page)',
  invalid_output: 'The invoice could not be read reliably',
  llm_unavailable: 'The extraction service was unavailable',
  llm_rejected: 'The extraction service refused the request',
  not_invoice: 'This does not look like an invoice',
  multiple_invoices: 'The file holds more than one invoice',
  interrupted: 'Processing was interrupted',
  file_unreadable: 'The stored file could not be read',
};

export const REJECT: Record<string, string> = {
  empty: 'The file is empty.',
  too_large: 'The file is larger than 10 MB.',
  not_pdf: 'The file is not a PDF.',
  encrypted: 'The PDF is password protected or encrypted.',
  damaged: 'The PDF is damaged.',
  too_many_pages: 'The PDF has more than 10 pages.',
};

const CHECK: Record<string, string> = {
  lineTotals: 'Line amounts',
  total: 'Total',
  po: 'Purchase order',
  supplier: 'Supplier matches the PO',
  quantity: 'Quantity',
  price: 'Unit price',
  duplicate: 'Duplicate invoice',
  bankAccount: 'Bank account',
  received: 'Goods received',
  poBalance: 'Purchase order balance',
};

export const notChecked = (checks: Record<string, string> | null): string[] =>
  Object.entries(checks ?? {})
    .filter(([, result]) => result === 'not_checkable')
    .map(([name]) => CHECK[name] ?? name);

export const ACTION: Record<string, string> = {
  upload: 'Uploaded',
  receive_email: 'Received by email',
  extracted: 'Read by the system',
  extraction_failed: 'Extraction failed',
  rechecked: 'Checked again',
  edit: 'Edited',
  submit: 'Submitted for approval',
  withdraw: 'Withdrawn',
  approve: 'Approved',
  reject: 'Rejected',
  discard: 'Discarded',
};

/** Why the server refused a change, in words. */
export const REFUSED: Record<string, string> = {
  version_conflict: 'This invoice has changed since you opened it.',
  status_changed: 'The status of this invoice has changed.',
  invalid_field: 'A value could not be read.',
  not_submittable: 'This invoice cannot be submitted yet.',
  reason_required: 'Give a reason.',
  forbidden: 'You are not allowed to do that.',
  self_approval: 'You cannot approve an invoice you uploaded, edited or submitted.',
  already_approved: 'An invoice with this number from this supplier is already approved.',
  result_changed: 'The check results changed. Look again before approving.',
  unreachable: 'Cannot reach the server.',
};
