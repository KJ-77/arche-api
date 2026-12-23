import { createRoute, z } from '@hono/zod-openapi';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import type { Logger } from 'pino';
import { errorHandler, loggable, notFoundHandler } from './http/errors';
import { requestLog, requireUser } from './http/middleware';
import { createRouter } from './http/openapi';
import type { IdentityResolver } from './identity/identity';
import { notesRoutes } from './modules/notes/notes.routes';
import { type NotesRepository, notesService } from './modules/notes/notes.service';
import type { UsersRepository } from './modules/users/users.repository';

/** Everything the app needs from outside. Each entry point and each test plugs in its own. */
export type AppDependencies = {
  identify: IdentityResolver;
  users: UsersRepository;
  notes: NotesRepository;
  /** Resolves when the database answers. */
  ping: () => Promise<unknown>;
  /** Which build this is. A release waits until visitors are answered by the new one. */
  version: string;
  logger: Logger;
};

const healthSchema = z.object({ status: z.enum(['ok', 'unavailable']), version: z.string() }).openapi('Health');
const healthRoute = createRoute({
  method: 'get',
  path: '/health',
  operationId: 'getHealth',
  tags: ['System'],
  summary: 'Check that the API and its database are up',
  responses: {
    200: { description: 'Up', content: { 'application/json': { schema: healthSchema } } },
    503: { description: 'The database is not answering', content: { 'application/json': { schema: healthSchema } } },
  },
});

export function createApp({ identify, users, notes, ping, version, logger }: AppDependencies) {
  const app = createRouter();
  app.openAPIRegistry.registerComponent('securitySchemes', 'bearer', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });
  app.onError(errorHandler(logger));
  app.notFound(notFoundHandler);
  app.use(requestLog(logger));
  app.use(
    bodyLimit({
      maxSize: 100 * 1024,
      onError: () => {
        throw new HTTPException(413, { message: 'The request body is too large.' });
      },
    }),
  );

  app.openapi(healthRoute, async (c) => {
    try {
      await ping();
      return c.json({ status: 'ok' as const, version }, 200);
    } catch (error) {
      logger.error({ requestId: c.var.requestId, err: loggable(error) }, 'health check failed');
      return c.json({ status: 'unavailable' as const, version }, 503);
    }
  });

  // Everything under /v1 needs a signed-in user. A new module can't forget it.
  app.use('/v1/*', requireUser(identify, users));
  app.route('/v1/notes', notesRoutes(notesService(notes)));
  return app;
}

export type App = ReturnType<typeof createApp>;
