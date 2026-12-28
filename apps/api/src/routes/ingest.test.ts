import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { auditLogs, invoices, notifications } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
import { eq } from 'drizzle-orm';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { makePdf } from '../../test/fixtures.js';
import { createUsers, signIn } from '../../test/session.js';
import { createApp } from '../app.js';
import { localStorage } from '../storage/local.js';

const KEY = 'test-ingest-key-0123456789-abcdefghij';

let t: TestDb;
let app: Express;
let dir: string;
let kicks: number;
let pdf: Buffer;

beforeEach(async () => {
  t = await createTestDb();
  await createUsers(t.db);
  dir = mkdtempSync(path.join(tmpdir(), 'ips-ingest-'));
  kicks = 0;
  app = createApp({ db: t.db, storage: localStorage(dir), onUploaded: () => void kicks++, ingestKey: KEY });
  pdf = Buffer.from(await makePdf([['Invoice']]));
});
afterEach(async () => {
  await t.close();
  rmSync(dir, { recursive: true, force: true });
});

type Post = { key?: string | null; bytes?: Buffer; messageId?: string; attachment?: number; to?: Express };
function post({ key = KEY, bytes = pdf, messageId = 'msg-1', attachment = 1, to = app }: Post = {}) {
  const call = request(to).post('/api/ingest');
  if (key !== null) call.set('Authorization', `Bearer ${key}`);
  return call
    .field('messageId', messageId)
    .field('attachmentNumber', String(attachment))
    .attach('file', bytes, 'mail.pdf');
}
const stored = () => readdirSync(dir).length;
const rows = () => t.db.select().from(invoices);

describe('who may deliver', () => {
  test.each([['no key', null], ['a wrong key', `${KEY}x`], ['an empty key', '']])('%s is refused', async (_n, key) => {
    expect((await post({ key })).status).toBe(401);
    expect(await rows()).toEqual([]);
    expect(stored()).toBe(0);
  });

  test('with no key configured, nothing gets in', async () => {
    const closed = createApp({ db: t.db, storage: localStorage(dir), onUploaded: () => {} });
    expect((await post({ to: closed })).status).toBe(401);
    expect((await post({ to: closed, key: 'undefined' })).status).toBe(401);
    expect(stored()).toBe(0);
  });

  test('a signed-in person is not the intake key, and the key is not a sign-in', async () => {
    const agent = await signIn(app, 'processor');
    const response = await agent.post('/api/ingest').field('messageId', 'm').field('attachmentNumber', '1').attach('file', pdf, 'a.pdf');
    expect(response.status).toBe(401);
    expect((await request(app).get('/api/invoices').set('Authorization', `Bearer ${KEY}`)).status).toBe(401);
  });
});

test('the same attachment delivered twice is one invoice', async () => {
  const first = await post();
  const second = await post();

  expect(first.status).toBe(201);
  expect(second.status).toBe(200);
  expect(second.body).toEqual(first.body);
  expect(first.body).toEqual({ id: expect.any(Number), displayNo: expect.stringMatching(/^INV-\d{6}$/) });
  expect(await rows()).toMatchObject([{ source: 'email', uploadedBy: null, status: 'received', originalFilename: 'mail.pdf' }]);
  expect(await t.db.select().from(auditLogs)).toMatchObject([{ action: 'receive_email', actorId: null }]);
  expect(kicks).toBe(1);
});

test('the same file in another email is a second invoice', async () => {
  await post();
  expect((await post({ messageId: 'msg-2' })).status).toBe(201);
  expect(await rows()).toHaveLength(2);
});

test('a rejected attachment is announced once, without creating an invoice', async () => {
  const bytes = Buffer.from('not a pdf');
  for (let i = 0; i < 2; i++) {
    const response = await post({ bytes, attachment: 2 });
    expect(response.status).toBe(422);
    expect(response.body).toEqual({ code: 'not_pdf' });
  }
  expect(await rows()).toEqual([]);
  const queued = await t.db.select().from(notifications);
  expect(queued).toMatchObject([{ eventKey: 'rejected:msg-1:2', type: 'rejected', invoiceId: null }]);
  expect(queued[0]!.body).toMatch(/^An email attachment was rejected: not_pdf\nReceived \d{2}\/\d{2}\/\d{4}, \d{2}:\d{2} \(Malaysia time\)$/);
});

test('an attachment over the size limit is still announced', async () => {
  const response = await post({ bytes: Buffer.alloc(11 * 1024 * 1024, 1) });
  expect(response.status).toBe(413);
  expect(await t.db.select().from(notifications).where(eq(notifications.eventKey, 'rejected:msg-1:1'))).toHaveLength(1);
});

test.each<[string, Post]>([
  ['an empty message id', { messageId: '' }],
  ['a message id with other characters', { messageId: 'a:b c' }],
  ['attachment number 0', { attachment: 0 }],
])('%s is a bad request', async (_name, change) => {
  expect((await post(change)).status).toBe(400);
  expect(await rows()).toEqual([]);
});

test.skipIf(!process.env.TEST_DATABASE_URL)('ten deliveries at once make one invoice', async () => {
  const responses = await Promise.all(Array.from({ length: 10 }, () => post()));
  expect(responses.map((r) => r.status).filter((s) => s === 201)).toHaveLength(1);
  expect(new Set(responses.map((r) => r.body.id)).size).toBe(1);
  expect(await rows()).toHaveLength(1);
});

test('an attachment larger than mail usually carries is still announced', async () => {
  const response = await post({ bytes: Buffer.alloc(45 * 1024 * 1024, 1) });
  expect(response.status).toBe(413);
  expect(await t.db.select().from(notifications)).toMatchObject([{ eventKey: 'rejected:msg-1:1' }]);
});
