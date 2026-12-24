import { createDb } from './client.js';
import { databaseUrl, loadDotEnv } from './env.js';

loadDotEnv();
const connection = await createDb(databaseUrl());
await connection.migrate();
await connection.close();
console.log('Migrations applied.');
