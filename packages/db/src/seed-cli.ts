import { createDb } from './client.js';
import { databaseUrl, loadDotEnv } from './env.js';
import { seed, SEED_USERS } from './seed.js';

loadDotEnv();
const connection = await createDb(databaseUrl());
const passwords = {
  processor: process.env.SEED_PROCESSOR_PASSWORD,
  manager1: process.env.SEED_MANAGER1_PASSWORD,
  manager2: process.env.SEED_MANAGER2_PASSWORD,
};
await seed(connection.db, passwords);
await connection.close();
console.log('Seed data loaded.');
for (const { key, email } of SEED_USERS) {
  console.log(passwords[key] ? `User ${email} is ready.` : `User ${email} skipped: no password set.`);
}
