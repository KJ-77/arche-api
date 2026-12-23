/** What `pnpm verify` runs. Each one is an ordinary command, so any of them can also be run alone. */
export type Check = {
  name: string;
  command: string;
  env?: Record<string, string>;
  /** Shown beside the result: what to look for in the output, and how to say it. */
  detail?: [find: RegExp, say: string];
};

export const checks: Check[] = [
  { name: 'Types', command: 'tsc' },
  { name: 'Lint', command: 'eslint . --max-warnings 0' },
  { name: 'Formatting', command: 'prettier --check . --log-level warn' },
  { name: 'Boundaries', command: 'depcruise src --output-type err', detail: [/(\d+) modules/, '$1 files'] },
  // On a real Postgres, so Docker has to be running.
  { name: 'Tests', command: 'vitest run', detail: [/Tests\s+(\d+) passed.*/, '$1 tests'] },
  { name: 'Migrations', command: 'node scripts/check-migrations.ts' },
  { name: 'Risk rules', command: 'node --test "scripts/*.test.ts"', detail: [/pass (\d+)/, '$1 tests'] },
  { name: 'Secrets', command: 'secretlint "**/*" --maskSecrets' },
  // Only what gets deployed: a weakness in a build tool can't be reached from the internet. Without a
  // connection it fails after a few seconds, because not checked isn't the same as safe.
  {
    name: 'Packages',
    command: 'pnpm audit --prod --audit-level high --config.fetch-retries=1 --config.fetch-retry-mintimeout=2000',
  },
];
