import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { auditLogs, invoices, users } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
import type { Express } from 'express';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { makePdf } from '../../test/fixtures.js';
import { createUsers, signIn } from '../../test/session.js';
import { createApp } from '../app.js';
import { localStorage } from '../storage/local.js';

let t: TestDb;
let dir: string;
let app: Express;
let kicks: number;
let agent: Awaited<ReturnType<typeof signIn>>;

beforeEach(async () => {
  t = await createTestDb();
  dir = mkdtempSync(path.join(tmpdir(), 'ips-upload-'));
  kicks = 0;
  app = createApp({ db: t.db, storage: localStorage(dir), onUploaded: () => kicks++ });
  await createUsers(t.db);
  agent = await signIn(app, 'processor');
});
afterEach(async () => {
  await t.close();
  rmSync(dir, { recursive: true, force: true });
});

const upload = (bytes: Uint8Array, name = 'invoice.pdf') =>
  agent.post('/api/invoices').attach('file', Buffer.from(bytes), name);

test('a PDF becomes a received invoice and wakes the worker', async () => {
  const pdf = await makePdf([['Invoice']]);
  const response = await upload(pdf);

  expect(response.status).toBe(201);
  expect(response.body.displayNo).toBe(`INV-${String(response.body.id).padStart(6, '0')}`);
  const [row] = await t.db.select().from(invoices);
  const sha = createHash('sha256').update(pdf).digest('hex');
  expect(row).toMatchObject({
    status: 'received', source: 'web', originalFilename: 'invoice.pdf',
    fileKey: `pdf/${sha}.pdf`, fileSha256: sha, fileSize: pdf.length,
  });
  expect(new Uint8Array(await localStorage(dir).get(row!.fileKey))).toEqual(pdf);
  expect(kicks).toBe(1);
});

test('a text file renamed to .pdf is refused and nothing is recorded', async () => {
  const response = await upload(new TextEncoder().encode('hello'));
  expect(response.status).toBe(422);
  expect(response.body).toEqual({ code: 'not_pdf' });
  expect(await t.db.select().from(invoices)).toEqual([]);
  expect(kicks).toBe(0);
});

test('a file over 10 MB is refused', async () => {
  const response = await upload(new Uint8Array(11 * 1024 * 1024));
  expect(response.status).toBe(413);
  expect(response.body).toEqual({ code: 'too_large' });
});

test('a request without a file is a bad request', async () => {
  const response = await agent.post('/api/invoices').field('note', 'x');
  expect(response.status).toBe(400);
});

test('a second file field is a bad request', async () => {
  const response = await upload(await makePdf([['a']])).attach('other', Buffer.from('x'), 'x.pdf');
  expect(response.status).toBe(400);
});

test('uploading the same file twice makes two invoices', async () => {
  const pdf = await makePdf([['Invoice']]);
  await upload(pdf);
  await upload(pdf);
  expect(await t.db.select().from(invoices)).toHaveLength(2);
});

test('keeps a non-ASCII file name intact', async () => {
  await upload(await makePdf([['a']]), 'facture-été.pdf');
  const [row] = await t.db.select().from(invoices);
  expect(row!.originalFilename).toBe('facture-été.pdf');
});

test('records who uploaded it, and says so in the audit log', async () => {
  const response = await upload(await makePdf([['a']]));
  const [clerk] = (await t.db.select().from(users)).filter((u) => u.role === 'processor');
  const [row] = await t.db.select().from(invoices);
  expect(row!.uploadedBy).toBe(clerk!.id);
  expect(await t.db.select().from(auditLogs)).toMatchObject([
    { invoiceId: response.body.id, actorId: clerk!.id, action: 'upload', after: { status: 'received' } },
  ]);
});
