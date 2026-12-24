import { randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface FileStorage {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
}

const SAFE_KEY = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_.-]+)*$/;

export function localStorage(dir: string): FileStorage {
  const resolve = (key: string) => {
    if (!SAFE_KEY.test(key) || key.includes('..')) throw new Error('Invalid storage key');
    return path.join(dir, key);
  };
  const exists = (file: string) => access(file).then(() => true, () => false);

  return {
    async put(key, bytes) {
      const target = resolve(key);
      await mkdir(path.dirname(target), { recursive: true });
      // Keys are content hashes, so an existing file already holds these bytes.
      if (await exists(target)) return;
      const partial = `${target}.${randomUUID()}.tmp`;
      await writeFile(partial, bytes);
      try {
        await rename(partial, target);
      } catch (error) {
        await rm(partial, { force: true });
        if (!(await exists(target))) throw error;
      }
    },
    async get(key) {
      return readFile(resolve(key));
    },
  };
}
