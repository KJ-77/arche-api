import { DomainError } from '../../core/errors';

export type Note = { id: string; title: string; body: string; createdAt: Date; updatedAt: Date };
export type NewNote = Pick<Note, 'title' | 'body'>;
export type NoteChanges = { title?: string | undefined; body?: string | undefined };

/** Port. Every method takes the owner, so there is no way to ask for somebody else's note. */
export type NotesRepository = {
  list(ownerId: string, page: { limit: number; before?: string | undefined }): Promise<Note[]>;
  find(ownerId: string, id: string): Promise<Note | undefined>;
  create(ownerId: string, note: NewNote): Promise<Note>;
  update(ownerId: string, id: string, changes: NoteChanges): Promise<Note | undefined>;
  remove(ownerId: string, id: string): Promise<boolean>;
};

export type NotesService = ReturnType<typeof notesService>;

/** The rules. Nothing here knows about HTTP or Postgres. */
export function notesService(repository: NotesRepository) {
  // The same answer for "doesn't exist" and "isn't yours", so ids can't be probed.
  const found = (note: Note | undefined): Note => {
    if (!note) throw new DomainError('not_found', 'NOTE_NOT_FOUND', 'This note does not exist.');
    return note;
  };

  return {
    async list(ownerId: string, page: { limit: number; cursor?: string | undefined }) {
      // One extra row answers "is there another page?" without a count.
      const rows = await repository.list(ownerId, { limit: page.limit + 1, before: page.cursor });
      const items = rows.slice(0, page.limit);
      return { items, nextCursor: rows.length > page.limit ? (items.at(-1)?.id ?? null) : null };
    },
    get: async (ownerId: string, id: string) => found(await repository.find(ownerId, id)),
    create: (ownerId: string, note: NewNote) => repository.create(ownerId, note),
    update: async (ownerId: string, id: string, changes: NoteChanges) =>
      found(await repository.update(ownerId, id, changes)),
    async remove(ownerId: string, id: string) {
      if (!(await repository.remove(ownerId, id))) found(undefined);
    },
  };
}
