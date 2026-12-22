import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { buildDocument, formatDocument } from '../src/document';

type Operation = {
  operationId?: string;
  summary?: string;
  tags?: string[];
  security?: unknown[];
  responses: Record<string, { content?: unknown }>;
};

const { app, document } = buildDocument();
const operations = Object.entries(document.paths ?? {}).flatMap(([path, methods]) =>
  Object.entries(methods as Record<string, Operation>).map(([method, operation]) => ({
    name: `${method.toUpperCase()} ${path}`,
    path,
    operation,
  })),
);

describe('the API documentation', () => {
  it('covers every route', () => {
    // Middleware registers as ALL; everything else is a real route.
    const routes = app.routes
      .filter((route) => route.method !== 'ALL')
      .map((route) => `${route.method} ${route.path.replace(/:(\w+)/g, '{$1}')}`);
    expect(routes.length).toBeGreaterThan(0);
    expect([...new Set(routes)].sort()).toEqual(operations.map((operation) => operation.name).sort());
  });

  it.each(operations)('$name says what it does and what it answers', ({ path, operation }) => {
    expect(operation.summary).toBeTruthy();
    expect(operation.operationId).toBeTruthy();
    expect(operation.tags).toHaveLength(1);
    expect(Object.keys(operation.responses).some((status) => status.startsWith('2'))).toBe(true);
    for (const [status, response] of Object.entries(operation.responses)) {
      if (status !== '204') expect(response.content, `the ${status} answer has no schema`).toBeTruthy();
    }
    if (path.startsWith('/v1/')) expect(operation.security).toEqual([{ bearer: [] }]);
  });

  it('is committed, so every PR shows how the API changes (run pnpm openapi)', async () => {
    expect((await readFile('openapi.json', 'utf8')).replaceAll('\r\n', '\n')).toBe(formatDocument(document));
  });
});
