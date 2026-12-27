import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

/** One login to one database. With `ssl`, the server also has to prove it is who it claims to be. */
export type Target = { host: string; port: number; database: string; user: string; password: string; ssl: boolean };

/** `max` is 1 on Lambda, where an instance serves one request at a time. */
export function connect(target: string | Target, options: { max: number }) {
  const pool = new Pool({
    ...(typeof target === 'string' ? { connectionString: target } : target),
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
