import { execFile } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

export const run = promisify(execFile);

/** Starts a fresh Node, as Lambda does, and calls a built function once with exactly these settings. */
export async function runFunction(folder: string, event: unknown, settings: Record<string, string>): Promise<unknown> {
  const script = `
    const { handler } = await import(process.argv[1]);
    const answer = await handler(JSON.parse(process.argv[2]), {});
    process.stdout.write('ANSWER' + JSON.stringify(answer), () => process.exit(0));`;
  const { stdout } = await run(
    process.execPath,
    ['--input-type=module', '-e', script, pathToFileURL(path.join(folder, 'index.mjs')).href, JSON.stringify(event)],
    // Nothing else leaks in from this machine.
    { cwd: folder, env: { SystemRoot: process.env.SystemRoot, LAMBDA_TASK_ROOT: folder, ...settings } },
  );
  return JSON.parse(stdout.slice(stdout.indexOf('ANSWER') + 'ANSWER'.length));
}

/** A request as API Gateway hands it over. Its token was already checked, so only the claims are left. */
export const request = (method: string, url: string, body?: object) => ({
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
