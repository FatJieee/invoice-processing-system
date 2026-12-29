import { EventEmitter } from 'node:events';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { describe, expect, test, vi } from 'vitest';
import { createDb, createPool } from './client.js';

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

test('a connection the database drops while idle does not end the process', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const pool = createPool('postgres://user:secret@localhost:1/none');
  expect(() => pool.emit('error', new Error('terminating connection, password secret'))).not.toThrow();
  expect(log.mock.calls.flat().join(' ')).not.toContain('secret');
  log.mockRestore();
  await pool.end();
});

test('a bad address is refused without repeating it', () => {
  let error: unknown;
  try {
    createPool('postgres://user:secret@[broken');
  } catch (caught) {
    error = caught;
  }
  expect((error as Error).message).toBe('DATABASE_URL is not a valid database address');
  expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('secret');
});

test('a connection lost while a transaction holds it does not end the process', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const pool = createPool('postgres://user:secret@localhost:1/none');
  // The pool stops listening to a client it has handed out; this is what is left.
  const client = new EventEmitter();
  pool.emit('connect', client as unknown as pg.PoolClient);
  expect(() => client.emit('error', new Error('Connection terminated unexpectedly'))).not.toThrow();
  log.mockRestore();
  await pool.end();
});
