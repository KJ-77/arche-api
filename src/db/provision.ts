import { Client, escapeIdentifier as name, escapeLiteral as text } from 'pg';
import type { Target } from './client';
import type { Corner } from './corner';
import { scramVerifier } from './scram';

/** Caps for the app's login, so a runaway query in staging can't use up what production needs. */
export type Limits = { connections: number; statementTimeout: string };

/** Creates a corner, or brings an existing one back in line. Safe to run as often as you like. */
export async function provision(
  master: Target,
  corner: Corner,
  passwords: { owner: string; app: string },
  limits: Limits,
): Promise<void> {
  const [database, owner, app] = [name(corner.database), name(corner.owner), name(corner.app)];

  await withClient(master, async (client) => {
    const exists = async (query: string, value: string) => (await client.query(query, [value])).rowCount !== 0;

    for (const [role, password] of [
      [corner.owner, passwords.owner],
      [corner.app, passwords.app],
    ] as const) {
      if (!(await exists('select from pg_roles where rolname = $1', role))) {
        await client.query(`create role ${name(role)}`);
      }
      await client.query(`alter role ${name(role)} login password ${text(scramVerifier(password))}`);
    }
    await client.query(`alter role ${app} connection limit ${Math.trunc(limits.connections)}`);
    await client.query(`alter role ${app} set statement_timeout = ${text(limits.statementTimeout)}`);

    // On RDS not even the master is a superuser: to hand a database to the owner, it has to be able to act
    // as the owner. It gets none of the owner's rights the rest of the time.
    await client.query(`grant ${owner} to current_user with inherit false, set true`);
    if (!(await exists('select from pg_database where datname = $1', corner.database))) {
      await client.query(`create database ${database} owner ${owner}`);
    }
    // By default every login may open every database. This is the line that keeps the corners apart.
    await client.query(`set role ${owner}`);
    await client.query(`revoke all on database ${database} from public`);
    await client.query(`grant connect on database ${database} to ${app}`);
  });

  const asOwner = { ...master, database: corner.database, user: corner.owner, password: passwords.owner };
  await withClient(asOwner, async (client) => {
    // For the tables there are now, and for every table a later migration adds.
    for (const [rights, things] of [
      ['select, insert, update, delete', 'tables'],
      ['usage, select', 'sequences'],
    ] as const) {
      await client.query(`grant ${rights} on all ${things} in schema public to ${app}`);
      await client.query(`alter default privileges in schema public grant ${rights} on ${things} to ${app}`);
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
