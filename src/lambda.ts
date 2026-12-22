import { handle } from '@hono/aws-lambda';
import { createApp } from './app';
import { loadConfig } from './config';
import { connect } from './db/client';
import { dependencies } from './dependencies';
import { gatewayIdentity } from './identity/gateway';

// Runs once per instance, then every request on that instance reuses it. This is the only file that
// knows the API runs on Lambda.
const config = loadConfig();
const { db } = connect(config.DATABASE_URL, { max: 1 });

export const handler = handle(createApp(dependencies(db, gatewayIdentity, config.LOG_LEVEL)));
