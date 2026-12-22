import { OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from './env';

export const errorSchema = z
  .object({
    error: z.object({
      code: z
        .string()
        .openapi({ example: 'NOTE_NOT_FOUND', description: 'Stable. Branch on this, not on the message.' }),
      message: z.string(),
      requestId: z.string().openapi({ description: 'Quote this when reporting a problem.' }),
      issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
    }),
  })
  .openapi('Error');

const descriptions = {
  400: 'The request is not valid',
  401: 'Not signed in',
  404: 'Not found',
  413: 'The request body is too large',
} as const;

type ErrorResponse = { description: string; content: { 'application/json': { schema: typeof errorSchema } } };

/** The error answers a route can give, for its documentation. */
export function errorResponses<S extends keyof typeof descriptions>(...statuses: S[]): Record<S, ErrorResponse> {
  const entries = statuses.map((status) => [
    status,
    { description: descriptions[status], content: { 'application/json': { schema: errorSchema } } },
  ]);
  return Object.fromEntries(entries) as Record<S, ErrorResponse>;
}

export const signedIn = [{ bearer: [] }];

/** A router whose failed validations all answer in our one error shape. */
export const createRouter = () =>
  new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (result.success) return;
      const issues = result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
      return c.json(
        {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'The request is not valid.',
            requestId: c.var.requestId,
            issues,
          },
        },
        400,
      );
    },
  });

export const documentInfo = {
  openapi: '3.1.0',
  info: { title: 'Arche API', version: '1.0.0', description: 'Generated from the code. Do not edit by hand.' },
};
