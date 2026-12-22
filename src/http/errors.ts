import type { ErrorHandler, NotFoundHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Logger } from 'pino';
import { DomainError, type DomainErrorKind } from '../core/errors';
import type { AppEnv } from './env';

const statusOf: Record<DomainErrorKind, ContentfulStatusCode> = { not_found: 404, conflict: 409, forbidden: 403 };

/**
 * What is safe to log. A database error's own message can carry the query's parameters, which are
 * people's data, so only the driver's error underneath is kept, and only its code and message.
 */
export function loggable(error: unknown) {
  const root = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  if (!(root instanceof Error)) return { name: 'NonError' };
  const code = 'code' in root ? String(root.code) : undefined;
  return { name: root.name, code, message: root.message, stack: root.stack };
}

export const errorHandler =
  (logger: Logger): ErrorHandler<AppEnv> =>
  (error, c) => {
    const { requestId } = c.var;
    if (error instanceof DomainError) {
      return c.json({ error: { code: error.code, message: error.message, requestId } }, statusOf[error.kind]);
    }
    if (error instanceof HTTPException && error.status < 500) {
      const code = error.status === 413 ? 'BODY_TOO_LARGE' : 'BAD_REQUEST';
      return c.json(
        { error: { code, message: error.message || 'The request is not valid.', requestId } },
        error.status,
      );
    }
    logger.error({ requestId, err: loggable(error) }, 'unhandled error');
    // The details stay in the log. The caller gets an id that finds them.
    return c.json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side.', requestId } }, 500);
  };

export const notFoundHandler: NotFoundHandler<AppEnv> = (c) =>
  c.json({ error: { code: 'ROUTE_NOT_FOUND', message: 'There is nothing here.', requestId: c.var.requestId } }, 404);
