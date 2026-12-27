import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

// Only `pnpm db:studio` connects to a database. A DATABASE_URL that's already set wins over the one in .env.
if (existsSync('.env')) process.loadEnvFile();
const url = process.env.DATABASE_URL;

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  ...(url ? { dbCredentials: { url } } : {}),
});
