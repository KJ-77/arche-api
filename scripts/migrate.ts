import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadConfig } from '../src/config';
import { connect } from '../src/db/client';

// For the local database only. Deployed ones are migrated by their release, never from a laptop.
const { DATABASE_URL } = loadConfig();
const { hostname } = new URL(DATABASE_URL);
if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
  throw new Error(`Refusing to migrate ${hostname}: this script is for the database on this machine.`);
}

const { db, close } = connect(DATABASE_URL, { max: 1 });
try {
  await migrate(db, { migrationsFolder: './drizzle' });
  console.log('Migrations are up to date.');
} finally {
  await close();
}
