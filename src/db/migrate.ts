import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Database } from './client';

/**
 * Applies every migration that hasn't run yet, all or nothing, and says how many that was. Needs a
 * connection to itself, closed afterwards.
 */
export async function applyMigrations(db: Database, migrationsFolder = './drizzle'): Promise<number> {
  // A change waiting for a busy table makes everybody else queue behind it. Giving up after a few seconds
  // fails the release instead of freezing the app.
  await db.execute(sql`set lock_timeout = '5s'`);
  await db.execute(sql`set statement_timeout = '60s'`);
  // Two releases at once would both apply the same migration. The second one waits here, or gives up. The
  // lock is gone once the connection closes.
  await db.execute(sql`select pg_advisory_lock(hashtext('migrations'))`);
  const before = await countApplied(db);
  await migrate(db, { migrationsFolder });
  return (await countApplied(db)) - before;
}

async function countApplied(db: Database): Promise<number> {
  // Drizzle keeps its list in a schema of its own, which doesn't exist before the first run.
  const list = await db.execute(sql`select to_regclass('drizzle.__drizzle_migrations') as name`);
  if (!list.rows[0]?.name) return 0;
  const { rows } = await db.execute<{ n: number }>(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
  return rows[0]?.n ?? 0;
}
