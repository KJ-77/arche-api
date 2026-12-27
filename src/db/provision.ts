import { Client, escapeIdentifier as name, escapeLiteral as text } from 'pg';
import type { Target } from './client';
import type { Corner, Passwords } from './corner';
import { scramVerifier } from './scram';

/** Caps for the app's login, so a runaway query in staging can't use up what production needs. */
export type Limits = { connections: number; statementTimeout: string };
/** The same for a person, whose slow query shouldn't slow the app down for long. */
const readerLimits: Limits = { connections: 5, statementTimeout: '30s' };

/** Creates a corner, or brings an existing one back in line. Safe to run as often as you like. */
export async function provision(master: Target, corner: Corner, passwords: Passwords, limits: Limits): Promise<void> {
  const [database, owner] = [name(corner.database), name(corner.owner)];

  await withClient(master, async (client) => {
    const exists = async (query: string, value: string) => (await client.query(query, [value])).rowCount !== 0;

    for (const login of ['owner', 'app', 'reader'] as const) {
      if (!(await exists('select from pg_roles where rolname = $1', corner[login]))) {
        await client.query(`create role ${name(corner[login])}`);
      }
      await client.query(`alter role ${name(corner[login])} login password ${text(scramVerifier(passwords[login]))}`);
    }
    for (const [login, { connections, statementTimeout }] of [
      ['app', limits],
      ['reader', readerLimits],
    ] as const) {
      await client.query(`alter role ${name(corner[login])} connection limit ${Math.trunc(connections)}`);
      await client.query(`alter role ${name(corner[login])} set statement_timeout = ${text(statementTimeout)}`);
    }

    // On RDS not even the master is a superuser: to hand a database to the owner, it has to be able to act
    // as the owner. It gets none of the owner's rights the rest of the time.
    await client.query(`grant ${owner} to current_user with inherit false, set true`);
    if (!(await exists('select from pg_database where datname = $1', corner.database))) {
      await client.query(`create database ${database} owner ${owner}`);
    }
    // By default every login may open every database. This is the line that keeps the corners apart.
    await client.query(`set role ${owner}`);
    await client.query(`revoke all on database ${database} from public`);
    await client.query(`grant connect on database ${database} to ${name(corner.app)}, ${name(corner.reader)}`);
  });

  const asOwner = { ...master, database: corner.database, user: corner.owner, password: passwords.owner };
  await withClient(asOwner, async (client) => {
    // For the tables there are now, and for every table a later migration adds.
    for (const [login, rights, things] of [
      ['app', 'select, insert, update, delete', 'tables'],
      ['app', 'usage, select', 'sequences'],
      ['reader', 'select', 'tables'],
    ] as const) {
      const role = name(corner[login]);
      await client.query(`grant ${rights} on all ${things} in schema public to ${role}`);
      await client.query(`alter default privileges in schema public grant ${rights} on ${things} to ${role}`);
    }
  });
}

async function withClient(target: Target, work: (client: Client) => Promise<void>): Promise<void> {
  const client = new Client({ ...target, connectionTimeoutMillis: 5_000 });
  await client.connect();
  try {
    await work(client);
  } finally {
    await client.end();
  }
}
