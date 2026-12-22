// Two rules for database migrations. None may break the version of the app that is still running while a
// new one goes out, and none may change once it reached main, because by then it has run somewhere.
import { execFileSync, spawnSync } from 'node:child_process';

const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

let main: string | undefined;
try {
  main = git('merge-base', 'origin/main', 'HEAD');
} catch {
  // A new project has no main yet, and so no migration that could have run. In the pipeline there always is one.
  if (process.env.CI) throw new Error('origin/main is missing, so old migrations could not be compared with it.');
}
if (main) {
  const edited = git('diff', '--name-status', '--no-renames', '--diff-filter=MD', main, '--', 'drizzle/*.sql');
  if (edited) {
    console.error(`Already on main, so already run somewhere. Undo this and write a new migration:\n${edited}`);
    process.exit(1);
  }
}

// To break something on purpose, once nothing uses it any more, say why in the migration:
//   -- squawk-ignore ban-drop-column
const { status } = spawnSync('squawk "drizzle/*.sql"', { shell: true, stdio: 'inherit' });
process.exit(status ?? 1);
