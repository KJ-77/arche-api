// Turns what was found about a change into one page of Markdown.
import { createHash } from 'node:crypto';
import { type Change, type Finding, type Level, type Line, type ReadFile, highest } from './risk.ts';
import type { Results } from './verify.ts';

/** A part of the report that only one repo needs. It can raise the level, never lower it. */
export type Extra = { markdown: string; level?: Level; why?: string };
export type Section = (context: { changes: Change[]; read: ReadFile }) => Extra | null;

type Input = {
  findings: Finding[];
  extras: Extra[];
  /** The checks' results. Null when they stopped before saving any, left out when nobody asked. */
  results?: Results | null;
  /** The pull request's address, to turn line numbers into links. */
  pull?: string | undefined;
  commit: string;
};

const titles: Record<Level, string> = {
  low: '🟢 Low risk: nothing to read',
  normal: '🟡 Normal risk: the summary is enough',
  high: '🔴 High risk: read the lines below',
};

export function writeReport({ findings, extras, results, pull, commit }: Input): { markdown: string; level: Level } {
  const level = highest([...findings.map((finding) => finding.level), ...extras.map((extra) => extra.level ?? 'low')]);
  const high = findings.filter((finding) => finding.level === 'high');
  const rest = findings.filter((finding) => finding.level !== 'high');
  const out = [`## ${titles[level]}`];

  const reasons = [
    ...new Set([
      ...high.map((finding) => finding.what),
      ...extras.flatMap((extra) => (extra.level === 'high' && extra.why ? [extra.why] : [])),
    ]),
  ];
  if (reasons.length > 0) {
    const toRead = high.reduce((sum, finding) => sum + finding.read.length, 0);
    const size = toRead > 0 ? ` That's ${count(toRead, 'line')} to read.` : '';
    out.push(`Because of ${new Intl.ListFormat('en').format(reasons)}.${size}`);
  }
  for (const [what, items] of Map.groupBy(high, (finding) => finding.what)) {
    out.push(`**${capitalised(what)}**\n${items.map((item) => `- ${placeToRead(item, pull)}`).join('\n')}`);
  }

  if (results !== undefined) out.push(describeChecks(results));
  out.push(...extras.map((extra) => extra.markdown));

  if (rest.length > 0) {
    const list = [...Map.groupBy(rest, (finding) => finding.what)]
      .map(([what, items]) => `- ${capitalised(what)}: ${items.map((item) => `\`${item.change.path}\``).join(', ')}`)
      .join('\n');
    out.push(
      high.length > 0
        ? `<details><summary>No need to read: ${count(rest.length, 'file')}</summary>\n\n${list}\n\n</details>`
        : `**What changed**\n${list}`,
    );
  }

  const written = findings.filter((finding) => !finding.generated).flatMap((finding) => finding.change.lines);
  const size = `${count(findings.length, 'file')}, ${count(written.length, 'line')} changed by hand`;
  out.push(`<sub>${size}, at ${commit}. The rules are in \`scripts/risk-rules.ts\`.</sub>`);
  return { markdown: out.join('\n\n'), level };
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Neighbouring lines become one range, so ten edits in one function read as one place to look. */
function ranges(lines: Line[]): { from: number; to: number }[] {
  const found: { from: number; to: number }[] = [];
  for (const { number } of lines) {
    const last = found.at(-1);
    if (last && number - last.to <= 6) last.to = number;
    else found.push({ from: number, to: number });
  }
  return found;
}

function placeToRead({ change, read }: Finding, pull?: string): string {
  // GitHub names each file on the "Files changed" page after a hash of its path.
  const file = `${pull}/files#diff-${createHash('sha256').update(change.path).digest('hex')}`;
  const link = (text: string, target = '') => (pull ? `[${text}](${file}${target})` : text);
  const name = `\`${change.path}\``;
  if (change.status === 'added') return `${link(name)}: new file, ${count(read.length, 'line')}`;
  if (change.status === 'deleted') return `${link(name)}: deleted`;
  if (read.length === 0) return `${link(name)}: moved from \`${change.from}\``;
  const places = (side: 'L' | 'R', noun: string) => {
    const found = ranges(read.filter((line) => line.side === side));
    if (found.length === 0) return [];
    const links = found.map(({ from, to }) =>
      from === to ? link(`${from}`, `${side}${from}`) : link(`${from}–${to}`, `${side}${from}-${side}${to}`),
    );
    const single = found.length === 1 && found[0]?.from === found[0]?.to;
    return [`${noun}${single ? '' : 's'} ${links.join(', ')}`];
  };
  return `${link(name)}: ${[...places('R', 'line'), ...places('L', 'removed line')].join('; ')}`;
}

function describeChecks(results: Results | null): string {
  if (!results) return '**Checks:** ⚠️ no results. They stopped before finishing, so nothing here is proven.';
  // The results come from the pull request's own code, so only plain words get through.
  const plain = (text: string) => text.replace(/[^\w .,()/-]/g, '').slice(0, 60);
  const failed = results.checks.filter((check) => !check.passed).length;
  const verdict = failed > 0 ? `${failed} of ${results.checks.length} failed` : `all ${results.checks.length} passed`;
  const list = results.checks.map(
    (check) => `${check.passed ? '✅' : '❌'} ${plain(check.name)}${check.detail ? ` (${plain(check.detail)})` : ''}`,
  );
  return `**Checks:** ${verdict}\n\n${list.join(' · ')}`;
}
