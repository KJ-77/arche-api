import { readFile } from 'node:fs/promises';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { expect, it } from 'vitest';
import * as schema from '../src/db/schema';

const readJson = async <T>(file: string) => JSON.parse(await readFile(`drizzle/meta/${file}`, 'utf8')) as T;

it('has a migration for every change to the schema (run pnpm db:generate)', async () => {
  const { entries } = await readJson<{ entries: { idx: number }[] }>('_journal.json');
  const last = String(entries.at(-1)?.idx).padStart(4, '0');
  const migrated = await readJson<{ id: string }>(`${last}_snapshot.json`);
  // What `db:generate` would write now. Anything here is a change the database would never get.
  expect(await generateMigration(migrated, generateDrizzleJson(schema, migrated.id))).toEqual([]);
});
