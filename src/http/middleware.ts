import { randomUUID } from 'node:crypto';
import { defineMiddleware } from 'hono/handler';
import { routePath } from 'hono/route';
import type { Logger } from 'pino';
import type { IdentityResolver } from '../identity/identity';
import type { UsersRepository } from '../modules/users/users.repository';
import type { AppEnv } from './env';

/** One log line per request. Never the body, the query string or the token. */
export const requestLog = (logger: Logger) =>
  defineMiddleware<AppEnv>(async (c, next) => {
    const started = performance.now();
    c.set('requestId', randomUUID());
    c.header('x-request-id', c.var.requestId);
    await next();
    logger.info(
      {
        requestId: c.var.requestId,
        method: c.req.method,
        // The pattern (/v1/notes/:id), so log queries can group by route.
        route: routePath(c, -1),
        status: c.res.status,
        ms: Math.round(performance.now() - started),
      },
      'request',
    );
  });

export const requireUser = (identify: IdentityResolver, users: UsersRepository) =>
  defineMiddleware<AppEnv>(async (c, next) => {
    const identity = await identify(c);
    if (!identity) {
      const { requestId } = c.var;
      return c.json({ error: { code: 'NOT_SIGNED_IN', message: 'Sign in to continue.', requestId } }, 401);
    }
    c.set('userId', await users.idFor(identity.subject));
    return next();
  });
