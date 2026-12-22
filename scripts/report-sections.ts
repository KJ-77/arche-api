// The parts of the report only an API needs: what changed for the apps that call it, and in the database.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Section } from './report.ts';

/** `level` is oasdiff's: 1 is harmless, 2 may break an app that calls this API, 3 will. */
type ApiChange = { text: string; level: 1 | 2 | 3; operation?: string; path?: string };

function compareDocuments(before: string, after: string): ApiChange[] {
  const folder = mkdtempSync(path.join(tmpdir(), 'openapi-'));
  try {
    const [old, now] = [path.join(folder, 'before.json'), path.join(folder, 'after.json')];
    writeFileSync(old, before);
    writeFileSync(now, after);
    const oasdiff = path.join(
      path.dirname(createRequire(import.meta.url).resolve('@oasdiff/oasdiff/package.json')),
      'bin/oasdiff.js',
    );
    return JSON.parse(
      execFileSync(process.execPath, [oasdiff, 'changelog', old, now, '--format', 'json'], { encoding: 'utf8' }),
    ) as ApiChange[];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const apiSection: Section = ({ changes, read }) => {
  if (!changes.some((change) => change.path === 'openapi.json')) return null;
  const [before, after] = [read('before', 'openapi.json'), read('after', 'openapi.json')];
  if (!before) return { markdown: '**API:** documented here for the first time.' };
  if (!after)
    return { markdown: '**API:** its documentation was deleted.', level: 'high', why: 'the missing API documentation' };

  const found = compareDocuments(before, after);
  const list = (items: ApiChange[], mark: string) =>
    items.map((item) => `- ${mark} ${item.operation ? `\`${item.operation} ${item.path ?? ''}\`: ` : ''}${item.text}`);
  const breaking = found.filter((item) => item.level > 1);
  const harmless = found.filter((item) => item.level === 1);
  if (found.length === 0) return { markdown: '**API:** only its wording changed. Nothing that calls it is affected.' };
  if (breaking.length === 0)
    return { markdown: ['**API:** existing apps keep working.', ...list(harmless, '➕')].join('\n') };
  return {
    markdown: [
      '**API:** ⚠️ this breaks apps that already call it. Ship the app that stops relying on it first.',
      ...list(breaking, '💥'),
      ...list(harmless, '➕'),
    ].join('\n'),
    level: 'high',
    why: 'answers or requests that existing apps rely on',
  };
};

const databaseSection: Section = ({ changes, read }) => {
  const added = changes.filter((change) => change.status === 'added' && /^drizzle\/[^/]+\.sql$/.test(change.path));
  if (added.length === 0) return null;
  const files = added.map(({ path: file }) => {
    const sql = read('after', file).replaceAll('--> statement-breakpoint', '').trim().split('\n');
    const shown = sql.length > 60 ? [...sql.slice(0, 60), `-- ... and ${sql.length - 60} more lines`] : sql;
    return `\`${file}\`\n\n\`\`\`sql\n${shown.join('\n')}\n\`\`\``;
  });
  return { markdown: `**Database:** runs before the new code goes live.\n\n${files.join('\n\n')}` };
};

export const sections: Section[] = [apiSection, databaseSection];
