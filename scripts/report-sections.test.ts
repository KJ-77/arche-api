import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sections } from './report-sections.ts';
import { type Versions, changed, json } from './test-helpers.ts';

/** What the sections have to say about one changed file. */
const about = (file: string, versions: Versions) => {
  const { change, read } = changed(file, versions);
  return sections.map((section) => section({ changes: [change], read })).filter((extra) => extra !== null);
};

const document = (properties: Record<string, object>, summary = 'List notes') =>
  json({
    openapi: '3.1.0',
    info: { title: 'Test', version: '1' },
    paths: {
      '/v1/notes': {
        get: {
          operationId: 'listNotes',
          summary,
          responses: {
            200: {
              description: 'ok',
              content: {
                'application/json': { schema: { type: 'object', required: Object.keys(properties), properties } },
              },
            },
          },
        },
      },
    },
  });
const text = { type: 'string' };

describe('the API section', () => {
  it('is high risk, and says what breaks, when an answer loses a field', () => {
    const [api] = about('openapi.json', { before: document({ id: text, title: text }), after: document({ id: text }) });
    assert.equal(api?.level, 'high');
    assert.match(api.markdown, /breaks apps/);
    assert.match(api.markdown, /`GET \/v1\/notes`: removed the required property `title`/);
  });

  it('says existing apps keep working when an answer gains a field', () => {
    const [api] = about('openapi.json', { before: document({ id: text }), after: document({ id: text, title: text }) });
    assert.equal(api?.level, undefined);
    assert.match(api?.markdown ?? '', /existing apps keep working/);
  });

  it('says so when only the wording changed', () => {
    const [api] = about('openapi.json', { before: document({ id: text }), after: document({ id: text }, 'All notes') });
    assert.match(api?.markdown ?? '', /only its wording changed/);
  });
});

describe('the database section', () => {
  it('shows the SQL of a new migration', () => {
    const [database] = about('drizzle/0001_tags.sql', {
      after: 'CREATE TABLE a ();\n--> statement-breakpoint\nCREATE TABLE b ();',
    });
    assert.match(database?.markdown ?? '', /```sql\nCREATE TABLE a \(\);\n\nCREATE TABLE b \(\);\n```/);
  });

  it("leaves out Drizzle's own records", () => {
    assert.deepEqual(about('drizzle/meta/_journal.json', { after: '{}' }), []);
  });
});
