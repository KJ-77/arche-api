import { and, desc, eq, lt, sql } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { notes } from '../../db/schema';
import type { NotesRepository } from './notes.service';

const columns = {
  id: notes.id,
  title: notes.title,
  body: notes.body,
  createdAt: notes.createdAt,
  updatedAt: notes.updatedAt,
};

/** Postgres adapter for the notes port. */
export function notesRepository(db: Database): NotesRepository {
  const owned = (ownerId: string, id: string) => and(eq(notes.id, id), eq(notes.ownerId, ownerId));

  return {
    list: (ownerId, { limit, before }) =>
      db
        .select(columns)
        .from(notes)
        .where(and(eq(notes.ownerId, ownerId), before ? lt(notes.id, before) : undefined))
        .orderBy(desc(notes.id))
        .limit(limit),
    find: async (ownerId, id) => (await db.select(columns).from(notes).where(owned(ownerId, id)))[0],
    async create(ownerId, note) {
      const [row] = await db
        .insert(notes)
        .values({ ...note, ownerId })
        .returning(columns);
      if (!row) throw new Error('The insert returned no row');
      return row;
    },
    update: async (ownerId, id, changes) =>
      (
        await db
          .update(notes)
          // Fields left out are undefined, and Drizzle skips those.
          .set({ title: changes.title, body: changes.body, updatedAt: sql`now()` })
          .where(owned(ownerId, id))
          .returning(columns)
      )[0],
    remove: async (ownerId, id) =>
      (await db.delete(notes).where(owned(ownerId, id)).returning({ id: notes.id })).length > 0,
  };
}
