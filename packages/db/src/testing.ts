import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createDb, type Db } from './client.js';

export type TestDb = { db: Db; close(): Promise<void> };

/** A fresh migrated database: its own database on PostgreSQL, or PGlite in memory. */
export async function createTestDb(): Promise<TestDb> {
  const serverUrl = process.env.TEST_DATABASE_URL;
  if (!serverUrl) {
    const connection = await createDb('pglite:memory');
    await connection.migrate();
    return { db: connection.db, close: connection.close };
  }

  const name = `ips_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Client({ connectionString: serverUrl });
  await admin.connect();
  await admin.query(`create database ${name}`);
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const connection = await createDb(url.toString());
  await connection.migrate();
  return {
    db: connection.db,
    close: async () => {
      await connection.close();
      await admin.query(`drop database ${name} with (force)`);
      await admin.end();
    },
  };
}
