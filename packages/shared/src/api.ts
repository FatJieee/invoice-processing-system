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
  lines: (InvoiceLine & { /** True when a person picked `poLineId`. */ poLineManual: boolean })[];
  anomalies: Anomaly[];
  blockers: Blocker[];
  checks: Record<CheckName, CheckResult> | null;
  failureReason: string | null;
  /** Sent back with a change, so that nobody overwrites or approves what they did not see. */
  version: number;
  checksHash: string | null;
  supplierId: number | null;
  supplierManual: boolean;
  poId: number | null;
  submittedBy: number | null;
  decidedBy: number | null;
  decisionReason: string | null;
  /** Users who uploaded, edited or submitted it; none of them may approve it. */
  involvedUserIds: number[];
};

export type HistoryEntry = {
  id: number;
  action: string;
  actorName: string;
  reason: string | null;
  before: unknown;
  after: unknown;
  createdAt: string;
};

export type SessionUser = { id: number; name: string; role: 'processor' | 'manager' };

export type SupplierOption = { id: number; name: string };

export type PurchaseOrderDetail = {
  id: number;
  poNumber: string;
  lines: { id: number; lineNo: number; itemCode: string; description: string }[];
};

/** Counts behind the statistics page; the page works out the rates. */
export type Stats = {
  invoices: number;
  verified: number;
  withProblems: number;
  /** Invoices the model was called for, and what those calls cost. */
  costedInvoices: number;
  costMicroUsd: number;
};
