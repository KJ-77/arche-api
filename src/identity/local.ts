import { SignJWT, jwtVerify } from 'jose';
import type { IdentityResolver } from './identity';

/**
 * Local adapter: signs its own tokens, so development needs no cloud account.
 * Only `server.ts` and the tests import this file. `lambda.ts` never does, so none of it is deployed
 * and the key below opens nothing.
 */
const key = new TextEncoder().encode('arche-local-development-only');
const issuer = 'arche-local';

export function issueLocalToken(email: string): Promise<string> {
  return new SignJWT({ token_use: 'access' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(issuer)
    .setSubject(`local|${email.trim().toLowerCase()}`)
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(key);
}

export const localIdentity: IdentityResolver = async (c) => {
  const token = c.req.header('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key, { issuer, algorithms: ['HS256'] });
    return payload.sub ? { subject: payload.sub } : null;
  } catch {
    return null; // expired or tampered with: the same as not signed in
  }
};
