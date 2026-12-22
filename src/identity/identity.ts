import type { Context } from 'hono';
import type { AppEnv } from '../http/env';

/** Who is calling, as the sign-in provider knows them. */
export type Identity = { subject: string };

/**
 * Port: turns a request into an identity, or null when nobody is signed in.
 * Deployed, `gateway.ts` answers it. On a developer's machine, `local.ts` does.
 */
export type IdentityResolver = (c: Context<AppEnv>) => Identity | null | Promise<Identity | null>;
