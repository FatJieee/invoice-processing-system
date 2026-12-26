import type { Db, UserRole } from '@ips/db';
import type { RequestHandler } from 'express';
import { findSessionUser, readToken, type SessionUser } from './sessions.js';

declare global {
  // Express publishes its request type through this namespace for exactly this purpose.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** A browser always names the page a write comes from, so another website cannot act as the user. */
export const checkOrigin =
  (allowed: string[]): RequestHandler =>
  (request, response, next) => {
    if (SAFE_METHODS.has(request.method) || allowed.includes(request.headers.origin ?? '')) return next();
    response.status(403).json({ code: 'bad_origin' });
  };

export const requireSession =
  (db: Db, now: () => Date): RequestHandler =>
  async (request, response, next) => {
    const token = readToken(request.headers.cookie);
    const user = token ? await findSessionUser(db, token, now()) : null;
    if (!user) {
      response.status(401).json({ code: 'unauthenticated' });
      return;
    }
    request.user = user;
    next();
  };

export const requireRole =
  (role: UserRole): RequestHandler =>
  (request, response, next) => {
    if (request.user?.role === role) return next();
    response.status(403).json({ code: 'forbidden' });
  };
