import { sql } from 'drizzle-orm';
import { pino } from 'pino';
import { afterAll, beforeEach, inject } from 'vitest';
import { type AppDependencies, createApp } from '../src/app';
import { connect } from '../src/db/client';
import { dependencies } from '../src/dependencies';
import { issueLocalToken, localIdentity } from '../src/identity/local';

/** The real app on the real database. `overrides` swaps one dependency for a test that needs it. */
export function harness(overrides: Partial<AppDependencies> = {}) {
  // Like Lambda: one connection, so code that needs two at once hangs here and not in production.
  const { db, close } = connect(inject('databaseUrl'), { max: 1 });
  const logs: Record<string, unknown>[] = [];
  const logger = pino(
    { base: null },
    { write: (line: string) => void logs.push(JSON.parse(line) as Record<string, unknown>) },
  );
  const app = createApp({ ...dependencies(db, localIdentity, 'silent'), logger, ...overrides });

  beforeEach(async () => {
    logs.length = 0;
    await db.execute(sql`truncate users cascade`);
  });
  afterAll(close);

  /** A caller signed in as this person. */
  const as = (name: string) => async (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: {
        authorization: `Bearer ${await issueLocalToken(`${name}@example.com`)}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  return { app, db, logs, as };
}
