import { writeFile } from 'node:fs/promises';
import { buildDocument, formatDocument } from '../src/document';

await writeFile('openapi.json', formatDocument(buildDocument().document));
console.log('Wrote openapi.json');
