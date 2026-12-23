// The real server on a database of its own, which disappears with it. Browser tests run against this, so
// they never touch the notes you're working with. PORT picks the port.
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { connect } from '../src/db/client';
import { applyMigrations } from '../src/db/migrate';

// In memory: quicker, and without the volume the image would otherwise leave on disk.
const container = await new PostgreSqlContainer('postgres:18-alpine')
  .withTmpFs({ '/var/lib/postgresql': 'rw' })
  .start();
process.env.DATABASE_URL = container.getConnectionUri();
process.env.PORT ??= '3199';

const { db, close } = connect(process.env.DATABASE_URL, { max: 1 });
await applyMigrations(db);
await close();

await import('../src/server');
