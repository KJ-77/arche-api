// Runs every check at once, then says which passed. GitHub Actions runs this same command, so green here
// means green there.
//
//   pnpm verify            run the checks
//   pnpm verify --status   has this exact code already passed? Answers without running anything
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { type Check, checks } from './checks.ts';

type Outcome = { name: string; passed: boolean; seconds: number; detail?: string };
export type Results = { fingerprint: string; passed: boolean; finishedAt: string; checks: Outcome[] };

const resultsFile = 'node_modules/.cache/verify.json';

// The project's own tools come first, however this was started: another version installed on the machine
// could give another answer. Windows may spell the variable "Path".
const pathName = Object.keys(process.env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
const toolsFirst = { [pathName]: [path.resolve('node_modules/.bin'), process.env[pathName]].join(path.delimiter) };

/** A hash of every file git would commit. Any edit changes it, and undoing the edit changes it back. */
function fingerprint(): string {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8' });
  const hash = createHash('sha256');
  for (const file of [...new Set(files.split('\0'))].filter(Boolean).sort()) {
    hash.update(`${file}\0`);
    try {
      hash.update(readFileSync(file));
    } catch {
      hash.update('deleted');
    }
  }
  return hash.digest('hex');
}

function run({ name, command, env, detail }: Check): Promise<Outcome & { output: string }> {
  const started = performance.now();
  return new Promise((resolve) => {
    const child = spawn(command, { shell: true, env: { ...process.env, ...toolsFirst, NO_COLOR: '1', ...env } });
    let output = '';
    const collect = (chunk: Buffer) => (output += chunk.toString());
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('close', (code) => {
      const seconds = Math.round((performance.now() - started) / 100) / 10;
      const found = detail?.[0].exec(output)?.[0].replace(...detail);
      console.log(`  ${code === 0 ? '✓' : '✗'} ${name.padEnd(12)} ${seconds.toFixed(1).padStart(5)}s  ${found ?? ''}`);
      resolve({ name, passed: code === 0, seconds, output, ...(found ? { detail: found } : {}) });
    });
  });
}

function status(): { passed: boolean; message: string } {
  let last: Results;
  try {
    last = JSON.parse(readFileSync(resultsFile, 'utf8')) as Results;
  } catch {
    return { passed: false, message: 'The checks have never run on this code.' };
  }
  if (last.fingerprint !== fingerprint())
    return { passed: false, message: 'The code changed since the checks last ran.' };
  const failed = last.checks.filter((check) => !check.passed).map((check) => check.name);
  if (failed.length > 0) return { passed: false, message: `These checks fail: ${failed.join(', ')}.` };
  return { passed: true, message: `This exact code passed all ${last.checks.length} checks.` };
}

if (process.argv.includes('--status')) {
  const { passed, message } = status();
  console.log(message);
  process.exit(passed ? 0 : 1);
}

console.log(`Running ${checks.length} checks at once.`);
const before = fingerprint();
const outcomes = await Promise.all(checks.map(run));
const failed = outcomes.filter((outcome) => !outcome.passed);

for (const { name, output } of failed) console.log(`\n── ${name} ${'─'.repeat(60 - name.length)}\n${output.trim()}`);

const after = fingerprint();
const results: Results = {
  fingerprint: after,
  passed: failed.length === 0 && before === after,
  finishedAt: new Date().toISOString(),
  checks: outcomes.map(({ name, passed, seconds, detail }) => ({
    name,
    passed,
    seconds,
    ...(detail ? { detail } : {}),
  })),
};
if (before === after) {
  mkdirSync(path.dirname(resultsFile), { recursive: true });
  writeFileSync(resultsFile, JSON.stringify(results, null, 2));
}

console.log(
  failed.length > 0
    ? `\n${failed.length} of ${checks.length} checks failed: ${failed.map((outcome) => outcome.name).join(', ')}.`
    : before === after
      ? `\nAll ${checks.length} checks passed.`
      : '\nThe code changed while the checks ran, so this run proves nothing. Run them again.',
);
process.exit(results.passed ? 0 : 1);
