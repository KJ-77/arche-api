import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';

type Request = { Name: string; Value?: string; Overwrite?: boolean };

/** Speaks as much of Parameter Store's protocol as the app uses, so the real AWS client runs in the tests. */
export async function fakeParameterStore() {
  const parameters = new Map<string, string>();
  const answer = (action: string | undefined, { Name, Value, Overwrite }: Request): [number, object] => {
    if (action === 'PutParameter' && Value !== undefined) {
      if (parameters.has(Name) && !Overwrite) return [400, { __type: 'ParameterAlreadyExists' }];
      parameters.set(Name, Value);
      return [200, { Version: 1 }];
    }
    const found = parameters.get(Name);
    if (found === undefined) return [400, { __type: 'ParameterNotFound' }];
    return [200, { Parameter: { Name, Value: found, Type: 'SecureString' } }];
  };

  const server = createServer((request, response) => {
    void text(request).then((body) => {
      const action = String(request.headers['x-amz-target']).split('.')[1];
      const [status, content] = answer(action, JSON.parse(body) as Request);
      response.writeHead(status, { 'content-type': 'application/x-amz-json-1.1' }).end(JSON.stringify(content));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, parameters, close: () => void server.close() };
}
