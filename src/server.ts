import { serve } from '@hono/node-server';
import { Scalar } from '@scalar/hono-api-reference';
import { z } from 'zod';
import { createApp } from './app';
import { loadConfig } from './config';
import { connect } from './db/client';
import { dependencies } from './dependencies';
import { documentInfo } from './http/openapi';
import { issueLocalToken, localIdentity } from './identity/local';

// The local entry point: the real app, plus a stand-in for sign-in and a page to browse the docs.
const config = loadConfig();
const { db, close } = connect(config.DATABASE_URL, { max: 10 });
const app = createApp(dependencies(db, localIdentity, { logLevel: config.LOG_LEVEL, version: 'local' }));

app.doc31('/openapi.json', documentInfo);
app.get('/docs', Scalar({ url: '/openapi.json', pageTitle: 'Arche API' }));
app.post('/local/sign-in', async (c) => {
  const body = z.object({ email: z.email() }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: { code: 'VALIDATION_FAILED', message: 'Enter an email address.' } }, 400);
  return c.json({ token: await issueLocalToken(body.data.email) });
});

// Bound to this machine only: local sign-in accepts any email address.
const server = serve({ fetch: app.fetch, port: config.PORT, hostname: '127.0.0.1' }, () => {
  console.log(`API   http://localhost:${config.PORT}\nDocs  http://localhost:${config.PORT}/docs`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(() => void close().then(() => process.exit(0))));
}
