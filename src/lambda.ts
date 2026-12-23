import { handle } from '@hono/aws-lambda';
import { createApp } from './app';
import { loadDeployment } from './config';
import { connect } from './db/client';
import { dependencies } from './dependencies';
import { gatewayIdentity } from './identity/gateway';
import { readSecret } from './secrets';

// Runs once per instance, then every request on that instance reuses it. This is the only file that
// knows the API runs on Lambda.
const { corner, secretNames, login, logLevel } = loadDeployment();
const { db } = connect(login(corner.app, await readSecret(secretNames.app)), { max: 1 });

const version = process.env.AWS_LAMBDA_FUNCTION_VERSION ?? 'unknown';
export const handler = handle(createApp(dependencies(db, gatewayIdentity, { logLevel, version })));
