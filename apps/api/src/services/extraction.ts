import { randomUUID } from 'node:crypto';
import { normalizeInvoiceNumber, type InvoiceData } from '@ips/core';
import { invoiceLines, invoices, llmCalls, type Db } from '@ips/db';
import { parseExtraction } from '@ips/shared';
import { and, eq, gte, lt, sql } from 'drizzle-orm';
import type { CallResult, InvoiceExtractor } from '../llm/extractor.js';
import { costMicroUsd } from '../llm/pricing.js';
import { inspectPdf } from '../pdf/inspect.js';
import type { FileStorage } from '../storage/local.js';
import { writeAudit } from './audit.js';
import { lockInvoices } from './locks.js';
import { DEFAULT_APP_BASE_URL, enqueue } from './notify.js';
import { loadPo, resolveIdentity, verifyAndStore } from './verify-invoice.js';

export const LEASE_MS = 5 * 60_000;
const MAX_CLAIMS = 2;
const TRANSPORT_DELAYS_MS = [1000, 4000, 16000];
const MAX_BAD_OUTPUTS = 2;

export type FailureReason =
  | 'no_text' | 'invalid_output' | 'llm_unavailable' | 'llm_rejected'
  | 'not_invoice' | 'multiple_invoices' | 'interrupted' | 'file_unreadable';

export type Claim = { id: number; attemptToken: string };

export type ExtractionDeps = {
  db: Db;
  storage: FileStorage;
  extractor: InvoiceExtractor;
  /** The configured model: used for pricing, since a served model may report another name. */
  model: string;
  sleep(ms: number): Promise<void>;
  now(): Date;
  /** Where review links in notifications point. */
  appBaseUrl?: string;
};

const leaseFrom = (now: Date) => new Date(now.getTime() + LEASE_MS);

export async function claimNext(db: Db, now: Date, appBaseUrl = DEFAULT_APP_BASE_URL): Promise<Claim | null> {
  const expired = and(eq(invoices.status, 'extracting'), lt(invoices.leaseUntil, now));
  await db.transaction(async (tx) => {
    const rows = await tx
      .update(invoices)
      .set({
        status: 'needs_review', failureReason: 'interrupted', attemptToken: null, leaseUntil: null,
        version: sql`${invoices.version} + 1`, updatedAt: now,
      })
      .where(and(expired, gte(invoices.extractionAttempts, MAX_CLAIMS)))
      .returning({ id: invoices.id });
    for (const { id } of rows) await recordFailure(tx, id, 'interrupted', appBaseUrl);
  });

  const attemptToken = randomUUID();
  const next = sql`(
    select ${invoices.id} from ${invoices}
    where ${invoices.status} = 'received' or (${expired})
    order by ${invoices.id} limit 1
    for update skip locked
  )`;
  const [row] = await db
    .update(invoices)
    .set({
      status: 'extracting', attemptToken, leaseUntil: leaseFrom(now),
      extractionAttempts: sql`${invoices.extractionAttempts} + 1`, updatedAt: now,
    })
    .where(sql`${invoices.id} = ${next}`)
    .returning({ id: invoices.id });
  return row ? { id: row.id, attemptToken } : null;
}

const owned = (claim: Claim) =>
  and(eq(invoices.id, claim.id), eq(invoices.attemptToken, claim.attemptToken), eq(invoices.status, 'extracting'));

/** History entry and notification for an invoice handed to a person. */
async function recordFailure(tx: Db, invoiceId: number, failureReason: FailureReason, appBaseUrl: string) {
  await writeAudit(tx, {
    invoiceId, actorId: null, action: 'extraction_failed',
    before: { status: 'extracting' }, after: { status: 'needs_review', failureReason },
  });
  await enqueue(tx, { type: 'failed', invoiceId }, appBaseUrl);
}

async function fail(deps: ExtractionDeps, claim: Claim, reason: FailureReason): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const rows = await tx
      .update(invoices)
      .set({
        status: 'needs_review', failureReason: reason, attemptToken: null, leaseUntil: null,
        version: sql`${invoices.version} + 1`, updatedAt: deps.now(),
      })
      .where(owned(claim))
      .returning({ id: invoices.id });
    if (rows.length > 0) await recordFailure(tx, claim.id, reason, deps.appBaseUrl ?? DEFAULT_APP_BASE_URL);
  });
}

/** False when another worker has taken the invoice over. */
async function renewLease(deps: ExtractionDeps, claim: Claim): Promise<boolean> {
  const rows = await deps.db
    .update(invoices)
    .set({ leaseUntil: leaseFrom(deps.now()) })
    .where(owned(claim))
    .returning({ id: invoices.id });
  return rows.length === 1;
}

