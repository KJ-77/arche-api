// Builds what gets deployed: one folder per function, each with a single file and what it needs beside it.
// The tests run these same folders, so what was tested is what ships.
//
//   pnpm build:lambda            into dist/
//   pnpm build:lambda <folder>   somewhere else
import { cp, rm } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const folder = process.argv[2] ?? 'dist';
const functions = { api: 'src/lambda.ts', migrator: 'src/migrator.ts' };
for (const name of Object.keys(functions)) await rm(path.join(folder, name), { recursive: true, force: true });

await build({
  entryPoints: Object.entries(functions).map(([name, file]) => ({ in: file, out: `${name}/index` })),
  outdir: folder,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  // Takes the modern half of packages that ship two. Without it a second copy of Zod comes along, and every
  // cold start gets slower.
  mainFields: ['module', 'main'],
  // Not minified: it loads as fast, and an error in the logs stays readable.
  sourcemap: 'linked',
  sourcesContent: false,
  // An optional native driver that pg only looks for when asked.
  external: ['pg-native'],
  // Some packages still call require(), which this module format doesn't have by itself.
  banner: {
    js: "import { createRequire as _createRequire } from 'node:module'; const require = _createRequire(import.meta.url);",
  },
});

await cp('drizzle', path.join(folder, 'migrator/drizzle'), { recursive: true });
console.log(`Built ${Object.keys(functions).join(' and ')} into ${folder}`);
