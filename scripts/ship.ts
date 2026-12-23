// Puts a build live in one environment, and takes it back if visitors don't get what they should.
//
//   node scripts/ship.ts staging --from <folder> --url <address>    the folder holds api.zip and migrator.zip
//   node scripts/ship.ts staging --back --url <address>             return to the version before
//
// The order matters. The database changes first, while the old code still runs, which is why the checks
// refuse migrations the old code can't live with. The new code then has to prove itself before anybody
// gets it.
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import {
  GetAliasCommand,
  InvokeCommand,
  LambdaClient,
  UpdateAliasCommand,
  UpdateFunctionCodeCommand,
  waitUntilFunctionUpdatedV2,
  waitUntilPublishedVersionActive,
} from '@aws-sdk/client-lambda';

const {
  positionals: [environment],
  values: { from, url, back, patience },
} = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: 'string' },
    url: { type: 'string' },
    back: { type: 'boolean' },
    // How many seconds visitors may take to get the new version. AWS usually needs one or two.
    patience: { type: 'string', default: '30' },
  },
});
if (!environment || !url || Boolean(from) === Boolean(back)) {
  throw new Error('Usage: node scripts/ship.ts <environment> --url <address> (--from <folder> | --back)');
}

const { name } = JSON.parse(readFileSync('package.json', 'utf8')) as { name: string };
const [api, migrator] = ['api', 'migrator'].map((part) => `${name.replace(/-api$/, '')}-${environment}-${part}`) as [
  string,
  string,
];
const lambda = new LambdaClient({ maxAttempts: 5 });
const waiting = { client: lambda, maxWaitTime: 120 };

/** The request API Gateway would send for GET /health. */
const askForHealth = {
  version: '2.0',
  rawPath: '/health',
  rawQueryString: '',
  headers: { host: 'release' },
  requestContext: {
    http: { method: 'GET', path: '/health', protocol: 'HTTP/1.1', sourceIp: '127.0.0.1', userAgent: 'release' },
  },
  isBase64Encoded: false,
};

try {
  await (from ? ship(from, url) : goBack(url));
} catch (error) {
  say(`❌ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}

async function ship(folder: string, address: string): Promise<void> {
  const zip = (part: string) => readFileSync(path.join(folder, `${part}.zip`));

  await lambda.send(new UpdateFunctionCodeCommand({ FunctionName: migrator, ZipFile: zip('migrator') }));
  await waitUntilFunctionUpdatedV2(waiting, { FunctionName: migrator });
  await call(migrator, { action: 'provision' });
  const { applied } = (await call(migrator, { action: 'migrate' })) as { applied: number };
  say(applied === 0 ? 'The database was up to date.' : `Applied ${applied} new migration${applied === 1 ? '' : 's'}.`);

  const { Version: next } = await lambda.send(
    new UpdateFunctionCodeCommand({ FunctionName: api, ZipFile: zip('api'), Publish: true }),
  );
  if (!next) throw new Error(`AWS didn't say which version of ${api} it made.`);
  await waitUntilPublishedVersionActive(waiting, { FunctionName: api, Qualifier: next });
  const health = (await call(api, askForHealth, next)) as { statusCode: number; body: string };
  if (health.statusCode !== 200) {
    throw new Error(`Version ${next} isn't healthy, so nobody gets it: ${health.body}`);
  }

  const current = await live();
  if (current.version === next) {
    say(`Version ${next} was already live on ${environment}.`);
    return;
  }
  await goLive({ version: next, before: current.version });
  try {
    await tryAsVisitor(address, next);
  } catch (error) {
    await goLive(current);
    throw new Error(`Version ${next} failed for visitors, so ${current.version} is back. ${String(error)}`, {
      cause: error,
    });
  }
  say(`✅ Version ${next} is live on ${environment}. The one before was ${current.version}.`);
}

async function goBack(address: string): Promise<void> {
  const { version, before } = await live();
  if (!before) throw new Error('There is no version to go back to.');
  await goLive({ version: before, before: version });
  await tryAsVisitor(address, before);
  say(`✅ Back on version ${before} on ${environment}. The database keeps its latest changes.`);
}

/** Which version visitors get, and which they got before that. */
type Live = { version: string; before: string | undefined };

async function live(): Promise<Live> {
  const alias = await lambda.send(new GetAliasCommand({ FunctionName: api, Name: 'live' }));
  if (!alias.FunctionVersion) throw new Error(`${api} has no live version.`);
  return { version: alias.FunctionVersion, before: /^before: (\d+)$/.exec(alias.Description ?? '')?.[1] };
}

async function goLive({ version, before }: Live): Promise<void> {
  await lambda.send(
    new UpdateAliasCommand({
      FunctionName: api,
      Name: 'live',
      FunctionVersion: version,
      Description: before ? `before: ${before}` : '',
    }),
  );
}

async function call(functionName: string, event: object, version?: string): Promise<unknown> {
  const { FunctionError, Payload } = await lambda.send(
    new InvokeCommand({
      FunctionName: functionName,
      Payload: JSON.stringify(event),
      ...(version ? { Qualifier: version } : {}),
    }),
  );
  const answer = Payload?.transformToString() ?? '';
  if (FunctionError) throw new Error(`${functionName} failed: ${answer.slice(0, 1000)}`);
  return JSON.parse(answer);
}

/** Keeps trying for a while, because the new version can take a moment to reach everybody. */
async function tryAsVisitor(address: string, version: string): Promise<void> {
  const deadline = Date.now() + Number(patience) * 1000;
  for (;;) {
    const problem = await whatIsWrong(address, version).catch((error: unknown) => String(error));
    if (!problem) return;
    if (Date.now() > deadline) throw new Error(problem);
    await wait(1000);
  }
}

async function whatIsWrong(address: string, version: string): Promise<string | null> {
  const health = await fetch(`${address}/health`, { signal: AbortSignal.timeout(10_000) });
  const text = await health.text();
  if (health.status !== 200) return `${address}/health answered ${health.status}: ${text.slice(0, 200)}`;
  const answeredBy = (JSON.parse(text) as { version: string }).version;
  if (answeredBy !== version) return `Visitors still get version ${answeredBy}.`;

  const locked = await fetch(`${address}/v1/`, { signal: AbortSignal.timeout(10_000) });
  if (locked.status !== 401) return `${address}/v1/ answered ${locked.status} without a token, instead of 401.`;
  return null;
}

/** Printed, and shown on the page of the workflow run. */
function say(line: string): void {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n\n`);
}
