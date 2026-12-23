import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { writeReport } from './report.ts';
import type { Finding, Level, Line } from './risk.ts';
import type { Results } from './verify.ts';

const lines = (side: 'L' | 'R', ...numbers: number[]): Line[] => numbers.map((number) => ({ side, number, text: 'x' }));
const finding = (level: Level, path: string, what: string, read: Line[] = []): Finding => ({
  change: { path, status: 'modified', lines: read },
  level,
  what,
  generated: false,
  read,
});
const report = (findings: Finding[], more: Partial<Parameters<typeof writeReport>[0]> = {}) =>
  writeReport({ findings, extras: [], commit: 'abc1234', ...more });

describe('the report', () => {
  it('says there is nothing to read when nothing is risky', () => {
    const { markdown, level } = report([finding('low', 'README.md', 'documentation')]);
    assert.equal(level, 'low');
    assert.match(markdown, /Low risk: nothing to read/);
    assert.match(markdown, /Documentation: `README.md`/);
  });

  it('names the lines to read, joins neighbours, and keeps removed lines apart', () => {
    const { markdown } = report([
      finding('high', 'src/a.ts', 'signing in', [...lines('L', 80), ...lines('R', 10, 12, 15, 40)]),
      finding('low', 'README.md', 'documentation'),
    ]);
    assert.match(markdown, /Because of signing in\. That's 5 lines to read\./);
    assert.match(markdown, /`src\/a\.ts`: lines 10–15, 40; removed line 80/);
    assert.match(markdown, /No need to read: 1 file/);
  });

  it('links to the exact lines of the pull request', () => {
    const pull = 'https://github.com/o/r/pull/7';
    const { markdown } = report([finding('high', 'src/a.ts', 'signing in', lines('R', 10, 11))], { pull });
    // The hash of 'src/a.ts', which is how GitHub names the file on that page.
    const file = '072fc23b941d05af2383888f292b78e406e0e82a4a3f8ee698113dd9bcc79e5f';
    assert.ok(markdown.includes(`[10–11](${pull}/files#diff-${file}R10-R11)`));
  });

  it('is raised by an extra section, and gives its reason', () => {
    const extras = [{ markdown: '**API**', level: 'high' as const, why: 'what older apps rely on' }];
    const { markdown, level } = report([finding('low', 'README.md', 'documentation')], { extras });
    assert.equal(level, 'high');
    assert.match(markdown, /Because of what older apps rely on\./);
  });

  it('shows which checks failed, and never repeats markup from their results', () => {
    const checks = [
      { name: 'Tests', passed: false, seconds: 1, detail: '3 tests' },
      { name: '<img src=x onerror=1>[ok](http://x)', passed: true, seconds: 1 },
    ];
    const results: Results = { fingerprint: '', passed: false, finishedAt: '', checks };
    const { markdown } = report([], { results });
    assert.match(markdown, /1 of 2 failed/);
    assert.match(markdown, /❌ Tests \(3 tests\)/);
    assert.doesNotMatch(markdown, /<img|\]\(http/);
  });

  it('never calls missing results a pass', () => {
    assert.match(report([], { results: null }).markdown, /no results/);
  });
});
