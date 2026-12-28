import { notifications } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
import { asc } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { sendDue, type SendResult } from './send-queue.js';

let t: TestDb;
const START = new Date('2026-12-28T12:00:00Z');
const after = (minutes: number, from = START) => new Date(from.getTime() + minutes * 60_000);

beforeEach(async () => {
  t = await createTestDb();
});
afterEach(() => t.close());

const add = (eventKey: string, nextAttemptAt = START) =>
  t.db.insert(notifications).values({ eventKey, type: 'failed', body: eventKey, nextAttemptAt });
const rows = () => t.db.select().from(notifications).orderBy(asc(notifications.id));

function sender(results: SendResult[] = []) {
  const sent: string[] = [];
  return {
    sent,
    send: async (text: string): Promise<SendResult> => {
      sent.push(text);
      return results.shift() ?? { ok: true };
    },
  };
}

test('a due message is sent once', async () => {
  await add('a');
  const { send, sent } = sender();
  await sendDue(t.db, send, START);
  await sendDue(t.db, send, after(60));
  expect(sent).toEqual(['a']);
  expect((await rows())[0]).toMatchObject({ status: 'sent', sentAt: START });
});

test('failures back off, and the sixth gives up', async () => {
  await add('a');
  const { send, sent } = sender(Array.from({ length: 6 }, () => ({ ok: false as const, code: 'HTTP 500' })));
  let now = START;
  for (const minutes of [1, 5, 15, 60, 360]) {
    await sendDue(t.db, send, now);
    const [row] = await rows();
    expect(row).toMatchObject({ status: 'pending', nextAttemptAt: after(minutes, now) });
    now = row!.nextAttemptAt;
  }
  await sendDue(t.db, send, now);
  expect((await rows())[0]).toMatchObject({ status: 'failed', attempts: 6 });
  await sendDue(t.db, send, after(10_000, now));
  expect(sent).toHaveLength(6);
});

test("Telegram's own waiting time is honoured when longer", async () => {
  await add('a');
  await sendDue(t.db, sender([{ ok: false, code: 'HTTP 429', retryAfterSec: 600 }]).send, START);
  expect((await rows())[0]!.nextAttemptAt).toEqual(after(10));
});

test('a row not yet due waits, and one failure does not stop the next', async () => {
  await add('a');
  await add('b');
  await add('later', after(5));
  const { send, sent } = sender([{ ok: false, code: 'HTTP 500' }]);
  await sendDue(t.db, send, START);
  expect(sent).toEqual(['a', 'b']);
  expect((await rows()).map((r) => r.status)).toEqual(['pending', 'sent', 'pending']);
});
