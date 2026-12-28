import path from 'node:path';
import { defineConfig } from 'drizzle-kit';

// Opens the local PGlite database in Drizzle Studio. Stop `pnpm dev` first: one process at a time.
const url = process.env.STUDIO_DATABASE_DIR ?? path.resolve(__dirname, '../../data/db');

export default defineConfig({ dialect: 'postgresql', driver: 'pglite', schema: './src/schema.ts', dbCredentials: { url } });
