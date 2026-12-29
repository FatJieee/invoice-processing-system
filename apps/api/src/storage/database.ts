import { files, type Db } from '@ips/db';
import { eq } from 'drizzle-orm';
import { checkKey } from './key.js';
import type { FileStorage } from './local.js';

/** For a host that keeps no files between restarts. */
export function databaseStorage(db: Db): FileStorage {
  return {
    async put(key, bytes) {
      // Keys are content hashes, so an existing row already holds these bytes.
      await db.insert(files).values({ key: checkKey(key), bytes: Buffer.from(bytes) }).onConflictDoNothing();
    },
    async get(key) {
      const [row] = await db.select({ bytes: files.bytes }).from(files).where(eq(files.key, checkKey(key)));
      if (!row) throw new Error('No file stored under this key');
      return row.bytes;
    },
  };
}
