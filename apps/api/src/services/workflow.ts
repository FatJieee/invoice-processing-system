import type { Blocker } from '@ips/core';
import { invoices, type Db, type UserRole } from '@ips/db';
import { eq } from 'drizzle-orm';
import { writeAudit } from './audit.js';
import { ActionError } from './errors.js';
import { lockInvoices, type InvoiceRow } from './locks.js';
import { DEFAULT_APP_BASE_URL, enqueue } from './notify.js';
import { blockersOf, storedIdentity, verifyAndStore } from './verify-invoice.js';

export type Actor = { id: number; role: UserRole };

export async function loadRow(tx: Db, id: number): Promise<InvoiceRow> {
  const [row] = await tx.select().from(invoices).where(eq(invoices.id, id));
  if (!row) throw new ActionError(404, 'not_found');
  return row;
}

/**
 * Locks the invoice, and refuses unless it is still as the person saw it. `samePo` locks
 * the open invoices on its purchase order in the same statement, for a later re-check.
 */
export async function lockForAction(
  tx: Db,
  id: number,
  version: number,
  allowed: InvoiceRow['status'][],
  { samePo = false } = {},
): Promise<InvoiceRow> {
  const seen = await loadRow(tx, id);
  const rows = await lockInvoices(tx, {
    invoiceId: id,
    identities: [storedIdentity(seen)],
    poIds: [seen.poId],
    openOnPo: samePo ? seen.poId : null,
  });
  const invoice = rows.find((row) => row.id === id)!;
  if (!allowed.includes(invoice.status)) throw new ActionError(409, 'status_changed');
  if (invoice.version !== version) throw new ActionError(409, 'version_conflict');
  return invoice;
}

export function requireReason(reason: string | undefined): string {
  const trimmed = reason?.trim();
  if (!trimmed) throw new ActionError(400, 'reason_required');
  return trimmed;
}

/** Writes the new state of a locked invoice, with its audit entry. */
export async function transition(
  tx: Db,
  invoice: InvoiceRow,
  change: Partial<typeof invoices.$inferInsert> & { status: InvoiceRow['status'] },
  entry: { actorId: number; action: string; reason?: string; after?: Record<string, unknown> },
): Promise<void> {
  const current = await loadRow(tx, invoice.id);
  await tx
    .update(invoices)
    .set({ ...change, version: current.version + 1, updatedAt: new Date() })
    .where(eq(invoices.id, invoice.id));
  await writeAudit(tx, {
    invoiceId: invoice.id, actorId: entry.actorId, action: entry.action, reason: entry.reason,
    before: { status: invoice.status }, after: { status: change.status, ...entry.after },
  });
}

export async function submit(
  db: Db,
  id: number,
  version: number,
  actor: Actor,
  appBaseUrl = DEFAULT_APP_BASE_URL,
): Promise<void> {
  await db.transaction(async (tx) => {
    const invoice = await lockForAction(tx, id, version, ['ready', 'needs_review']);
    // Checked again now, so that what is submitted rests on current data.
    await verifyAndStore(tx, id);
    const blockers: Blocker[] = blockersOf(await loadRow(tx, id));
    if (blockers.length > 0) throw new ActionError(409, 'not_submittable', { blockers });
    await transition(
      tx, invoice,
      { status: 'pending_approval', submittedBy: actor.id, submissionSeq: invoice.submissionSeq + 1 },
      { actorId: actor.id, action: 'submit' },
    );
    await enqueue(tx, { type: 'pending', invoiceId: id, submissionSeq: invoice.submissionSeq + 1 }, appBaseUrl);
  });
}

export async function withdraw(db: Db, id: number, version: number, actor: Actor): Promise<void> {
  await db.transaction(async (tx) => {
    const invoice = await lockForAction(tx, id, version, ['pending_approval']);
    if (actor.role === 'manager' && invoice.submittedBy !== actor.id) throw new ActionError(403, 'forbidden');
    // Re-checking leaves a submitted invoice as it is, so it is taken back first.
    await tx
      .update(invoices)
      .set({ status: 'needs_review', version: invoice.version + 1, updatedAt: new Date() })
      .where(eq(invoices.id, id));
    // Decides between ready and needs review, which the audit log then records.
    const status = await verifyAndStore(tx, id);
    await writeAudit(tx, {
      invoiceId: id, actorId: actor.id, action: 'withdraw', before: { status: invoice.status }, after: { status },
    });
  });
}

export async function reject(
  db: Db,
  id: number,
  version: number,
  reason: string,
  actor: Actor,
  appBaseUrl = DEFAULT_APP_BASE_URL,
): Promise<void> {
  const decisionReason = requireReason(reason);
  await db.transaction(async (tx) => {
    const invoice = await lockForAction(tx, id, version, ['pending_approval']);
    await transition(
      tx, invoice,
      { status: 'rejected', decidedBy: actor.id, decidedAt: new Date(), decisionReason },
      { actorId: actor.id, action: 'reject', reason: decisionReason },
    );
    await enqueue(tx, { type: 'declined', invoiceId: id }, appBaseUrl);
    // Invoices it had made duplicates are checked again.
    await verifyAndStore(tx, id);
  });
}

/** Takes a file that should not be here out of the work. The record stays, with who and why. */
export async function discard(db: Db, id: number, version: number, reason: string, actor: Actor): Promise<void> {
  const decisionReason = requireReason(reason);
  await db.transaction(async (tx) => {
    const invoice = await lockForAction(tx, id, version, ['ready', 'needs_review']);
    await transition(
      tx, invoice,
      { status: 'discarded', decidedBy: actor.id, decidedAt: new Date(), decisionReason },
      { actorId: actor.id, action: 'discard', reason: decisionReason },
    );
    // Invoices it had made duplicates are checked again.
    await verifyAndStore(tx, id);
  });
}
