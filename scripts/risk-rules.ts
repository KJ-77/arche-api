// How much attention a change needs. The first rule that fits a file decides, from top to bottom, and the
// pull request takes the level of its riskiest file. A file no rule fits counts as high.
//
//   low      nothing to read
//   normal   the summary is enough
//   high     somebody reads the lines
import { type LineRule, type Rule, addsPackagesOrCommands, onlyAddsLines, removesTests } from './risk.ts';

const tests = ['test/**', 'scripts/**/*.test.ts'];

export const rules: Rule[] = [
  { level: 'high', files: tests, when: removesTests, what: 'removed tests' },
  { level: 'low', files: ['test/**/*.test.ts', 'scripts/**/*.test.ts'], when: onlyAddsLines, what: 'new tests' },

  // One line here can publish a file, leave one out, or hide its changes from a pull request.
  { level: 'high', files: ['**/.gitignore', '**/.gitattributes'], what: 'which files get committed and shown' },

  // The checks can't be loosened without somebody looking.
  {
    level: 'high',
    files: ['.github/**', 'scripts/**', '*.config.{js,ts}', '.dependency-cruiser.mjs', '.squawk.toml', '.secretlint*'],
    what: 'the checks themselves',
  },
  { level: 'high', files: ['tsconfig.json', 'test/harness.ts', 'test/global-setup.ts'], what: 'the checks themselves' },
  {
    level: 'high',
    files: ['src/identity/**', 'src/http/middleware.ts', 'src/modules/users/**'],
    what: 'who is signed in',
  },
  { level: 'high', files: ['drizzle/*.sql', 'src/db/**'], what: 'the database' },
  { level: 'high', files: ['src/http/errors.ts'], what: 'what errors and logs give away' },
  {
    level: 'high',
    files: ['src/app.ts', 'src/lambda.ts', 'src/server.ts', 'src/config.ts', 'src/dependencies.ts'],
    what: 'how the app starts and what guards it',
  },
  { level: 'high', files: ['src/secrets.ts'], what: 'where passwords are kept' },
  { level: 'high', files: ['src/migrator.ts'], what: 'the database' },
  { level: 'high', files: ['package.json'], when: addsPackagesOrCommands, what: 'a new package or command' },
  { level: 'high', files: ['pnpm-workspace.yaml', '.env.example', '.node-version'], what: 'how the app is built' },

  { level: 'low', files: ['**/*.md', 'LICENSE'], what: 'documentation' },
  { level: 'low', files: ['.prettier*'], what: 'editor and formatting settings' },

  { level: 'normal', files: ['openapi.json', 'drizzle/meta/**'], what: 'generated from the code', generated: true },
  { level: 'normal', files: ['package.json', 'pnpm-lock.yaml'], what: 'package versions', generated: true },
  { level: 'normal', files: ['docker-compose.yml'], what: 'the local database' },
  { level: 'normal', files: tests, what: 'changed tests' },
  // Only what's named here. A new file or folder beside these counts as high until a rule says what it is,
  // because it may well be the most sensitive one.
  { level: 'normal', files: ['src/modules/**', 'src/core/**', 'src/http/**', 'src/document.ts'], what: 'app code' },
];

// Lines that are high risk wherever they turn up, added or removed.
export const lineRules: LineRule[] = [
  { files: ['src/**/*.repository.ts'], pattern: /\bowner_?id\b/i, what: 'whose data a request can reach' },
  {
    files: ['src/**'],
    pattern: /\.delete\(|\btruncate\b|\bdrop (table|column)\b|\bdelete from\b/i,
    what: 'deleting data',
  },
  {
    files: ['src/**'],
    pattern: /\b(price|amount|currency|refund|invoice|payment|discount|commission|checkout)/i,
    what: 'money',
  },
  {
    files: ['src/**'],
    pattern: /sql\.raw\(|\beval\(|new Function\(|child_process/,
    what: 'a way to run code from data',
  },
];
