import { once } from 'node:events';
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { request, runFunction } from './run-function';

type Fake = { latest: string; versions: string[]; live: { FunctionVersion: string; Description: string } };

/**
 * Speaks as much of Lambda's protocol as scripts/ship.ts uses, with an API Gateway in front. The functions
 * really run. Instead of a zip, their "code" is the path of the folder it would have held.
 */
export async function fakeLambda(settingsOf: (name: string) => Record<string, string>, placeholder: string) {
  const functions = new Map<string, Fake>();
  const get = (name: string): Fake => {
    const known = functions.get(name);
    if (known) return known;
    // As Terraform leaves it: a first version that only says nothing is here yet.
    const made = { latest: placeholder, versions: [placeholder], live: { FunctionVersion: '1', Description: '' } };
    functions.set(name, made);
    return made;
  };
  const call = (name: string, version: string | null, event: unknown) => {
    const { latest, versions } = get(name);
    const folder = version ? versions[Number(version) - 1] : latest;
    if (!folder) throw new Error(`${name} has no version ${version ?? ''}`);
    return runFunction(folder, event, { ...settingsOf(name), AWS_LAMBDA_FUNCTION_VERSION: version ?? '$LATEST' });
  };
  const ready = { State: 'Active', LastUpdateStatus: 'Successful' };

  const lambda = await serve(async (incoming, response) => {
    const { pathname, searchParams } = new URL(incoming.url ?? '', 'http://fake');
    const [, , , name = '', what = ''] = pathname.split('/');
    const body = await text(incoming);
    const fake = get(name);
    const input = () => JSON.parse(body) as Record<string, string>;
    const answer = (content: unknown) => response.end(JSON.stringify(content));

    if (what === 'code') {
      const { ZipFile = '', Publish } = input();
      fake.latest = Buffer.from(ZipFile, 'base64').toString();
      if (Publish) fake.versions.push(fake.latest);
      return answer({ ...ready, Version: Publish ? String(fake.versions.length) : '$LATEST' });
    }
    if (what === 'aliases') {
      if (incoming.method === 'PUT') fake.live = { ...fake.live, ...input() };
      return answer(fake.live);
    }
    if (what === 'invocations') {
      return call(name, searchParams.get('Qualifier'), JSON.parse(body)).then(answer, (error: unknown) => {
        response.setHeader('x-amz-function-error', 'Unhandled');
        answer({ errorMessage: String(error) });
      });
    }
    return answer(what === 'configuration' ? ready : { Configuration: ready });
  });

  /** Set by a test, to break the public address for one version. */
  const gateway = { api: '', brokenFor: '' };
  const front = await serve(async (incoming, response) => {
    const url = incoming.url ?? '';
    const { FunctionVersion } = get(gateway.api).live;
    // The routes of the real gateway: GET /health, and /v1/{proxy+} for signed-in people, which needs something
    // after the last slash.
    if (/^\/v1\/[^/?]/.test(url)) return response.writeHead(401).end('{"message":"Unauthorized"}');
    if (url !== '/health') return response.writeHead(404).end('{"message":"Not Found"}');
    if (FunctionVersion === gateway.brokenFor)
      return response.writeHead(500).end('{"message":"Internal Server Error"}');
    const { statusCode, body } = (await call(gateway.api, FunctionVersion, request('GET', url))) as {
      statusCode: number;
      body: string;
    };
    return response.writeHead(statusCode).end(body);
  });

  return {
    functions,
    gateway,
    call,
    url: lambda.url,
    address: front.url,
    close: () => [lambda, front].forEach((server) => server.close()),
  };
}

async function serve(handle: (incoming: IncomingMessage, response: ServerResponse) => Promise<unknown>) {
  const server = createServer((incoming, response) => {
    handle(incoming, response).catch((error: unknown) => response.writeHead(500).end(String(error)));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => void server.close() };
}
