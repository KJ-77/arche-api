import { sql } from 'drizzle-orm';
import { pino } from 'pino';
import type { AppDependencies } from './app';
import type { Database } from './db/client';
import type { IdentityResolver } from './identity/identity';
import { notesRepository } from './modules/notes/notes.repository';
import { usersRepository } from './modules/users/users.repository';

/** The real adapters, shared by the local server and Lambda. */
export function dependencies(db: Database, identify: IdentityResolver, logLevel: string): AppDependencies {
  return {
    identify,
    users: usersRepository(db),
    notes: notesRepository(db),
    ping: () => db.execute(sql`select 1`),
    logger: pino({ level: logLevel, base: null }),
  };
}
