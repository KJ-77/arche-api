import assert from 'node:assert/strict';
import { type Change, type ReadFile, parseDiff } from './risk.ts';

export type Versions = { before?: string; after?: string };

/** One changed file, described the way git would. Leave out `before` for a new file, `after` for a deleted one. */
export function changed(file: string, { before, after }: Versions, from = file): { change: Change; read: ReadFile } {
  const lines = (text = '') => (text === '' ? [] : text.split('\n'));
  const [old, now] = [lines(before), lines(after)];
  const diff = [
    `diff --git a/${from} b/${file}`,
    ...(before === undefined ? ['new file mode 100644'] : []),
    ...(after === undefined ? ['deleted file mode 100644'] : []),
    ...(from === file ? [] : [`rename from ${from}`, `rename to ${file}`]),
    `@@ -1,${old.length} +1,${now.length} @@`,
    ...old.filter((line) => !now.includes(line)).map((line) => `-${line}`),
    ...now.filter((line) => !old.includes(line)).map((line) => `+${line}`),
  ].join('\n');
  const [change] = parseDiff(diff);
  assert.ok(change);
  return { change, read: (version) => (version === 'before' ? before : after) ?? '' };
}

export const json = (value: object) => JSON.stringify(value, null, 2);
