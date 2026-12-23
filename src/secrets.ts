import { GetParameterCommand, ParameterNotFound, PutParameterCommand, SSMClient } from '@aws-sdk/client-ssm';

// Passwords live in AWS Parameter Store: encrypted, and free in its standard tier. The infrastructure decides
// which function may read which one.
const store = new SSMClient({ maxAttempts: 3 });

/** The value, or null when nothing has that name yet. */
export async function findSecret(name: string): Promise<string | null> {
  try {
    const { Parameter } = await store.send(new GetParameterCommand({ Name: name, WithDecryption: true }));
    return Parameter?.Value ?? null;
  } catch (error) {
    if (error instanceof ParameterNotFound) return null;
    throw error;
  }
}

export async function readSecret(name: string): Promise<string> {
  const value = await findSecret(name);
  if (!value) throw new Error(`The secret ${name} doesn't exist. Has this environment been provisioned?`);
  return value;
}

/** Refuses to replace a secret that exists, because the app may be using it right now. */
export async function createSecret(name: string, value: string): Promise<void> {
  await store.send(new PutParameterCommand({ Name: name, Value: value, Type: 'SecureString', Overwrite: false }));
}
