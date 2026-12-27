import assert from 'node:assert/strict';
import { it } from 'node:test';
import { lineRules, rules } from './risk-rules.ts';
import { type Level, assess } from './risk.ts';
import { type Versions, changed, json } from './test-helpers.ts';

const edited = { before: 'a', after: 'b' };
const cases: [name: string, level: Level, file: string, versions: Versions, from?: string][] = [
  ['documentation', 'low', 'README.md', edited],
  ['new tests', 'low', 'test/tags.test.ts', { after: "it('works', f);" }],
  ['a changed test', 'normal', 'test/notes.test.ts', { before: "it('a', f);", after: "it('a', g);" }],
  ['a removed test', 'high', 'test/notes.test.ts', { before: "it('a', f);\nit('b', f);", after: "it('a', f);" }],
  ['how the tests run', 'high', 'test/harness.ts', { before: 'a', after: 'a\nb' }],
  ['a business rule', 'normal', 'src/modules/notes/notes.service.ts', edited],
  ['the generated documentation', 'normal', 'openapi.json', edited],
  ["Drizzle's own records", 'normal', 'drizzle/meta/_journal.json', edited],
  [
    'a newer version of a package',
    'normal',
    'package.json',
    { before: json({ dependencies: { a: '1.0.0' } }), after: json({ dependencies: { a: '1.0.1' } }) },
  ],
  ['a new package', 'high', 'package.json', { before: json({}), after: json({ dependencies: { a: '1.0.0' } }) }],
  ['a migration', 'high', 'drizzle/0001_tags.sql', { after: 'create table tags ();' }],
  ['the schema', 'high', 'src/db/schema.ts', edited],
  ['signing in', 'high', 'src/identity/gateway.ts', edited],
  ['code leaving the sign-in folder', 'high', 'src/core/token.ts', edited, 'src/identity/token.ts'],
  ['which users exist', 'high', 'src/modules/users/users.repository.ts', edited],
  ['what errors reveal', 'high', 'src/http/errors.ts', edited],
  ['what guards the app', 'high', 'src/app.ts', edited],
  ['where passwords are kept', 'high', 'src/secrets.ts', edited],
  ['what changes the databases', 'high', 'src/migrator.ts', edited],
  [
    'whose data a query returns',
    'high',
    'src/modules/notes/notes.repository.ts',
    { before: 'a\neq(notes.ownerId, ownerId)', after: 'a' },
  ],
  ['deleting data', 'high', 'src/modules/notes/notes.repository.ts', { before: 'a', after: 'a\ndb.delete(notes)' }],
  ['money', 'high', 'src/modules/orders/orders.service.ts', { after: 'const total = price * quantity;' }],
  ['raw SQL', 'high', 'src/modules/notes/notes.repository.ts', { before: 'a', after: 'a\nsql.raw(order)' }],
  ['which files stay out of the repo', 'high', '.gitignore', { before: 'local/', after: '' }],
  ['which changes a pull request hides', 'high', '.gitattributes', { after: 'src/** -diff' }],
  ['a .gitignore inside a folder', 'high', 'src/.gitignore', { after: '*.ts' }],
  ['the pipeline', 'high', '.github/workflows/checks.yml', edited],
  ['these rules', 'high', 'scripts/risk-rules.ts', edited],
  ['which migrations count as safe', 'high', '.squawk.toml', edited],
  ['a new file next to the ones that start the app', 'high', 'src/worker.ts', { after: 'x' }],
  ['a new folder in the app', 'high', 'src/payments/card.ts', { after: 'x' }],
  ['a file no rule knows', 'high', 'Dockerfile', { after: 'FROM node' }],
];

for (const [name, level, file, versions, from] of cases) {
  it(`is ${level} for ${name}`, () => {
    const { change, read } = changed(file, versions, from);
    assert.equal(assess(change, rules, lineRules, read).level, level);
  });
}
