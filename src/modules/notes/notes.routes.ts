import { createRoute, z } from '@hono/zod-openapi';
import { createRouter, errorResponses, signedIn } from '../../http/openapi';
import type { Note, NotesService } from './notes.service';

// Postgres text can't hold a NUL character, so refuse it here rather than fail on the insert.
const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => !value.includes('\0'), 'Contains an invalid character');
const title = text(200).trim().min(1).openapi({ example: 'Groceries' });
const body = text(10_000).openapi({ example: 'Milk, eggs, coffee' });

export const noteSchema = z
  .object({ id: z.uuid(), title, body, createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() })
  .openapi('Note');
export const notesPageSchema = z
  .object({
    items: z.array(noteSchema),
    nextCursor: z
      .uuid()
      .nullable()
      .openapi({ description: 'Pass as `cursor` for the next page. Null on the last one.' }),
  })
  .openapi('NotesPage');
const newNoteSchema = z.object({ title, body: body.default('') }).openapi('NewNote');
const noteChangesSchema = z
  .object({ title: title.optional(), body: body.optional() })
  .refine((changes) => Object.values(changes).some((value) => value !== undefined), 'Send at least one field to change')
  .openapi('NoteChanges');

const params = z.object({ id: z.uuid() });
const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const shared = { tags: ['Notes'], security: signedIn };

const present = (note: Note) => ({
  ...note,
  createdAt: note.createdAt.toISOString(),
  updatedAt: note.updatedAt.toISOString(),
});

/** HTTP adapter: validates, calls the service, shapes the answer. No rules live here. */
export function notesRoutes(notes: NotesService) {
  return createRouter()
    .openapi(
      createRoute({
        ...shared,
        method: 'get',
        path: '/',
        operationId: 'listNotes',
        summary: 'List your notes, newest first',
        request: {
          query: z.object({
            limit: z.coerce.number().int().min(1).max(50).default(20),
            cursor: z.uuid().optional(),
          }),
        },
        responses: { 200: { description: 'One page of notes', ...json(notesPageSchema) }, ...errorResponses(400, 401) },
      }),
      async (c) => {
        const page = await notes.list(c.var.userId, c.req.valid('query'));
        return c.json({ items: page.items.map(present), nextCursor: page.nextCursor }, 200);
      },
    )
    .openapi(
      createRoute({
        ...shared,
        method: 'post',
        path: '/',
        operationId: 'createNote',
        summary: 'Create a note',
        request: { body: { required: true, ...json(newNoteSchema) } },
        responses: { 201: { description: 'The new note', ...json(noteSchema) }, ...errorResponses(400, 401, 413) },
      }),
      async (c) => c.json(present(await notes.create(c.var.userId, c.req.valid('json'))), 201),
    )
    .openapi(
      createRoute({
        ...shared,
        method: 'get',
        path: '/{id}',
        operationId: 'getNote',
        summary: 'Read one note',
        request: { params },
        responses: { 200: { description: 'The note', ...json(noteSchema) }, ...errorResponses(400, 401, 404) },
      }),
      async (c) => c.json(present(await notes.get(c.var.userId, c.req.valid('param').id)), 200),
    )
    .openapi(
      createRoute({
        ...shared,
        method: 'patch',
        path: '/{id}',
        operationId: 'updateNote',
        summary: 'Change a note',
        description: 'Fields you leave out stay as they are.',
        request: { params, body: { required: true, ...json(noteChangesSchema) } },
        responses: {
          200: { description: 'The changed note', ...json(noteSchema) },
          ...errorResponses(400, 401, 404, 413),
        },
      }),
      async (c) => c.json(present(await notes.update(c.var.userId, c.req.valid('param').id, c.req.valid('json'))), 200),
    )
    .openapi(
      createRoute({
        ...shared,
        method: 'delete',
        path: '/{id}',
        operationId: 'deleteNote',
        summary: 'Delete a note',
        request: { params },
        responses: { 204: { description: 'Deleted' }, ...errorResponses(400, 401, 404) },
      }),
      async (c) => {
        await notes.remove(c.var.userId, c.req.valid('param').id);
        return c.body(null, 204);
      },
    );
}
