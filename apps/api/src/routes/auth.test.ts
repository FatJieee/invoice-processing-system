import { sessions, users } from '@ips/db';
import { createTestDb, type TestDb } from '@ips/db/testing';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { makePdf } from '../../test/fixtures.js';
import { createUsers, ORIGIN, PASSWORD, signIn } from '../../test/session.js';
import { createApp } from '../app.js';
import { localStorage } from '../storage/local.js';

let t: TestDb;
let app: Express;
let now: Date;

beforeEach(async () => {
  t = await createTestDb();
  await createUsers(t.db);
  now = new Date('2026-12-26T08:00:00Z');
  app = createApp({ db: t.db, storage: localStorage('unused'), onUploaded: () => {}, now: () => now });
});
afterEach(() => t.close());

const login = (email: string, password: string) =>
  request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email, password });

test.each([
  ['get', '/api/invoices'],
  ['get', '/api/invoices/1'],
  ['post', '/api/invoices'],
  ['get', '/api/auth/me'],
] as const)('%s %s needs a session', async (method, url) => {
  const response = await request(app)[method](url).set('Origin', ORIGIN);
  expect(response.status).toBe(401);
});

test('signing in sets a session cookie and stores only the token hash', async () => {
  const response = await login('manager1@example.test', PASSWORD);
  expect(response.body).toEqual({ id: expect.any(Number), name: 'Manager One', role: 'manager' });
  const cookie = response.headers['set-cookie']![0]!;
  expect(cookie).toMatch(/^ips_session=[^;]+;/);
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('SameSite=Lax');
  const token = cookie.slice('ips_session='.length, cookie.indexOf(';'));
  const [stored] = await t.db.select().from(sessions);
  expect(stored!.tokenHash).not.toContain(token);
});

test('a wrong password and an unknown account look the same', async () => {
  const wrong = await login('manager1@example.test', 'not-the-password');
  const unknown = await login('nobody@example.test', 'not-the-password');
  expect([wrong.status, wrong.body]).toEqual([401, { code: 'bad_credentials' }]);
  expect([unknown.status, unknown.body]).toEqual([wrong.status, wrong.body]);
});

test('the sixth attempt after five failures is refused, until the window passes', async () => {
  for (let i = 0; i < 5; i++) await login('manager1@example.test', 'not-the-password');
  const blocked = await login('manager1@example.test', PASSWORD);
  expect([blocked.status, blocked.body]).toEqual([429, { code: 'too_many_attempts' }]);
  now = new Date(now.getTime() + 16 * 60_000);
  expect((await login('manager1@example.test', PASSWORD)).status).toBe(200);
});

test('a session ends after twelve hours, or at logout', async () => {
  const agent = await signIn(app, 'processor');
  expect((await agent.get('/api/auth/me')).body.role).toBe('processor');
  now = new Date(now.getTime() + 12 * 3_600_000 + 1);
  expect((await agent.get('/api/auth/me')).status).toBe(401);

  const again = await signIn(app, 'processor');
  expect((await again.post('/api/auth/logout')).status).toBe(204);
  expect((await again.get('/api/auth/me')).status).toBe(401);
});

test('a write from another origin, or with none, is refused', async () => {
  const foreign = await request(app).post('/api/auth/login').set('Origin', 'http://evil.example').send({});
  const none = await request(app).post('/api/auth/login').send({});
  expect([foreign.status, none.status]).toEqual([403, 403]);
});

test('a login body that is not text is a bad request', async () => {
  const response = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: ['a'], password: 1 });
  expect(response.status).toBe(400);
  expect(await t.db.select().from(users)).toHaveLength(3);
});

test('guesses sent all at once are limited too', async () => {
  const responses = await Promise.all(Array.from({ length: 12 }, () => login('manager1@example.test', 'not-the-password')));
  expect(responses.filter((r) => r.status === 401)).toHaveLength(5);
  expect(responses.filter((r) => r.status === 429)).toHaveLength(7);
});

test('successful sign-ins do not use up the limit of their address', async () => {
  for (let i = 0; i < 25; i++) expect((await login('processor@example.test', PASSWORD)).status).toBe(200);
});

test('a failed request logs no data from the error', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const failing = createApp({
    db: t.db,
    storage: { ...localStorage('unused'), put: () => Promise.reject(new Error('account 5123-4567-8901')) },
    onUploaded: () => {},
  });
  const agent = await signIn(failing, 'processor');
  const response = await agent.post('/api/invoices').attach('file', Buffer.from(await makePdf([['a']])), 'a.pdf');
  expect(response.status).toBe(500);
  expect(logged).toHaveBeenCalled();
  expect(JSON.stringify(logged.mock.calls)).not.toContain('5123');
  logged.mockRestore();
});

/** One wrong password each for twenty accounts, as seen through the given forwarding header. */
async function guess(target: Express, forwarded: (i: number) => string) {
  for (let i = 0; i < 20; i++) {
    await request(target).post('/api/auth/login').set('Origin', ORIGIN).set('X-Forwarded-For', forwarded(i))
      .send({ email: `nobody${i}@example.test`, password: 'wrong-password' });
  }
}
const signInFrom = (target: Express, forwarded: string) =>
  request(target).post('/api/auth/login').set('Origin', ORIGIN).set('X-Forwarded-For', forwarded)
    .send({ email: 'manager1@example.test', password: PASSWORD });
const hosted = (trustProxy: number) =>
  createApp({ db: t.db, storage: localStorage('unused'), onUploaded: () => {}, now: () => now, trustProxy });

test('behind a proxy, one visitor being blocked leaves the others able to sign in', async () => {
  const proxied = hosted(1);
  // Whatever a visitor writes in the header themselves, the proxy adds their real address last.
  await guess(proxied, (i) => `10.0.0.${i}, 203.0.113.7`);
  expect((await signInFrom(proxied, '10.9.9.9, 203.0.113.7')).status).toBe(429);
  expect((await signInFrom(proxied, '198.51.100.4')).status).toBe(200);
});

test('without a proxy the forwarding header is ignored', async () => {
  const direct = hosted(0);
  await guess(direct, (i) => `10.0.0.${i}`);
  expect((await signInFrom(direct, '198.51.100.4')).status).toBe(429);
});

test('wrong passwords from elsewhere do not lock a user out', async () => {
  const proxied = hosted(1);
  for (let i = 0; i < 6; i++) {
    await request(proxied).post('/api/auth/login').set('Origin', ORIGIN).set('X-Forwarded-For', '203.0.113.7')
      .send({ email: 'manager1@example.test', password: 'wrong-password' });
  }
  expect((await signInFrom(proxied, '203.0.113.7')).status).toBe(429);
  expect((await signInFrom(proxied, '198.51.100.4')).status).toBe(200);
});

test('a signed-in user can see which address the server takes them to have', async () => {
  const proxied = hosted(1);
  const cookie = (await signInFrom(proxied, '198.51.100.4')).headers['set-cookie']![0]!;
  const seen = await request(proxied).get('/api/auth/address').set('Cookie', cookie).set('X-Forwarded-For', '10.0.0.1, 198.51.100.4');
  expect(seen.body).toEqual({ address: '198.51.100.4' });
  expect((await request(proxied).get('/api/auth/address')).status).toBe(401);
});
