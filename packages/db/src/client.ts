import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzleNode } from 'drizzle-orm/node-postgres';
import { migrate as migrateNode } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import * as schema from './schema.js';

/** Works for both drivers, and for a transaction handle. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export const repoRoot = path.resolve(import.meta.dirname, '../../..');
const migrationsFolder = path.resolve(import.meta.dirname, '../migrations');

export type Connection = { db: Db; migrate(): Promise<void>; close(): Promise<void> };

export async function createDb(url: string): Promise<Connection> {
  if (url.startsWith('pglite:')) {
    const target = url.slice('pglite:'.length);
    let dir: string | undefined;
    if (target !== 'memory') {
      dir = path.resolve(repoRoot, target);
      mkdirSync(dir, { recursive: true });
    }
    const client = await PGlite.create(dir);
    const db = drizzlePglite(client, { schema });
    return { db, migrate: () => migratePglite(db, { migrationsFolder }), close: () => client.close() };
  }
  const pool = createPool(url);
  const db = drizzleNode(pool, { schema });
  return { db, migrate: () => migrateNode(db, { migrationsFolder }), close: closer(pool) };
}

export function createPool(url: string): pg.Pool {
  // Checked here because the library's own error prints the whole address, password included.
  if (!URL.canParse(url)) throw new Error('DATABASE_URL is not a valid database address');
  const pool = new pg.Pool({ connectionString: url });
  // A hosted database drops idle connections when it sleeps. Unheard, this would end the process;
  // the pool opens a new connection for the next query.
  const lost = (error: Error) => console.error('Database connection lost:', error.name);
  pool.on('error', lost);
  // The pool stops listening while a transaction holds a connection; the query itself still fails.
  pool.on('connect', (client) => client.on('error', lost));
  return pool;
}

/**
 * `pool.end()` returns while the connections are still closing, and anything done to the
 * database then, such as dropping it, cuts them off with an error nobody can catch.
 */
function closer(pool: pg.Pool): () => Promise<void> {
  const open = new Set<Promise<void>>();
  pool.on('connect', (client) => {
    const closed: Promise<void> = new Promise<void>((resolve) => client.once('end', () => resolve())).then(
      () => void open.delete(closed),
    );
    open.add(closed);
  });
  return async () => {
    await pool.end();
    await Promise.all(open);
  };
}
