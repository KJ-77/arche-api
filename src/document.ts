import { pino } from 'pino';
import { type AppDependencies, createApp } from './app';
import { documentInfo } from './http/openapi';

/** Builds the API's documentation without a database: describing the routes never calls them. */
export function buildDocument() {
  const unused = {} as Pick<AppDependencies, 'users' | 'notes'>;
  const app = createApp({
    ...unused,
    identify: () => null,
    ping: () => Promise.resolve(),
    version: '',
    logger: pino({ level: 'silent' }),
  });
  return { app, document: app.getOpenAPI31Document(documentInfo) };
}

export const formatDocument = (document: unknown) => `${JSON.stringify(document, null, 2)}\n`;
