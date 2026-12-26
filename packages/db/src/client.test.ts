import { sql } from 'drizzle-orm';
import pg from 'pg';
import { describe, expect, test, vi } from 'vitest';
import { createDb } from './client.js';

const url = process.env.TEST_DATABASE_URL;

// PGlite has no server, so there is nothing to leave open without PostgreSQL.
describe.skipIf(!url)('closing a PostgreSQL connection pool', () => {
  test('has ended every connection when it returns', async () => {
    let opened = 0;
    let ended = 0;
    const connect = pg.Client.prototype.connect;
    const spy = vi.spyOn(pg.Client.prototype, 'connect').mockImplementation(function (this: pg.Client, ...args: unknown[]) {
      opened++;
      this.once('end', () => ended++);
      return (connect as (...a: unknown[]) => never).apply(this, args);
    });
    try {
      const connection = await createDb(url!);
      await Promise.all(Array.from({ length: 8 }, () => connection.db.execute(sql`select pg_sleep(0.01)`)));
      await connection.close();
      expect(opened).toBeGreaterThan(1);
      expect(ended).toBe(opened);
    } finally {
      spy.mockRestore();
    }
  });
});
