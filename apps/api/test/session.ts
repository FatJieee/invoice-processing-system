import { seed, type Db } from '@ips/db';
import type { Express } from 'express';
import request from 'supertest';

export const ORIGIN = 'http://127.0.0.1:5173';
export const PASSWORD = 'test-password-1';
export type TestUser = 'processor' | 'manager1' | 'manager2';

/** Seeds the reference data and the three users. */
export const createUsers = (db: Db) =>
  seed(db, { processor: PASSWORD, manager1: PASSWORD, manager2: PASSWORD });

/** A signed-in client that keeps its cookie and sends an allowed Origin. */
export async function signIn(app: Express, user: TestUser) {
  const agent = request.agent(app).set('Origin', ORIGIN);
  const response = await agent.post('/api/auth/login').send({ email: `${user}@example.test`, password: PASSWORD });
  if (response.status !== 200) throw new Error(`Sign in failed: ${response.status}`);
  return agent;
}
