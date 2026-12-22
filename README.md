# arche-api

**Arche** (ἀρχή, "ar-KAY") is Greek for the beginning: the first thing everything else comes from.

The API half of Arche, a starting point for small production apps on AWS: Hono on one Lambda, Postgres through Drizzle, and documentation generated from the code. It runs entirely on your machine, with no cloud account.

## Run it

You need Node 24+, pnpm and Docker.

```sh
pnpm install
cp .env.example .env
pnpm db:up
pnpm dev
```

The API answers on http://localhost:3100, with its documentation at http://localhost:3100/docs. To get a token, send `{"email":"you@example.com"}` to `POST /local/sign-in`.

The database lives in memory, so stopping its container clears it. `pnpm db:up` starts a fresh one and applies the migrations.

## How it's organised

| Folder | What lives there |
|---|---|
| `src/modules/<name>/` | A feature: `*.service.ts` holds the rules, `*.routes.ts` speaks HTTP, `*.repository.ts` speaks Postgres |
| `src/identity/` | Who is calling: API Gateway's checked claims when deployed, local tokens on your machine |
| `src/db/`, `drizzle/` | The schema, and the migrations generated from it |
| `src/http/` | Errors, logging, the sign-in check, documentation helpers |
| `src/lambda.ts`, `src/server.ts` | The two entry points. Nothing else knows where the app runs |

## Common tasks

- **Change the database:** edit `src/db/schema.ts`, run `pnpm db:generate --name <what-changed>`, read the SQL, then run `pnpm db:migrate`.
- **Change the API:** edit the route, then run `pnpm openapi`. The change shows up in `openapi.json`, which the web app builds its types from.
- **Test:** `pnpm test` starts a throwaway Postgres in Docker and runs every test against it.
