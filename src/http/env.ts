import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';

/** The gateway's event. Public routes skip the authorizer, so its claims may be missing. */
type GatewayEvent = Omit<APIGatewayProxyEventV2WithJWTAuthorizer, 'requestContext'> & {
  requestContext: { authorizer?: { jwt?: { claims?: Record<string, unknown> } } };
};

export type AppEnv = {
  /** Present on Lambda only. */
  Bindings: { event?: GatewayEvent };
  Variables: { requestId: string; userId: string };
};
