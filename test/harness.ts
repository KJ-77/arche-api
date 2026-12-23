import { sql } from 'drizzle-orm';
import { pino } from 'pino';
import { afterAll, beforeEach, inject } from 'vitest';
import { type AppDependencies, createApp } from '../src/app';
import { connect } from '../src/db/client';
import { dependencies } from '../src/dependencies';
import { issueLocalToken, localIdentity } from '../src/identity/local';

/** The real app on the real database. `overrides` swaps one dependency for a test that needs it. */
export function harness(overrides: Partial<AppDependencies> = {}) {
  // The app's own login, so a missing permission fails here. And one connection, like on Lambda, so code
  // that needs two at once hangs here and not in production.
  const { db, close } = connect(inject('logins').app, { max: 1 });
  // Emptying tables is something the app may not do.
  const owner = connect(inject('logins').owner, { max: 1 });
  const logs: Record<string, unknown>[] = [];
  const logger = pino(
    { base: null },
    { write: (line: string) => void logs.push(JSON.parse(line) as Record<string, unknown>) },
  );
  const app = createApp({
    ...dependencies(db, localIdentity, { logLevel: 'silent', version: 'test' }),
    logger,
    ...overrides,
  });

  beforeEach(async () => {
    logs.length = 0;
    await owner.db.execute(sql`truncate users cascade`);
  });
  afterAll(async () => {
    await close();
    await owner.close();
  });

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
