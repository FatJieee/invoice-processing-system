import { files, type Db } from '@ips/db';
import { eq, sql } from 'drizzle-orm';
import { ActionError } from '../services/errors.js';
import { checkKey } from './key.js';
import type { FileStorage } from './local.js';

/** Below the 1 GB of the free plan, so that the rest of the data always has room. */
const MAX_STORED_BYTES = 700 * 1024 * 1024;

/** For a host that keeps no files between restarts. */
export function databaseStorage(db: Db, limit = MAX_STORED_BYTES): FileStorage {
  return {
    async put(key, bytes) {
      // Keys are content hashes, so an existing row already holds these bytes.
      const [existing] = await db.select({ key: files.key }).from(files).where(eq(files.key, checkKey(key)));
      if (existing) return;
      const [stored] = await db.select({ total: sql<string>`coalesce(sum(octet_length(${files.bytes})), 0)` }).from(files);
      // A full database stops far more than uploads: sign-in and the next start write to it too.
      if (Number(stored!.total) + bytes.length > limit) throw new ActionError(507, 'storage_full');
      await db.insert(files).values({ key, bytes: Buffer.from(bytes) }).onConflictDoNothing();
    },
    async get(key) {
      const [row] = await db.select({ bytes: files.bytes }).from(files).where(eq(files.key, checkKey(key)));
      if (!row) throw new Error('No file stored under this key');
      return row.bytes;
    },
  };
}
