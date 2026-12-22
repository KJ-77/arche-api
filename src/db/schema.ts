import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable('users', {
  // uuidv7 ids sort by creation time, which keeps index inserts at the end and gives lists a cursor.
  id: uuid('id')
    .primaryKey()
    .default(sql`uuidv7()`),
  /** The sign-in provider's id. Everything else points at `id`, so changing provider touches one column. */
  authSubject: text('auth_subject').notNull().unique('users_auth_subject_key'),
  createdAt: createdAt(),
});

export const notes = pgTable(
  'notes',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Serves the list exactly (one owner, newest first), and the cascade when a user is deleted.
    index('notes_owner_id_id_idx').on(t.ownerId, t.id.desc()),
    check('notes_title_length_check', sql`char_length(${t.title}) between 1 and 200`),
    check('notes_body_length_check', sql`char_length(${t.body}) <= 10000`),
  ],
);
