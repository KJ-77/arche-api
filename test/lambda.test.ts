import { handle } from '@hono/aws-lambda';
import { describe, expect, it } from 'vitest';
import { gatewayIdentity } from '../src/identity/gateway';
import { issueLocalToken } from '../src/identity/local';
import { harness } from './harness';

const { app } = harness({ identify: gatewayIdentity });
const handler = handle(app);

/** What API Gateway sends (payload format 2.0). `claims` is there only once its authorizer passed. */
function send(claims?: Record<string, string>, headers: Record<string, string> = {}) {
  const event = {
    version: '2.0',
    routeKey: '$default',
    rawPath: '/v1/notes',
    rawQueryString: 'limit=5',
    headers: { host: 'api.example.com', ...headers },
    requestContext: {
      http: { method: 'GET', path: '/v1/notes', protocol: 'HTTP/1.1', sourceIp: '192.0.2.1', userAgent: 'test' },
      ...(claims ? { authorizer: { jwt: { claims, scopes: null } } } : {}),
    },
    isBase64Encoded: false,
  };
  return handler(event as never, {} as never) as Promise<{ statusCode: number; body: string }>;
}

describe('on Lambda', () => {
  it('trusts the claims the gateway checked', async () => {
    const response = await send({ sub: 'user-1', token_use: 'access' });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ items: [], nextCursor: null });
  });

  it('refuses an ID token, and a request the gateway did not vouch for', async () => {
    expect((await send({ sub: 'user-1', token_use: 'id' })).statusCode).toBe(401);
    expect((await send()).statusCode).toBe(401);
    // A token in the header means nothing here, not even a valid local one.
    const authorization = `Bearer ${await issueLocalToken('ana@example.com')}`;
    expect((await send(undefined, { authorization })).statusCode).toBe(401);
  });
});
