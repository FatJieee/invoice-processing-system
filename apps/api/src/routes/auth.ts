import { hashPassword, users, verifyPassword } from '@ips/db';
import { eq } from 'drizzle-orm';
import { Router } from 'express';
import type { AppDeps } from '../app.js';
import { requireSession } from '../auth/middleware.js';
import { failureLimiter } from '../auth/rate-limit.js';
import { COOKIE, createSession, endSession, readToken, SESSION_MS } from '../auth/sessions.js';

const ACCOUNT_LIMIT = 5;
const ADDRESS_LIMIT = 20;

export function authRoutes(deps: AppDeps, now: () => Date): Router {
  const router = Router();
  const limiter = failureLimiter(now);
  const cookie = { httpOnly: true, sameSite: 'lax', secure: deps.secureCookie ?? false, path: '/' } as const;
  // Checked when the account does not exist, so that both cases take the same time.
  let dummy: Promise<string> | undefined;

  router.post('/login', async (request, response) => {
    const { email, password } = (request.body ?? {}) as { email?: unknown; password?: unknown };
    if (typeof email !== 'string' || typeof password !== 'string' || email.length > 200 || password.length > 200) {
      response.status(400).json({ code: 'bad_request' });
      return;
    }
    const address = email.trim().toLowerCase();
    // Per account and address together: a limit on the account alone would let anyone lock its owner out.
    const keys = [`account:${address}|${request.ip}`, `ip:${request.ip}`] as const;
    if (limiter.blocked(keys[0], ACCOUNT_LIMIT) || limiter.blocked(keys[1], ADDRESS_LIMIT)) {
      response.status(429).json({ code: 'too_many_attempts' });
      return;
    }
    // Counted before the first await, so that guesses sent together cannot all pass the check.
    keys.forEach((key) => limiter.record(key));
    const [user] = await deps.db.select().from(users).where(eq(users.email, address));
    const stored = user?.passwordHash ?? (await (dummy ??= hashPassword('no such account')));
    const correct = await verifyPassword(password, stored);
    if (!user || !correct) {
      response.status(401).json({ code: 'bad_credentials' });
      return;
    }
    limiter.clear(keys[0]);
    limiter.undo(keys[1]);
    const token = await createSession(deps.db, user.id, now());
    response.cookie(COOKIE, token, { ...cookie, maxAge: SESSION_MS });
    response.json({ id: user.id, name: user.name, role: user.role });
  });

  router.post('/logout', async (request, response) => {
    const token = readToken(request.headers.cookie);
    if (token) await endSession(deps.db, token);
    response.clearCookie(COOKIE, cookie);
    response.status(204).end();
  });

  // For checking, after a deploy, that the visitor's own address is seen (docs/deployment.md).
  router.get('/address', requireSession(deps.db, now), (request, response) => {
    response.json({ address: request.ip });
  });

  router.get('/me', requireSession(deps.db, now), (request, response) => {
    response.json(request.user);
  });

  return router;
}
