import { Client } from 'pg';
import { afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import type { Target } from '../src/db/client';
import { type Corner, cornerOf } from '../src/db/corner';
import { provision } from '../src/db/provision';
import { scramVerifier } from '../src/db/scram';

const { master } = inject('logins');
const staging = cornerOf('arche', 'staging');
const production = cornerOf('arche', 'production');
const passwords = { owner: 'first-owner', app: 'first-app', reader: 'first-reader' };
const limits = { connections: 2, statementTimeout: '300ms' };

const open: Client[] = [];
/** Connects as one of a corner's logins, to that corner's database unless told otherwise. */
async function signIn(
  corner: Corner,
  login: 'owner' | 'app' | 'reader',
  change: Partial<Target> = {},
): Promise<Client> {
  const client = new Client({
    ...master,
    database: corner.database,
    user: corner[login],
    password: passwords[login],
    ...change,
  });
  // Listed only once it's connected: closing a client that was refused would wait forever.
  await client.connect();
  open.push(client);
  return client;
}
/** The Postgres error code something is refused with. */
const refusal = async (attempt: Promise<unknown>) =>
  attempt.then(
    () => 'not refused',
    (error: unknown) => (error as { code?: string }).code,
  );
const DENIED = '42501';

beforeAll(async () => {
  await provision(master, staging, passwords, limits);
  await provision(master, production, passwords, limits);
});
afterEach(async () => {
  await Promise.all(open.splice(0).map((client) => client.end()));
});

describe('two environments on one server', () => {
  it("can't open each other's database, with any login", async () => {
    for (const [mine, theirs] of [
      [staging, production],
      [production, staging],
    ] as const) {
      for (const login of ['owner', 'app', 'reader'] as const) {
        expect(await refusal(signIn(mine, login, { database: theirs.database })), login).toBe(DENIED);
        await signIn(mine, login);
      }
    }
  });

  it("don't let the app change the tables, only their rows", async () => {
    const owner = await signIn(staging, 'owner');
    await owner.query('create table drafts (id int primary key)');
    const app = await signIn(staging, 'app');
    // Created after the environment was set up, as every table of a later migration will be.
    await app.query('insert into drafts values (1)');
    await app.query('delete from drafts');

    for (const statement of [
      'drop table drafts',
      'truncate drafts',
      'alter table drafts add column x int',
      'create table mine (id int)',
      'create temporary table mine (id int)',
      `set role ${staging.owner}`,
    ]) {
      expect(await refusal(app.query(statement)), statement).toBe(DENIED);
    }
  });

  it('let a person see everything and change nothing', async () => {
    const owner = await signIn(staging, 'owner');
    await owner.query('create table records (id int primary key)');
    await owner.query('insert into records values (1)');
    const reader = await signIn(staging, 'reader');
    expect((await reader.query('select * from records')).rowCount).toBe(1);

    for (const statement of [
      'insert into records values (2)',
      'update records set id = 2',
      'delete from records',
      'truncate records',
      'drop table records',
      'create table mine (id int)',
      `set role ${staging.owner}`,
      `set role ${staging.app}`,
    ]) {
      expect(await refusal(reader.query(statement)), statement).toBe(DENIED);
    }
  });

  it('cap how many connections the app holds, and how long a query runs', async () => {
    await signIn(staging, 'app');
    await signIn(staging, 'app');
    expect(await refusal(signIn(staging, 'app'))).toBe('53300'); // too many connections
    const [first] = open;
    expect(await refusal(first?.query('select pg_sleep(2)') ?? Promise.resolve())).toBe('57014'); // cancelled
  });

  it('can be set up again without losing anything, and a new password replaces the old one', async () => {
    const corner = cornerOf('arche', 'again');
    await provision(master, corner, passwords, limits);
    const owner = await signIn(corner, 'owner');
    await owner.query('create table kept (id int)');
    await owner.query('insert into kept values (1)');
    await provision(master, corner, { ...passwords, app: 'second-app' }, limits);

    expect(await refusal(signIn(corner, 'app'))).toBe('28P01'); // wrong password
    const app = await signIn(corner, 'app', { password: 'second-app' });
    expect((await app.query('select * from kept')).rowCount).toBe(1);
  });
});

describe('names and passwords', () => {
  it('refuses an environment whose name could end up as SQL', () => {
    for (const name of ['', 'Staging', 'a-b', 'x"; drop database arche_production; --']) {
      expect(() => cornerOf('arche', name), name).toThrow();
    }
  });

  it('never sends the password itself', () => {
    const verifier = scramVerifier('a-secret-password');
    expect(verifier).toMatch(/^SCRAM-SHA-256\$4096:[\w+/=]+\$[\w+/=]+:[\w+/=]+$/);
    expect(verifier).not.toContain('a-secret-password');
  });
});
