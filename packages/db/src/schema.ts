import { sql } from 'drizzle-orm';
import {
  bigint, check, date, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';

const id = () => bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();

export const INVOICE_STATUSES = [
  'received', 'extracting', 'needs_review', 'ready', 'pending_approval', 'approved', 'rejected',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const suppliers = pgTable('suppliers', {
  id: id(),
  code: text().notNull().unique(),
  name: text().notNull(),
  nameNormalized: text('name_normalized').notNull().unique(),
});

export const supplierAliases = pgTable('supplier_aliases', {
  id: id(),
  supplierId: bigint('supplier_id', { mode: 'number' }).notNull().references(() => suppliers.id),
  aliasNormalized: text('alias_normalized').notNull().unique(),
});

export const supplierBankAccounts = pgTable(
  'supplier_bank_accounts',
  {
    id: id(),
    supplierId: bigint('supplier_id', { mode: 'number' }).notNull().references(() => suppliers.id),
    accountNormalized: text('account_normalized').notNull(),
  },
  (t) => [unique().on(t.supplierId, t.accountNormalized)],
);

export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: id(),
    poNumber: text('po_number').notNull().unique(),
    supplierId: bigint('supplier_id', { mode: 'number' }).notNull().references(() => suppliers.id),
    subtotalSen: bigint('subtotal_sen', { mode: 'number' }).notNull(),
  },
  (t) => [check('purchase_orders_subtotal_positive', sql`${t.subtotalSen} > 0`)],
);

export const poLines = pgTable(
  'po_lines',
  {
    id: id(),
    poId: bigint('po_id', { mode: 'number' }).notNull().references(() => purchaseOrders.id),
    lineNo: integer('line_no').notNull(),
    itemCode: text('item_code').notNull(),
    description: text().notNull(),
    quantityMilli: bigint('quantity_milli', { mode: 'number' }).notNull(),
    unitPriceSen: bigint('unit_price_sen', { mode: 'number' }).notNull(),
  },
  (t) => [
    unique().on(t.poId, t.lineNo),
    unique().on(t.poId, t.itemCode),
    check('po_lines_positive', sql`${t.quantityMilli} > 0 and ${t.unitPriceSen} > 0`),
  ],
);

export const invoices = pgTable(
  'invoices',
  {
    id: id(),
    status: text().$type<InvoiceStatus>().notNull(),
    version: integer().notNull().default(1),
    checks: jsonb(),
    checksHash: text('checks_hash'),

    source: text().$type<'web' | 'email'>().notNull(),
    sourceKey: text('source_key').unique(),
    originalFilename: text('original_filename').notNull(),
    fileKey: text('file_key').notNull(),
    fileSha256: text('file_sha256').notNull(),
    fileSize: integer('file_size').notNull(),

    supplierNameRaw: text('supplier_name_raw'),
    supplierId: bigint('supplier_id', { mode: 'number' }).references(() => suppliers.id),
    invoiceNumber: text('invoice_number'),
    invoiceNumberNormalized: text('invoice_number_normalized'),
    poNumber: text('po_number'),
    poId: bigint('po_id', { mode: 'number' }).references(() => purchaseOrders.id),
    invoiceDate: date('invoice_date'),
    dueDate: date('due_date'),
    currency: text(),
    taxSen: bigint('tax_sen', { mode: 'number' }),
    totalSen: bigint('total_sen', { mode: 'number' }),
    bankAccounts: text('bank_accounts').array().notNull().default(sql`'{}'::text[]`),

    attemptToken: uuid('attempt_token'),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    extractionAttempts: integer('extraction_attempts').notNull().default(0),
    failureReason: text('failure_reason'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'invoices_status',
      sql.raw(`status in (${INVOICE_STATUSES.map((s) => `'${s}'`).join(', ')})`),
    ),
    check(
      'invoices_approved_complete',
      sql`${t.status} <> 'approved' or (${t.supplierId} is not null and ${t.invoiceNumberNormalized} is not null and ${t.totalSen} is not null)`,
    ),
    uniqueIndex('invoices_approved_once')
      .on(t.supplierId, t.invoiceNumberNormalized)
      .where(sql`${t.status} = 'approved'`),
    index('invoices_identity').on(t.supplierId, t.invoiceNumberNormalized),
    index('invoices_queue').on(t.status, t.leaseUntil).where(sql`${t.status} in ('received', 'extracting')`),
    index('invoices_status_id').on(t.status, t.id.desc()),
    index('invoices_invoice_date').on(t.invoiceDate),
    index('invoices_po').on(t.poId),
  ],
);

export const invoiceLines = pgTable(
  'invoice_lines',
  {
    id: id(),
    invoiceId: bigint('invoice_id', { mode: 'number' }).notNull().references(() => invoices.id),
    lineNo: integer('line_no').notNull(),
    itemCode: text('item_code'),
    description: text(),
    quantityMilli: bigint('quantity_milli', { mode: 'number' }),
    unitPriceSen: bigint('unit_price_sen', { mode: 'number' }),
    lineTotalSen: bigint('line_total_sen', { mode: 'number' }),
    poLineId: bigint('po_line_id', { mode: 'number' }).references(() => poLines.id),
    poLineManual: integer('po_line_manual').notNull().default(0),
  },
  (t) => [unique().on(t.invoiceId, t.lineNo)],
);

export const invoiceAnomalies = pgTable(
  'invoice_anomalies',
  {
    id: id(),
    invoiceId: bigint('invoice_id', { mode: 'number' }).notNull().references(() => invoices.id),
    code: text().notNull(),
    lineNo: integer('line_no'),
    expected: text(),
    actual: text(),
    diffValue: bigint('diff_value', { mode: 'number' }),
    diffUnit: text('diff_unit').$type<'sen' | 'qty_milli'>(),
  },
  (t) => [index('invoice_anomalies_invoice').on(t.invoiceId), index('invoice_anomalies_code').on(t.code)],
);

export const llmCalls = pgTable(
  'llm_calls',
  {
    id: id(),
    invoiceId: bigint('invoice_id', { mode: 'number' }).notNull().references(() => invoices.id),
    purpose: text().notNull(),
    model: text().notNull(),
    cacheHitTokens: integer('cache_hit_tokens').notNull(),
    cacheMissTokens: integer('cache_miss_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    costMicroUsd: bigint('cost_micro_usd', { mode: 'number' }).notNull(),
    outcome: text().notNull(),
    latencyMs: integer('latency_ms').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('llm_calls_invoice').on(t.invoiceId), index('llm_calls_created').on(t.createdAt)],
);
