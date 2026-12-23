import { z } from 'zod';
import type { Target } from './db/client';
import { type Corner, type Passwords, cornerOf } from './db/corner';

const logLevel = z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info');

const configSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  PORT: z.coerce.number().int().min(1).max(65535).default(3100),
  LOG_LEVEL: logLevel,
});
export type Config = z.infer<typeof configSchema>;

/** The settings of the local server. */
export const loadConfig = (env?: NodeJS.ProcessEnv): Config => readSettings(configSchema, env);

const deploymentSchema = z.object({
  PROJECT: z.string(),
  ENVIRONMENT: z.string(),
  DATABASE_HOST: z.string().min(1),
  DATABASE_PORT: z.coerce.number().int().default(5432),
  LOG_LEVEL: logLevel,
});

/** What a deployed function knows about its environment. The infrastructure sets the variables. */
export type Deployment = {
  corner: Corner;
  logLevel: string;
  /** Where each password is kept. A function may only read the ones it needs. */
  secretNames: Passwords & { master: string };
  /** A login on this environment's database server. */
  login: (user: string, password: string, database?: string) => Target;
};

export function loadDeployment(env?: NodeJS.ProcessEnv): Deployment {
  const settings = readSettings(deploymentSchema, env);
  const { PROJECT, ENVIRONMENT, DATABASE_HOST: host, DATABASE_PORT: port, LOG_LEVEL } = settings;
  const corner = cornerOf(PROJECT, ENVIRONMENT);
  return {
    corner,
    logLevel: LOG_LEVEL,
    secretNames: {
      master: `/${PROJECT}/shared/database/master-password`,
      owner: `/${PROJECT}/${ENVIRONMENT}/database/owner-password`,
      app: `/${PROJECT}/${ENVIRONMENT}/database/app-password`,
      reader: `/${PROJECT}/${ENVIRONMENT}/database/reader-password`,
    },
    login: (user, password, database = corner.database) => ({
      host,
      port,
      database,
      user,
      password,
      // Encrypted, and the server has to prove who it is. Only a database on this very machine, as in the
      // tests, is let off.
      ssl: !['localhost', '127.0.0.1', '::1'].includes(host),
    }),
  };
}

/** Reads settings once at startup, so a missing one stops the process instead of a request. */
export function readSettings<T extends z.ZodType>(schema: T, env: NodeJS.ProcessEnv = process.env): z.infer<T> {
  const result = schema.safeParse(env);
  if (!result.success) throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  return result.data;
}
