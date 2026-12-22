import type { IdentityResolver } from './identity';

/**
 * Deployed adapter. API Gateway has already checked the token's signature, issuer, audience and
 * expiry, and passes its claims along. The function has no internet access, so it couldn't fetch
 * the signing keys itself, and it never trusts the raw Authorization header.
 */
export const gatewayIdentity: IdentityResolver = async (c) => {
  const claims = c.env.event?.requestContext.authorizer?.jwt?.claims;
  // Only access tokens. An ID token describes a person; it isn't a permission to call the API.
  if (claims?.token_use !== 'access' || typeof claims.sub !== 'string' || !claims.sub) return null;
  return { subject: claims.sub };
};
