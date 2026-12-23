import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';
import { fakeParameterStore } from './fake-parameter-store';
import { request, run, runFunction } from './run-function';

// A first deploy, from an empty server to an answered request, with the very files that would ship. It
// catches what only goes wrong once the code is bundled.

const { master } = inject('logins');
let store: Awaited<ReturnType<typeof fakeParameterStore>>;
let bundle: string;

/** Calls a built function with only what the infrastructure will set. */
const invoke = (name: 'api' | 'migrator', event: unknown) =>
  runFunction(path.join(bundle, name), event, {
    PROJECT: 'arche',
    ENVIRONMENT: 'rehearsal',
    DATABASE_HOST: master.host,
    DATABASE_PORT: String(master.port),
    ...(name === 'migrator' ? { DATABASE_MASTER_USER: master.user, APP_CONNECTIONS: '5' } : {}),
    LOG_LEVEL: 'silent',
    AWS_REGION: 'eu-central-1',
    AWS_ACCESS_KEY_ID: 'test',
    AWS_SECRET_ACCESS_KEY: 'test',
    AWS_ENDPOINT_URL_SSM: store.url,
    AWS_LAMBDA_FUNCTION_VERSION: '7',
  });

beforeAll(async () => {
  store = await fakeParameterStore();
  bundle = await mkdtemp(path.join(tmpdir(), 'arche-bundle-'));
  await run(process.execPath, ['--import', 'tsx', 'scripts/build-lambda.ts', bundle]);
}, 60_000);
afterAll(async () => {
  store.close();
  await rm(bundle, { recursive: true, force: true });
});

it('goes from an empty server to an answered request', { timeout: 60_000 }, async () => {
  await expect(invoke('api', request('GET', '/health'))).rejects.toThrow(/Has this environment been provisioned/);

  // The infrastructure stores the master password. Everything after that takes care of itself.
  store.parameters.set('/arche/shared/database/master-password', master.password);
  expect(await invoke('migrator', { action: 'provision' })).toEqual({
    action: 'provision',
    database: 'arche_rehearsal',
  });
  const migrations = (await readdir('drizzle')).filter((file) => file.endsWith('.sql'));
  expect(await invoke('migrator', { action: 'migrate' })).toMatchObject({ applied: migrations.length });

  expect(await invoke('api', request('GET', '/health'))).toMatchObject({
    statusCode: 200,
    body: '{"status":"ok","version":"7"}',
  });
  const created = await invoke('api', request('POST', '/v1/notes', { title: 'First' }));
  expect(created).toMatchObject({ statusCode: 201 });

  // Every later release: nothing new to apply, the same passwords, the same data.
  const before = new Map(store.parameters);
  await invoke('migrator', { action: 'provision' });
  expect(await invoke('migrator', { action: 'migrate' })).toMatchObject({ applied: 0 });
  expect(store.parameters).toEqual(before);
  const listed = (await invoke('api', request('GET', '/v1/notes'))) as { body: string };
  expect(JSON.parse(listed.body)).toMatchObject({ items: [{ title: 'First' }] });
});

it('refuses an action it does not know', async () => {
  await expect(invoke('migrator', { action: 'drop' })).rejects.toThrow(/provision/);
});
