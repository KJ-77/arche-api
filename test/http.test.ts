import { describe, expect, it } from 'vitest';
import { errorSchema } from '../src/http/openapi';
import { issueLocalToken } from '../src/identity/local';
import type { NotesRepository } from '../src/modules/notes/notes.service';
import { harness } from './harness';

const { app, as, logs } = harness();
const ana = as('ana');

describe('signing in', () => {
  it.each([
    ['no token', undefined],
    ['a made-up token', 'Bearer abc.def.ghi'],
    // {"alg":"none"} with a believable body: the classic way to forge a JWT.
    ['an unsigned token', `Bearer ${btoa('{"alg":"none"}')}.${btoa('{"iss":"arche-local","sub":"local|ana"}')}.`],
  ])('refuses %s', async (_case, authorization) => {
    const response = await app.request('/v1/notes', authorization ? { headers: { authorization } } : {});
    expect(response.status).toBe(401);
    expect(errorSchema.parse(await response.json()).error.code).toBe('NOT_SIGNED_IN');
  });

  it('covers paths under /v1 that do not exist, so nobody can map the API from outside', async () => {
    expect((await app.request('/v1/anything')).status).toBe(401);
    expect((await ana('GET', '/v1/anything')).status).toBe(404);
  });
});

describe('errors', () => {
  it('keep one shape, with a request id that matches the header', async () => {
    const response = await app.request('/nope');
    const { error } = errorSchema.parse(await response.json());
    expect(error.code).toBe('ROUTE_NOT_FOUND');
    expect(error.requestId).toBe(response.headers.get('x-request-id'));
  });

  it('answer 400 for JSON that does not parse, and 413 for a body that is too large', async () => {
    const authorization = `Bearer ${await issueLocalToken('ana@example.com')}`;
    const send = (body: string) =>
      app.request('/v1/notes', {
        method: 'POST',
        headers: { authorization, 'content-type': 'application/json' },
        body,
      });
    const broken = await send('{"title":');
    expect(broken.status).toBe(400);
    expect(errorSchema.parse(await broken.json()).error.code).toBe('BAD_REQUEST');
    const large = await send(JSON.stringify({ title: 'x', body: 'x'.repeat(110 * 1024) }));
    expect(large.status).toBe(413);
    expect(errorSchema.parse(await large.json()).error.code).toBe('BODY_TOO_LARGE');
  });
});

describe('logs', () => {
  it('name the route, not the ids or the query', async () => {
    await ana('GET', '/v1/notes/019470a0-0000-7000-8000-000000000000?token=hush');
    expect(logs.at(-1)).toMatchObject({ method: 'GET', route: '/v1/notes/:id', status: 404 });
    expect(JSON.stringify(logs)).not.toContain('hush');
  });
});

describe('when the database fails', () => {
  // Shaped like a real one: the outer message repeats the query's parameters.
  const failure = new Error('Failed query: insert into notes, params: my secret note', {
    cause: Object.assign(new Error('relation "notes" does not exist'), { code: '42P01' }),
  });
  const notes = { list: () => Promise.reject(failure) } as unknown as NotesRepository;
  const broken = harness({ ping: () => Promise.reject(failure), notes });

  it('reports itself unhealthy', async () => {
    expect((await broken.app.request('/health')).status).toBe(503);
    expect((await app.request('/health')).status).toBe(200);
  });

  it('hides the details from the caller, and the caller’s data from the log', async () => {
    const response = await broken.as('ana')('GET', '/v1/notes');
    expect(response.status).toBe(500);
    const body = await response.text();
    expect(body).not.toMatch(/relation|secret/);
    const log = JSON.stringify(broken.logs);
    expect(log).toContain('42P01');
    expect(log).not.toContain('my secret note');
    expect(log).toContain(errorSchema.parse(JSON.parse(body)).error.requestId);
  });
});
