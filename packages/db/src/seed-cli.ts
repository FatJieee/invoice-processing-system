import { createDb } from './client.js';
import { databaseUrl, loadDotEnv, seedPasswords } from './env.js';
import { seed, SEED_USERS } from './seed.js';

loadDotEnv();
try {
  const passwords = seedPasswords();
  const connection = await createDb(databaseUrl());
  await seed(connection.db, passwords);
  await connection.close();
  console.log('Seed data loaded.');
  for (const { key, email } of SEED_USERS) {
    console.log(passwords[key] ? `User ${email} is ready.` : `User ${email} skipped: no password set.`);
  }
} catch (error) {
  // A query error repeats its values, password hashes among them.
  const { message, name, cause } = error as Error & { query?: string; cause?: { code?: string } };
  console.error('Seeding failed:', 'query' in (error as object) ? `${name} ${cause?.code ?? ''}` : message);
  process.exit(1);
}
