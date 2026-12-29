import { invoiceAnomalies, invoices, type Db } from '@ips/db';
import { and, asc, eq, ne } from 'drizzle-orm';
import { ActionError } from './errors.js';
import { involvedUsers } from './read-invoices.js';
import { blockersOf, verifyAndStore } from './verify-invoice.js';
import { loadRow, lockForAction, transition, type Actor } from './workflow.js';

export type Approval = { version: number; checksHash: string; reason?: string };

const isUniqueViolation = (error: unknown) =>
  (error as { cause?: { code?: string } }).cause?.code === '23505';

/**
 * SDD 7.1. `changed` means the checks no longer say what the manager saw: the new
 * result is kept and nothing is approved.
 */
export async function approve(db: Db, id: number, approval: Approval, actor: Actor): Promise<{ changed: boolean }> {
  if (actor.role !== 'manager') throw new ActionError(403, 'forbidden');
  try {
    return await db.transaction(async (tx) => {
      const invoice = await lockForAction(tx, id, approval.version, ['pending_approval'], { samePo: true });
      if ((await involvedUsers(tx, id)).includes(actor.id)) throw new ActionError(403, 'self_approval');

      await verifyAndStore(tx, id);
      const fresh = await loadRow(tx, id);
      if (fresh.checksHash !== approval.checksHash) return { changed: true };

      const blockers = blockersOf(fresh);
      if (blockers.length > 0) throw new ActionError(409, 'not_submittable', { blockers });
      const [approved] = await tx
        .select({ id: invoices.id })
        .from(invoices)
        .where(
          and(
            eq(invoices.supplierId, fresh.supplierId!),
            eq(invoices.invoiceNumberNormalized, fresh.invoiceNumberNormalized!),
            eq(invoices.status, 'approved'),
            ne(invoices.id, id),
          ),
        );
      if (approved) throw new ActionError(409, 'already_approved');

      const anomalies = await tx
        .select().from(invoiceAnomalies).where(eq(invoiceAnomalies.invoiceId, id)).orderBy(asc(invoiceAnomalies.id));
      const reason = approval.reason?.trim() || undefined;
      if (anomalies.length > 0 && !reason) throw new ActionError(400, 'reason_required');

      await transition(
        tx, invoice,
        { status: 'approved', decidedBy: actor.id, decidedAt: new Date(), decisionReason: reason ?? null },
        {
          actorId: actor.id, action: 'approve', reason,
          after: {
            anomalies: anomalies.map((a) => ({
              code: a.code, lineNo: a.lineNo, expected: a.expected, actual: a.actual,
              diffValue: a.diffValue, diffUnit: a.diffUnit,
            })),
          },
        },
      );
      // Others with this number are now duplicates, and others on its order have less left to bill.
      await verifyAndStore(tx, id, { samePo: true });
      return { changed: false };
    });
  } catch (error) {
    // The database has the last word on approving a number once.
    if (isUniqueViolation(error)) throw new ActionError(409, 'already_approved');
    throw error;
  }
}
