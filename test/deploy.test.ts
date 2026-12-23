import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';
import { fakeParameterStore } from './fake-parameter-store';

// A first deploy, from an empty server to an answered request, with the very files that would ship. It
// catches what only goes wrong once the code is bundled.

const run = promisify(execFile);
const { master } = inject('logins');
let store: Awaited<ReturnType<typeof fakeParameterStore>>;
let bundle: string;

/** Starts a fresh Node, as Lambda does, and calls the function once. */
async function invoke(name: 'api' | 'migrator', event: unknown): Promise<unknown> {
  const folder = path.join(bundle, name);
  const script = `
    const { handler } = await import(process.argv[1]);
    const answer = await handler(JSON.parse(process.argv[2]), {});
    process.stdout.write('ANSWER' + JSON.stringify(answer), () => process.exit(0));`;
  const { stdout } = await run(
    process.execPath,
    ['--input-type=module', '-e', script, pathToFileURL(path.join(folder, 'index.mjs')).href, JSON.stringify(event)],
    {
      cwd: folder,
      // Only what the infrastructure will set. Nothing leaks in from this machine.
      env: {
        SystemRoot: process.env.SystemRoot,
        LAMBDA_TASK_ROOT: folder,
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
      },
    },
  );
  return JSON.parse(stdout.slice(stdout.indexOf('ANSWER') + 'ANSWER'.length));
}

const request = (method: string, url: string, body?: object) => ({
  version: '2.0',
  rawPath: url,
  rawQueryString: '',
  headers: { host: 'api.example.com', 'content-type': 'application/json' },
  requestContext: {
    http: { method, path: url, protocol: 'HTTP/1.1', sourceIp: '192.0.2.1', userAgent: 'test' },
    authorizer: { jwt: { claims: { sub: 'user-1', token_use: 'access' } } },
  },
  body: body && JSON.stringify(body),
  isBase64Encoded: false,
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

  expect(await invoke('api', request('GET', '/health'))).toMatchObject({ statusCode: 200, body: '{"status":"ok"}' });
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
