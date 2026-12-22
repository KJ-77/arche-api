// The one-page report on a change: its risk, the lines to read, and what the checks found. The Report
// workflow runs this from main, so a pull request can't change how it is judged. The change is only read
// as text: none of its code runs.
//
//   pnpm report                                   about the files as they are now
//   node scripts/pr-report.ts --head <commit>     about a commit, compared with where it left main
//
// Also: --base <ref>, --results <verify.json>, --pull <address>, and --level <file> to save the level.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { sections } from './report-sections.ts';
import { writeReport } from './report.ts';
import { lineRules, rules } from './risk-rules.ts';
import { type ReadFile, assess, parseDiff } from './risk.ts';
import type { Results } from './verify.ts';

const { values: options } = parseArgs({
  options: {
    base: { type: 'string', default: 'origin/main' },
    head: { type: 'string' },
    results: { type: 'string' },
    pull: { type: 'string' },
    level: { type: 'string' },
  },
});

const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });

// Where the branch left main, so what others merged since then isn't blamed on it.
const base = git('merge-base', options.base, options.head ?? 'HEAD').trim();
const head = options.head && git('rev-parse', options.head).trim();
const read: ReadFile = (version, file) => {
  try {
    if (version === 'after' && !head) return readFileSync(file, 'utf8');
    return git('show', `${version === 'after' ? head : base}:${file}`);
  } catch {
    return '';
  }
};

const changes = parseDiff(
  git('diff', '--unified=0', '--no-color', '--no-ext-diff', '--find-renames', base, ...(head ? [head] : [])),
);
if (!head) {
  // Files nobody has added yet, which git diff leaves out.
  for (const file of git('ls-files', '-o', '--exclude-standard', '-z').split('\0').filter(Boolean)) {
    const lines = read('after', file).trimEnd().split('\n');
    changes.push({
      path: file,
      status: 'added',
      lines: lines.map((text, index) => ({ side: 'R', number: index + 1, text })),
    });
  }
}

function readResults(file: string): Results | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Results;
  } catch {
    return null;
  }
}

const { markdown, level } = writeReport({
  findings: changes.map((change) => assess(change, rules, lineRules, read)),
  extras: sections.map((section) => section({ changes, read })).filter((extra) => extra !== null),
  ...(options.results ? { results: readResults(options.results) } : {}),
  pull: options.pull,
  commit: head ? head.slice(0, 7) : 'the files as they are now',
});
console.log(markdown);
if (options.level) writeFileSync(options.level, level);
