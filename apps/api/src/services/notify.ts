import { invoiceAnomalies, invoices, notifications, type Db } from '@ips/db';
import { displayNo } from '@ips/shared';
import { eq } from 'drizzle-orm';
import type { RejectReason } from '../pdf/inspect.js';

export const DEFAULT_APP_BASE_URL = 'http://127.0.0.1:5173';

export type NotifyEvent =
  | { type: 'anomaly' | 'failed' | 'declined'; invoiceId: number }
  | { type: 'pending'; invoiceId: number; submissionSeq: number }
  | { type: 'rejected'; messageId: string; attachment: number; reason: RejectReason; receivedAt: Date };

const malaysiaTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur',
});

async function blockerCodes(tx: Db, invoiceId: number): Promise<string> {
  const [row] = await tx.select({ checks: invoices.checks }).from(invoices).where(eq(invoices.id, invoiceId));
  return ((row?.checks as { blockers: string[] } | null)?.blockers ?? []).join(', ');
}

/**
 * The whole text of a message. It leaves the system, so it is built only from the system number,
 * anomaly codes, a rejection reason and a link: never from anything printed on the invoice.
 */
async function compose(tx: Db, event: NotifyEvent, baseUrl: string): Promise<{ key: string; body: string } | null> {
  if (event.type === 'rejected') {
    return {
      key: `rejected:${event.messageId}:${event.attachment}`,
      body: `An email attachment was rejected: ${event.reason}\nReceived ${malaysiaTime.format(event.receivedAt)} (Malaysia time)`,
    };
  }
  const id = event.invoiceId;
  const link = `${baseUrl}/#/invoices/${id}`;
  if (event.type === 'failed') return { key: `failed:${id}`, body: `${displayNo(id)} could not be processed\n${link}` };

  // The manager's reason is free text and may name amounts or accounts, so it is not sent.
  if (event.type === 'declined') return { key: `declined:${id}`, body: `${displayNo(id)} was rejected\n${link}` };

  const rows = await tx
    .select({ code: invoiceAnomalies.code }).from(invoiceAnomalies).where(eq(invoiceAnomalies.invoiceId, id));
  const codes = [...new Set(rows.map((row) => row.code))].sort().join(', ');
  if (event.type === 'pending') {
    return {
      key: `pending:${id}:${event.submissionSeq}`,
      body: `${displayNo(id)} is waiting for approval${codes && `: ${codes}`}\n${link}`,
    };
  }
  // Some reasons an invoice cannot be submitted have no anomaly of their own; a person is needed
  // all the same, and after an emailed invoice nobody is watching.
  const why = codes || (await blockerCodes(tx, id));
  return why ? { key: `anomaly:${id}`, body: `${displayNo(id)} needs review: ${why}\n${link}` } : null;
}

/** Queues a message in the caller's transaction, so that it exists exactly when the event does. */
export async function enqueue(tx: Db, event: NotifyEvent, baseUrl: string): Promise<void> {
  const message = await compose(tx, event, baseUrl);
  if (!message) return;
  await tx
    .insert(notifications)
    .values({
      eventKey: message.key,
      type: event.type,
      invoiceId: event.type === 'rejected' ? null : event.invoiceId,
      body: message.body,
    })
    .onConflictDoNothing({ target: notifications.eventKey });
}
