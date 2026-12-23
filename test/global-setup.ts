import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';
import { connect } from '../src/db/client';
import { applyMigrations } from '../src/db/migrate';

declare module 'vitest' {
  interface ProvidedContext {
    databaseUrl: string;
  }
}

/** One throwaway Postgres per run, built by the real migrations. */
export default async function setup(project: TestProject) {
  const container = await new PostgreSqlContainer('postgres:18-alpine').start();
  const databaseUrl = container.getConnectionUri();
  const { db, close } = connect(databaseUrl, { max: 1 });
  await applyMigrations(db);
  await close();
  project.provide('databaseUrl', databaseUrl);
  return async () => {
    await container.stop();
  };
}
