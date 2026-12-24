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
  const pool = new pg.Pool({ connectionString: url });
  const db = drizzleNode(pool, { schema });
  return { db, migrate: () => migrateNode(db, { migrationsFolder }), close: () => pool.end() };
}
