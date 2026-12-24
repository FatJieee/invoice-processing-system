export function normalizeSupplierName(name: string): string {
  return name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function normalizeInvoiceNumber(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizePoNumber(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

export function normalizeAccount(value: string): string {
  return value.replace(/[\s-]+/g, '');
}
