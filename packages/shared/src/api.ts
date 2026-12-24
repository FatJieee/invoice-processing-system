import type { Anomaly, Blocker, CheckName, CheckResult, InvoiceLine } from '@ips/core';

export const displayNo = (id: number): string => `INV-${String(id).padStart(6, '0')}`;

export type InvoiceSummary = {
  id: number;
  displayNo: string;
  status: string;
  supplierName: string | null;
  invoiceNumber: string | null;
  totalSen: number | null;
  currency: string | null;
  anomalyCount: number;
  createdAt: string;
};

export type InvoiceList = { items: InvoiceSummary[]; total: number };

export type InvoiceDetail = InvoiceSummary & {
  originalFilename: string;
  poNumber: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  taxSen: number | null;
  bankAccounts: string[];
  lines: Omit<InvoiceLine, 'poLineId'>[];
  anomalies: Anomaly[];
  blockers: Blocker[];
  checks: Record<CheckName, CheckResult> | null;
  failureReason: string | null;
};