async function recordCall(deps: ExtractionDeps, claim: Claim, result: CallResult, outcome: string): Promise<void> {
  const usage = result.kind === 'content' ? result.usage : { cacheHit: 0, cacheMiss: 0, output: 0 };
  await deps.db.insert(llmCalls).values({
    invoiceId: claim.id,
    purpose: 'extract',
    model: result.kind === 'content' ? result.model : deps.model,
    cacheHitTokens: usage.cacheHit,
    cacheMissTokens: usage.cacheMiss,
    outputTokens: usage.output,
    costMicroUsd: costMicroUsd(deps.model, usage, deps.now()),
    outcome,
    latencyMs: result.latencyMs,
  });
}

async function save(
  deps: ExtractionDeps,
  claim: Claim,
  data: InvoiceData,
  failureReason: FailureReason | null,
): Promise<void> {
  const invoiceNumberNormalized = data.invoiceNumber ? normalizeInvoiceNumber(data.invoiceNumber) : null;
  await deps.db.transaction(async (tx) => {
    const identity = await resolveIdentity(tx, {
      supplierManual: false, supplierId: null, supplierNameRaw: data.supplierName, invoiceNumberNormalized,
    });
    const po = await loadPo(tx, data.poNumber);
    await lockInvoices(tx, { invoiceId: claim.id, identities: [identity], poIds: [po?.id] });
    const rows = await tx
      .update(invoices)
      .set({
        supplierNameRaw: data.supplierName,
        invoiceNumber: data.invoiceNumber,
        invoiceNumberNormalized,
        poNumber: data.poNumber,
        invoiceDate: data.invoiceDate,
        dueDate: data.dueDate,
        currency: data.currency,
        taxSen: data.taxSen,
        totalSen: data.totalSen,
        bankAccounts: data.bankAccounts,
        failureReason,
        attemptToken: null,
        leaseUntil: null,
      })
      .where(owned(claim))
      .returning({ id: invoices.id });
    if (rows.length === 0) return;

    await tx.delete(invoiceLines).where(eq(invoiceLines.invoiceId, claim.id));
    if (data.lines.length > 0) {
      await tx.insert(invoiceLines).values(data.lines.map((line) => ({ ...line, invoiceId: claim.id })));
    }
    const status = await verifyAndStore(tx, claim.id);
    await writeAudit(tx, {
      invoiceId: claim.id, actorId: null, action: 'extracted',
      before: { status: 'extracting' }, after: { status, failureReason },
    });
    await enqueue(
      tx, { type: failureReason ? 'failed' : 'anomaly', invoiceId: claim.id }, deps.appBaseUrl ?? DEFAULT_APP_BASE_URL,
    );
  });
}

export async function runExtraction(deps: ExtractionDeps, claim: Claim): Promise<void> {
  const [invoice] = await deps.db.select().from(invoices).where(owned(claim));
  if (!invoice) return;

  let pages: string[];
  try {
    const inspection = await inspectPdf(await deps.storage.get(invoice.fileKey));
    if (!inspection.ok) return await fail(deps, claim, 'file_unreadable');
    pages = inspection.pages;
  } catch {
    return await fail(deps, claim, 'file_unreadable');
  }
  // A page with no text would be read only in part, so the whole invoice goes to a person.
  if (pages.some((page) => page.trim() === '')) return await fail(deps, claim, 'no_text');

  let transportFailures = 0;
  let badOutputs = 0;
  for (;;) {
    if (!(await renewLease(deps, claim))) return;
    const result = await deps.extractor.call(pages);

    if (result.kind === 'error') {
      await recordCall(deps, claim, result, 'transport_error');
      console.error(`Invoice ${claim.id}: model call failed: ${result.message}`);
      if (!result.retryable) return await fail(deps, claim, 'llm_rejected');
      const delay = TRANSPORT_DELAYS_MS[transportFailures++];
      if (delay === undefined) return await fail(deps, claim, 'llm_unavailable');
      await deps.sleep(delay);
      continue;
    }

    // Anything but a normal stop may be cut short, so it is not parsed at all.
    const parsed = result.finishReason === 'stop' ? parseExtraction(result.content) : null;
    await recordCall(deps, claim, result, parsed?.ok ? 'ok' : 'invalid_output');
    if (parsed?.ok) {
      const reason = !parsed.isInvoice ? 'not_invoice' : parsed.multiple ? 'multiple_invoices' : null;
      return await save(deps, claim, parsed.data, reason);
    }
    if (++badOutputs >= MAX_BAD_OUTPUTS) return await fail(deps, claim, 'invalid_output');
  }
}
