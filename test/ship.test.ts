import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { fakeLambda } from './fake-lambda';
import { fakeParameterStore } from './fake-parameter-store';
import { request, run } from './run-function';

// Releases, from the empty functions Terraform makes to a version that has to be taken back. The script is
// the one the pipeline runs, and so are the bundles and the database. Only AWS is played by a stand-in.

const { master } = inject('logins');
const api = 'arche-trial-api';
let store: Awaited<ReturnType<typeof fakeParameterStore>>;
let aws: Awaited<ReturnType<typeof fakeLambda>>;
let folder: string;

/** Runs scripts/ship.ts. `code` replaces the built functions with others. */
async function ship(...args: string[]): Promise<{ failed: boolean; output: string }> {
  const settings = {
    ...process.env,
    AWS_REGION: 'eu-central-1',
    AWS_ACCESS_KEY_ID: 'test',
    AWS_SECRET_ACCESS_KEY: 'test',
    AWS_ENDPOINT_URL_LAMBDA: aws.url,
    GITHUB_STEP_SUMMARY: '',
  };
  return run(process.execPath, ['scripts/ship.ts', 'trial', '--url', aws.address, '--patience', '2', ...args], {
    env: settings,
  }).then(
    ({ stdout }) => ({ failed: false, output: stdout }),
    (error: unknown) => ({ failed: true, output: (error as { stdout: string }).stdout }),
  );
}

/** A folder of builds: the real ones, unless a test wants something broken in their place. */
async function build(name: string, broken: { api?: string; migrator?: string } = {}): Promise<string> {
  const target = path.join(folder, name);
  await mkdir(target, { recursive: true });
  for (const part of ['api', 'migrator'] as const) {
    let code = path.join(folder, 'built', part);
    if (broken[part]) {
      code = path.join(target, part);
      await mkdir(code);
      await writeFile(path.join(code, 'index.mjs'), broken[part]);
    }
    await writeFile(path.join(target, `${part}.zip`), code);
  }
  return target;
}
const liveVersion = () => aws.functions.get(api)?.live.FunctionVersion;

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'arche-ship-'));
  await run(process.execPath, ['--import', 'tsx', 'scripts/build-lambda.ts', path.join(folder, 'built')]);
  await mkdir(path.join(folder, 'placeholder'));
  await writeFile(
    path.join(folder, 'placeholder/index.mjs'),
    `export const handler = async () => ({ statusCode: 503, body: 'Nothing has been released here yet.' });`,
  );
  store = await fakeParameterStore();
  store.parameters.set('/arche/shared/database/master-password', master.password);
  aws = await fakeLambda(
    () => ({
      PROJECT: 'arche',
      ENVIRONMENT: 'trial',
      DATABASE_HOST: master.host,
      DATABASE_PORT: String(master.port),
      DATABASE_MASTER_USER: master.user,
      APP_CONNECTIONS: '5',
      LOG_LEVEL: 'silent',
      AWS_REGION: 'eu-central-1',
      AWS_ACCESS_KEY_ID: 'test',
      AWS_SECRET_ACCESS_KEY: 'test',
      AWS_ENDPOINT_URL_SSM: store.url,
    }),
    path.join(folder, 'placeholder'),
  );
  aws.gateway.api = api;
}, 60_000);
afterAll(async () => {
  store.close();
  aws.close();
  await rm(folder, { recursive: true, force: true });
});

describe('a release', { timeout: 90_000 }, () => {
  it('takes an environment from nothing to answering visitors', async () => {
    const { failed, output } = await ship('--from', await build('first'));
    expect(output).toMatch(/Applied \d+ new migration/);
    expect(output).toContain('Version 2 is live on trial. The one before was 1.');
    expect(failed).toBe(false);
    const created = await aws.call(api, '2', request('POST', '/v1/notes', { title: 'Kept' }));
    expect(created).toMatchObject({ statusCode: 201 });
  });

  it('does not go back to a version that no longer works', async () => {
    // Before the first release there was only the placeholder.
    const { failed, output } = await ship('--back');
    expect(failed).toBe(true);
    expect(output).toContain("Version 1 isn't healthy, so nobody gets it");
    expect(liveVersion()).toBe('2');
  });

  it('never gives visitors a version that cannot start', async () => {
    const { failed, output } = await ship(
      '--from',
      await build('broken', { api: 'throw new Error("No such module");' }),
    );
    expect(failed).toBe(true);
    expect(output).toContain('No such module');
    expect(liveVersion()).toBe('2');
  });

  it('leaves the old version alone when a migration fails', async () => {
    const migrator = `export const handler = async ({ action }) => {
      if (action === 'migrate') throw new Error('column "title" contains null values');
      return {};
    };`;
    const { failed, output } = await ship('--from', await build('bad-migration', { migrator }));
    expect(failed).toBe(true);
    expect(output).toContain('contains null values');
    expect(liveVersion()).toBe('2');
  });

  it('takes a version back when it fails for visitors', async () => {
    aws.gateway.brokenFor = String((aws.functions.get(api)?.versions.length ?? 0) + 1);
    const { failed, output } = await ship('--from', await build('unreachable'));
    expect(failed).toBe(true);
    expect(output).toMatch(/Version \d+ failed for visitors, so 2 is back/);
    expect(liveVersion()).toBe('2');
    aws.gateway.brokenFor = '';
  });

  it('can be taken back later, and loses no data', async () => {
    await ship('--from', await build('next'));
    const next = liveVersion();
    expect(next).not.toBe('2');

    const { output } = await ship('--back');
    expect(output).toContain('Back on version 2 on trial');
    expect(liveVersion()).toBe('2');
    const listed = (await aws.call(api, '2', request('GET', '/v1/notes'))) as { body: string };
    expect(JSON.parse(listed.body)).toMatchObject({ items: [{ title: 'Kept' }] });

    // And forward again, when going back turns out not to help.
    await ship('--back');
    expect(liveVersion()).toBe(next);
  });
});
