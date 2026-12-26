import { createHash, randomBytes } from 'node:crypto';
import { sessions, users, type Db, type UserRole } from '@ips/db';
import { and, eq, gt, lt } from 'drizzle-orm';

export const SESSION_MS = 12 * 3_600_000;
export const COOKIE = 'ips_session';
export type SessionUser = { id: number; name: string; role: UserRole };

/** Only the hash is stored, so a copy of the database cannot be used to sign in. */
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export function readToken(cookieHeader: string | undefined): string | null {
  for (const part of cookieHeader?.split(';') ?? []) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE && value) return value;
  }
  return null;
}

export async function createSession(db: Db, userId: number, now: Date): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.delete(sessions).where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, now)));
  await db.insert(sessions).values({ tokenHash: hash(token), userId, expiresAt: new Date(now.getTime() + SESSION_MS) });
  return token;
}

export async function findSessionUser(db: Db, token: string, now: Date): Promise<SessionUser | null> {
  const [user] = await db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hash(token)), gt(sessions.expiresAt, now)));
  return user ?? null;
}

export async function endSession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hash(token)));
}
