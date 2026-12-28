import { notifications, type Db } from '@ips/db';
import { and, asc, eq, lte } from 'drizzle-orm';

export type SendResult = { ok: true } | { ok: false; code: string; retryAfterSec?: number };

const RETRY_DELAYS_MIN = [1, 5, 15, 60, 360];
const BATCH = 20;

/**
 * Sends the messages that are due, oldest first. Only one process runs this, one run at a
 * time; a crash between sending and marking sends that message once more.
 */
export async function sendDue(db: Db, send: (text: string) => Promise<SendResult>, now: Date): Promise<void> {
  const due = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.status, 'pending'), lte(notifications.nextAttemptAt, now)))
    .orderBy(asc(notifications.id))
    .limit(BATCH);

  for (const message of due) {
    const result = await send(message.body);
    const attempts = message.attempts + 1;
    if (result.ok) {
      await db.update(notifications).set({ status: 'sent', attempts, sentAt: now }).where(eq(notifications.id, message.id));
      continue;
    }
    const delayMin = RETRY_DELAYS_MIN[message.attempts];
    console.error(`Notification ${message.id} not sent: ${result.code}${delayMin === undefined ? ', giving up' : ''}`);
    const wait = Math.max((delayMin ?? 0) * 60, result.retryAfterSec ?? 0) * 1000;
    await db
      .update(notifications)
      .set(
        delayMin === undefined
          ? { status: 'failed', attempts }
          : { attempts, nextAttemptAt: new Date(now.getTime() + wait) },
      )
      .where(eq(notifications.id, message.id));
  }
}
