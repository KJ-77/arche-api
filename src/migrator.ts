import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { type Deployment, loadDeployment, readSettings } from './config';
import { connect } from './db/client';
import { applyMigrations } from './db/migrate';
import { provision } from './db/provision';
import { createSecret, findSecret, readSecret } from './secrets';

const eventSchema = z.object({ action: z.enum(['provision', 'migrate']) });

/**
 * The function that changes databases. It sits in the private network beside the server, so no laptop and
 * no pipeline ever connects to it.
 *
 *   provision   creates the environment's database, logins and passwords. Repeating it is harmless
 *   migrate     applies new migrations. Every release calls it before the new code goes live
 */
export async function handler(event: unknown) {
  const { action } = eventSchema.parse(event);
  const deployment = loadDeployment();
  const { database } = deployment.corner;
  if (action === 'migrate') return { action, database, applied: await migrate(deployment) };
  await setUp(deployment);
  return { action, database };
}

async function setUp({ corner, secretNames, login }: Deployment): Promise<void> {
  const settings = readSettings(
    z.object({
      DATABASE_MASTER_USER: z.string().min(1),
      // How many connections the API may hold here. Staging gets few, because it shares the server.
      APP_CONNECTIONS: z.coerce.number().int().min(1),
    }),
  );
  const master = login(settings.DATABASE_MASTER_USER, await readSecret(secretNames.master), 'postgres');
  const passwords = {
    owner: await findOrCreate(secretNames.owner),
    app: await findOrCreate(secretNames.app),
    reader: await findOrCreate(secretNames.reader),
  };
  await provision(master, corner, passwords, { connections: settings.APP_CONNECTIONS, statementTimeout: '10s' });
}

async function migrate({ corner, secretNames, login }: Deployment): Promise<number> {
  const { db, close } = connect(login(corner.owner, await readSecret(secretNames.owner)), { max: 1 });
  try {
    // The migrations are in the bundle, beside the code. Lambda says where it unpacked that.
    return await applyMigrations(db, path.join(process.env.LAMBDA_TASK_ROOT ?? '.', 'drizzle'));
  } finally {
    await close();
  }
}

/** Kept when it exists: the API may be signed in with it right now. */
async function findOrCreate(name: string): Promise<string> {
  const existing = await findSecret(name);
  if (existing) return existing;
  const password = randomBytes(32).toString('base64url');
  await createSecret(name, password);
  return password;
}
