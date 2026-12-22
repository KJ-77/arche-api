import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  type Rule,
  addsPackagesOrCommands,
  assess,
  highest,
  onlyWordingOrStyling,
  parseDiff,
  removesTests,
} from './risk.ts';
import { changed, json } from './test-helpers.ts';

describe('reading a diff', () => {
  it('numbers the lines as each version of the file does', () => {
    const [change] = parseDiff(
      [
        'diff --git a/src/a.ts b/src/a.ts',
        'index 1..2 100644',
        '--- a/src/a.ts',
        '+++ b/src/a.ts',
        '@@ -10,2 +10 @@ function a() {',
        '--- a comment that starts with dashes',
        '-old',
        '+new',
        '@@ -30,0 +29,2 @@',
        '+++i;',
        '+last',
      ].join('\n'),
    );
    assert.deepEqual(change?.lines, [
      { side: 'L', number: 10, text: '-- a comment that starts with dashes' },
      { side: 'L', number: 11, text: 'old' },
      { side: 'R', number: 10, text: 'new' },
      { side: 'R', number: 29, text: '++i;' },
      { side: 'R', number: 30, text: 'last' },
    ]);
  });

  it('tells new, deleted and moved files apart', () => {
    assert.equal(changed('a.ts', { after: 'x' }).change.status, 'added');
    assert.equal(changed('a.ts', { before: 'x' }).change.status, 'deleted');
    const { change } = changed('b/a.ts', { before: 'x', after: 'x' }, 'a/a.ts');
    assert.deepEqual([change.status, change.from, change.path], ['renamed', 'a/a.ts', 'b/a.ts']);
  });
});

describe('assessing a file', () => {
  const rules: Rule[] = [
    { level: 'high', files: ['secret/**'], what: 'secrets' },
    { level: 'normal', files: ['src/generated.ts'], what: 'generated', generated: true },
    { level: 'low', files: ['src/**'], what: 'code' },
    { level: 'high', files: ['src/late.ts'], what: 'never reached' },
  ];
  const lineRules = [{ files: ['src/**'], pattern: /money/, what: 'money' }];
  const judge = (...args: Parameters<typeof changed>) => {
    const { change, read } = changed(...args);
    return assess(change, rules, lineRules, read);
  };

  it('uses the first rule that fits', () => {
    assert.equal(judge('src/late.ts', { after: 'x' }).what, 'code');
  });

  it('counts a file no rule fits as high', () => {
    assert.equal(judge('Dockerfile', { after: 'x' }).level, 'high');
  });

  it('judges a moved file by the riskier of its two places', () => {
    assert.equal(judge('src/a.ts', { before: 'x', after: 'x' }, 'secret/a.ts').level, 'high');
  });

  it('asks for only the risky lines, removed ones included', () => {
    const { level, what, read } = judge('src/a.ts', { before: 'a\nmoney = 1', after: 'a\nb\nmoney = 2' });
    assert.deepEqual([level, what], ['high', 'money']);
    assert.deepEqual(
      read.map((line) => `${line.side} ${line.text}`),
      ['L money = 1', 'R money = 2'],
    );
  });

  it("doesn't look for risky lines in generated files", () => {
    assert.equal(judge('src/generated.ts', { after: 'money' }).level, 'normal');
  });

  it('takes the level of the riskiest file, and is low when nothing changed', () => {
    assert.equal(highest(['low', 'high', 'normal']), 'high');
    assert.equal(highest([]), 'low');
  });
});

describe('only wording or styling', () => {
  const page = (body: string) => `export const Page = () => (\n${body}\n);`;
  const cases: [name: string, expected: boolean, before: string, after: string][] = [
    ['other words', true, '<p>Hello</p>', '<p>Hello there</p>'],
    ['other classes', true, '<p className="p-1">Hi</p>', '<p className="p-2">Hi</p>'],
    ['another label', true, '<b aria-label="Go" />', '<b aria-label="Send" />'],
    ['another handler', false, '<b onClick={save}>Go</b>', '<b onClick={remove}>Go</b>'],
    ['another condition', false, "{role === 'a' && <b />}", "{role === 'b' && <b />}"],
    ['a new element', false, '<p>Hi</p>', '<p>Hi<i>!</i></p>'],
    ['another address', false, '<a href="/a">Go</a>', '<a href="/b">Go</a>'],
  ];
  for (const [name, expected, before, after] of cases) {
    it(`${expected ? 'accepts' : 'refuses'} ${name}`, () => {
      const { change, read } = changed('a.tsx', { before: page(before), after: page(after) });
      assert.equal(onlyWordingOrStyling(change, read), expected);
    });
  }
});

describe('new packages or commands', () => {
  const cases: [name: string, expected: boolean, before: string, after: string][] = [
    ['a newer version', false, json({ dependencies: { a: '^1.0.0' } }), json({ dependencies: { a: '^1.1.0' } })],
    ['a removed package', false, json({ dependencies: { a: '^1.0.0' } }), json({ dependencies: {} })],
    ['a new package', true, json({}), json({ devDependencies: { a: '^1.0.0' } })],
    [
      'a package from an address',
      true,
      json({ dependencies: { a: '1.0.0' } }),
      json({ dependencies: { a: 'github:x/a' } }),
    ],
    ['a changed command', true, json({ scripts: { verify: 'a' } }), json({ scripts: { verify: 'true' } })],
    ['a file that cannot be read', true, json({}), '{'],
  ];
  for (const [name, expected, before, after] of cases) {
    it(`${expected ? 'notices' : 'ignores'} ${name}`, () => {
      const { change, read } = changed('package.json', { before, after });
      assert.equal(addsPackagesOrCommands(change, read), expected);
    });
  }
});

describe('removed tests', () => {
  const cases: [name: string, expected: boolean, before: string, after: string][] = [
    ['one test fewer', true, "it('a', f);\nit('b', f);", "it('a', f);"],
    ['a renamed test', false, "it('a', f);", "it('b', f);"],
    ['a table of tests taken out', true, "test.each(rows)('a', f);\nx();", 'x();'],
    ['other lines', false, 'x();', 'y();'],
  ];
  for (const [name, expected, before, after] of cases) {
    it(`${expected ? 'notices' : 'ignores'} ${name}`, () => {
      assert.equal(removesTests(changed('a.test.ts', { before, after }).change), expected);
    });
  }
});
