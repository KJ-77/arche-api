import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { noteSchema, notesPageSchema } from '../src/modules/notes/notes.routes';
import { harness } from './harness';

const { as, db } = harness();
const ana = as('ana');
const ben = as('ben');

const create = async (title: string) => {
  const response = await ana('POST', '/v1/notes', { title });
  expect(response.status).toBe(201);
  // Parsing with the documented schema proves the docs match what the API really sends.
  return noteSchema.strict().parse(await response.json());
};
const codeOf = async (response: Response) => ((await response.json()) as { error: { code: string } }).error.code;

describe('notes', () => {
  it('creates, reads, changes and deletes a note', async () => {
    const note = await create('  Groceries  ');
    expect(note).toMatchObject({ title: 'Groceries', body: '' });

    const changed = await ana('PATCH', `/v1/notes/${note.id}`, { body: 'Milk' });
    expect(changed.status).toBe(200);
    const after = noteSchema.strict().parse(await changed.json());
    expect(after).toMatchObject({ title: 'Groceries', body: 'Milk', createdAt: note.createdAt });
    expect(Date.parse(after.updatedAt)).toBeGreaterThan(Date.parse(note.updatedAt));

    expect(await (await ana('GET', `/v1/notes/${note.id}`)).json()).toEqual(after);
    expect((await ana('DELETE', `/v1/notes/${note.id}`)).status).toBe(204);
    expect((await ana('GET', `/v1/notes/${note.id}`)).status).toBe(404);
    expect((await ana('DELETE', `/v1/notes/${note.id}`)).status).toBe(404);
  });

  it('pages through every note once, newest first', async () => {
    for (const title of ['1', '2', '3', '4', '5']) await create(title);
    const seen: string[] = [];
    const sizes: number[] = [];
    let cursor: string | null = null;
    do {
      const response = await ana('GET', `/v1/notes?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      const page = notesPageSchema.strict().parse(await response.json());
      seen.push(...page.items.map((note) => note.title));
      sizes.push(page.items.length);
      cursor = page.nextCursor;
    } while (cursor && sizes.length < 10);
    expect(seen).toEqual(['5', '4', '3', '2', '1']);
    expect(sizes).toEqual([2, 2, 1]);
  });

  it('has no next page when the last page is exactly full', async () => {
    await create('1');
    await create('2');
    expect(await (await ana('GET', '/v1/notes?limit=2')).json()).toMatchObject({ nextCursor: null });
  });

  it("answers 404 for somebody else's note, whatever they try", async () => {
    const note = await create('Private');
    for (const [method, body] of [['GET'], ['PATCH', { title: 'Mine now' }], ['DELETE']] as const) {
      const response = await ben(method, `/v1/notes/${note.id}`, body);
      expect(response.status, method).toBe(404);
      expect(await codeOf(response)).toBe('NOTE_NOT_FOUND');
    }
    expect(await (await ben('GET', '/v1/notes')).json()).toEqual({ items: [], nextCursor: null });
    expect(await (await ana('GET', `/v1/notes/${note.id}`)).json()).toMatchObject({ title: 'Private' });
  });

  it.each([
    ['an empty title', { title: '   ' }],
    ['a missing title', { body: 'x' }],
    ['a title that is too long', { title: 'x'.repeat(201) }],
    ['a character Postgres cannot store', { title: 'a\0b' }],
  ])('refuses %s', async (_case, body) => {
    const response = await ana('POST', '/v1/notes', body);
    expect(response.status).toBe(400);
    expect(await codeOf(response)).toBe('VALIDATION_FAILED');
  });

  it('refuses a change that changes nothing', async () => {
    const note = await create('Same');
    expect((await ana('PATCH', `/v1/notes/${note.id}`, {})).status).toBe(400);
  });

  it('refuses ids, cursors and limits that make no sense', async () => {
    for (const path of ['/v1/notes/nope', '/v1/notes?cursor=nope', '/v1/notes?limit=0', '/v1/notes?limit=51']) {
      expect((await ana('GET', path)).status, path).toBe(400);
    }
  });

  it('creates one user when their first requests arrive together', async () => {
    await Promise.all([ana('GET', '/v1/notes'), ana('GET', '/v1/notes'), ana('GET', '/v1/notes')]);
    const { rows } = await db.execute(sql`select count(*)::int as n from users`);
    expect(rows).toEqual([{ n: 1 }]);
  });

  it('is limited by the database too, not only by the API', async () => {
    await create('Any');
    const insert = db.execute(sql`insert into notes (owner_id, title) select id, '' from users`);
    await expect(insert).rejects.toMatchObject({ cause: { constraint: 'notes_title_length_check' } });
  });
});
