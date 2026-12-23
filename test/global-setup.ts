import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';
import type { TestProject } from 'vitest/node';
import { type Target, connect } from '../src/db/client';
import { cornerOf } from '../src/db/corner';
import { applyMigrations } from '../src/db/migrate';
import { provision } from '../src/db/provision';

declare module 'vitest' {
  interface ProvidedContext {
    /** The same three logins a deployed environment has. */
    logins: { master: Target; owner: Target; app: Target };
  }
}

/** One throwaway Postgres per run, set up by the code that sets up the real ones. */
export default async function setup(project: TestProject) {
  // In memory: quicker, and without the volume the image would otherwise leave on disk.
  const container = await new PostgreSqlContainer('postgres:18-alpine')
    .withTmpFs({ '/var/lib/postgresql': 'rw' })
    .start();
  const server = { host: container.getHost(), port: container.getPort(), ssl: false };

  // RDS hands out a master login that is not a superuser. A superuser here would hide missing permissions
  // until the first real deploy.
  const superuser = new Client({ connectionString: container.getConnectionUri() });
  await superuser.connect();
  await superuser.query(`create role master login createdb createrole password 'master'`);
  await superuser.end();

  const master = { ...server, database: 'postgres', user: 'master', password: 'master' };
  const corner = cornerOf('arche', 'test');
  const passwords = { owner: 'owner-password', app: 'app-password', reader: 'reader-password' };
  await provision(master, corner, passwords, { connections: 20, statementTimeout: '10s' });
  const owner = { ...server, database: corner.database, user: corner.owner, password: passwords.owner };
  const app = { ...server, database: corner.database, user: corner.app, password: passwords.app };

  const { db, close } = connect(owner, { max: 1 });
  await applyMigrations(db);
  await close();
  project.provide('logins', { master, owner, app });
  return async () => {
    await container.stop();
  };
}
