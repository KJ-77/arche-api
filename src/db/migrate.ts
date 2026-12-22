import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Database } from './client';

/** Applies every migration that hasn't run yet, all or nothing. Needs a connection to itself. */
export async function applyMigrations(db: Database): Promise<void> {
  // A change waiting for a busy table makes everybody else queue behind it. Giving up after a few seconds
  // fails the release instead of freezing the app.
  await db.execute(sql`set lock_timeout = '5s'`);
  await db.execute(sql`set statement_timeout = '60s'`);
  await migrate(db, { migrationsFolder: './drizzle' });
}
