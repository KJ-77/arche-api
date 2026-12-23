// Works out how risky a change is and which lines somebody should read. Everything here treats the change
// as text: none of its code runs.
import path from 'node:path';
import ts from 'typescript';

export type Level = 'low' | 'normal' | 'high';
const order: Level[] = ['low', 'normal', 'high'];
export const highest = (levels: Level[]): Level =>
  order[Math.max(0, ...levels.map((level) => order.indexOf(level)))] ?? 'low';

/** One added or removed line. `side` is R for the new version and L for the old one, as GitHub calls them. */
export type Line = { side: 'L' | 'R'; number: number; text: string };
export type Change = {
  path: string;
  /** Where the file was before, when it moved. */
  from?: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  lines: Line[];
};
/** Reads a whole file from before or after the change. Empty when it doesn't exist there. */
export type ReadFile = (version: 'before' | 'after', file: string) => string;

export type Rule = {
  level: Level;
  files: string[];
  /** Narrows the rule. Without it, the file's path is enough. */
  when?: (change: Change, read: ReadFile) => boolean;
  /** What the change touches, in a few words. */
  what: string;
  /** Written by a tool, so its lines are never worth reading. */
  generated?: boolean;
};
export type LineRule = { files: string[]; pattern: RegExp; what: string };

export type Finding = { change: Change; level: Level; what: string; generated: boolean; read: Line[] };

const matches = (file: string, patterns: string[]) => patterns.some((pattern) => path.posix.matchesGlob(file, pattern));

export function assess(change: Change, rules: Rule[], lineRules: LineRule[], read: ReadFile): Finding {
  const byPath = (file: string): Rule =>
    rules.find((rule) => matches(file, rule.files) && (rule.when?.(change, read) ?? true)) ?? {
      level: 'high',
      files: [],
      what: "a file the risk rules don't know",
    };
  let rule = byPath(change.path);
  // Moving a file out of a sensitive folder is as sensitive as changing it there.
  if (change.from) {
    const old = byPath(change.from);
    if (order.indexOf(old.level) > order.indexOf(rule.level)) rule = old;
  }
  const generated = rule.generated ?? false;
  if (rule.level === 'high') return { change, level: 'high', what: rule.what, generated, read: change.lines };

  const flagged = lineRules
    .filter((lineRule) => matches(change.path, lineRule.files) && !generated)
    .map((lineRule) => ({
      what: lineRule.what,
      lines: change.lines.filter((line) => lineRule.pattern.test(line.text)),
    }))
    .filter(({ lines }) => lines.length > 0);
  if (flagged.length > 0) {
    const lines = new Set(flagged.flatMap((flag) => flag.lines));
    return {
      change,
      level: 'high',
      what: flagged.map((flag) => flag.what).join(' and '),
      generated,
      read: change.lines.filter((line) => lines.has(line)),
    };
  }
  return { change, level: rule.level, what: rule.what, generated, read: [] };
}

/** Reads `git diff --unified=0`. */
export function parseDiff(diff: string): Change[] {
  const changes: Change[] = [];
  let current: Change | undefined;
  let left = 0;
  let right = 0;
  let inHunk = false;
  for (const line of diff.split('\n')) {
    const header = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (header?.[2]) {
      current = { path: header[2], status: 'modified', lines: [] };
      changes.push(current);
      inHunk = false;
      continue;
    }
    if (!current) continue;
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      left = Number(hunk[1]);
      right = Number(hunk[2]);
      inHunk = true;
    } else if (inHunk && line.startsWith('+')) current.lines.push({ side: 'R', number: right++, text: line.slice(1) });
    else if (inHunk && line.startsWith('-')) current.lines.push({ side: 'L', number: left++, text: line.slice(1) });
    else if (line.startsWith('new file mode')) current.status = 'added';
    else if (line.startsWith('deleted file mode')) current.status = 'deleted';
    else if (line.startsWith('rename from ')) {
      current.status = 'renamed';
      current.from = line.slice('rename from '.length);
    }
  }
  return changes;
}

// ---- Conditions for rules ------------------------------------------------------------------------------

export const onlyAddsLines = (change: Change) =>
  change.status !== 'deleted' && change.lines.every((line) => line.side === 'R');

const testStart = /^\s*(it|test)(\.\w+(\(.*?\))?)*\(/;
export const removesTests = (change: Change) =>
  change.lines.filter((line) => line.side === 'L' && testStart.test(line.text)).length >
  change.lines.filter((line) => line.side === 'R' && testStart.test(line.text)).length;

type Manifest = Partial<
  Record<'scripts' | 'dependencies' | 'devDependencies' | 'optionalDependencies', Record<string, string>>
>;
export function addsPackagesOrCommands(change: Change, read: ReadFile): boolean {
  const parse = (text: string) => JSON.parse(text || '{}') as Manifest;
  let before: Manifest;
  let after: Manifest;
  try {
    before = parse(read('before', change.from ?? change.path));
    after = parse(read('after', change.path));
  } catch {
    return true; // unreadable, so somebody looks
  }
  const packages = (manifest: Manifest) =>
    Object.entries({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies });
  const known = new Set(packages(before).map(([name]) => name));
  // A version that is an address ("github:…", "file:…", a URL) can point anywhere, whatever its name says.
  const added = packages(after).some(([name, version]) => !known.has(name) || /[:/]/.test(version));
  return added || JSON.stringify(before.scripts) !== JSON.stringify(after.scripts);
}

const wordingAttributes = new Set(['className', 'placeholder', 'title', 'alt', 'aria-label', 'aria-description']);

/** True when a component does exactly what it did before, and only its words or its classes changed. */
export function onlyWordingOrStyling(change: Change, read: ReadFile): boolean {
  if (change.status !== 'modified') return false;
  return skeleton(read('before', change.path)) === skeleton(read('after', change.path));
}

/** The source with its visible words and class names blanked out. */
function skeleton(source: string): string {
  const file = ts.createSourceFile('file.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const parts: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      // Whitespace between tags isn't wording. Losing or gaining real words is a change of structure.
      if (node.text.trim()) parts.push('«words»');
      return;
    }
    if (
      ts.isJsxAttribute(node) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer) &&
      wordingAttributes.has(node.name.getText(file))
    ) {
      parts.push(node.name.getText(file), '«words»');
      return;
    }
    if (node.getChildCount(file) === 0) parts.push(node.getText(file));
    else node.getChildren(file).forEach(visit);
  };
  visit(file);
  return parts.join(' ');
}
