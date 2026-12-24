import { createDb } from './client.js';
import { databaseUrl, loadDotEnv } from './env.js';
import { seed } from './seed.js';

loadDotEnv();
const connection = await createDb(databaseUrl());
await seed(connection.db);
await connection.close();
console.log('Seed data loaded.');
