import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

/** `max` is 1 on Lambda, where an instance serves one request at a time. */
export function connect(connectionString: string, options: { max: number }) {
  const pool = new Pool({
    connectionString,
    max: options.max,
    connectionTimeoutMillis: 5_000,
    // A stuck query gives its connection back instead of holding it until the caller times out.
    statement_timeout: 10_000,
  });
  // An idle connection can drop (a database restart). Unhandled, that would end the process.
  pool.on('error', () => undefined);
  return { db: drizzle(pool, { schema }), close: () => pool.end() };
}

export type Database = ReturnType<typeof connect>['db'];
