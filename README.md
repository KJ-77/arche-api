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

| Folder                           | What lives there                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `src/modules/<name>/`            | A feature: `*.service.ts` holds the rules, `*.routes.ts` speaks HTTP, `*.repository.ts` speaks Postgres |
| `src/identity/`                  | Who is calling: API Gateway's checked claims when deployed, local tokens on your machine                |
| `src/db/`, `drizzle/`            | The schema, and the migrations generated from it                                                        |
| `src/http/`                      | Errors, logging, the sign-in check, documentation helpers                                               |
| `src/lambda.ts`, `src/server.ts` | Where the app starts, deployed and on your machine. Nothing else knows where it runs                    |
| `src/migrator.ts`                | The deployed function that sets up and updates databases                                                |

## When it's deployed

`pnpm build:lambda` builds two functions:

- **api** answers requests. Its database login can read and write rows, and nothing else.
- **migrator** is the only thing that changes databases. Called with `{"action":"provision"}` it creates an environment's database, logins and passwords. Called with `{"action":"migrate"}` it applies the new migrations, before the new code goes live.

Staging and production are two databases on one Postgres server, so a second environment costs next to nothing. Neither can open the other's database, and staging can hold only a few connections, so it can't starve production.

Each database also has a `reader` login for people, to look at the data in DBeaver, pgAdmin or Drizzle Studio without being able to change it.

The migrator generates the passwords and keeps them in AWS Parameter Store. No pipeline and no repository ever holds one.

The tests go through a whole first deploy with these same two bundles, from an empty server to an answered request. The infrastructure sets the variables they start with:

| Variable                     | For      | Example                                        |
| ---------------------------- | -------- | ---------------------------------------------- |
| `PROJECT`, `ENVIRONMENT`     | both     | `arche`, `staging`                             |
| `DATABASE_HOST`              | both     | the server's address                           |
| `DATABASE_PORT`, `LOG_LEVEL` | both     | `5432` and `info` unless set                   |
| `DATABASE_MASTER_USER`       | migrator | the login the server was created with          |
| `APP_CONNECTIONS`            | migrator | how many connections the api may hold, say `5` |

## Releasing it

- **Staging** gets every change that reaches `main`, by itself.
- **Production** gets the same files when somebody presses the button: Actions, Release, Run workflow. It refuses while a `TODO(launch)` is left in the code, or when staging hasn't passed with the latest change.

Both go through [`scripts/ship.ts`](scripts/ship.ts): update the database, start the new version where nobody sees it, ask it whether it's healthy, and only then give it to visitors. If it fails for them, the version before comes back by itself.

To go back later, tick "Go back to the version before" next to the button. The database keeps its latest changes, so the version before has to be able to live with them. The checks refuse the usual kinds of migration that it couldn't.

It needs three variables, which the infrastructure's outputs give you:

```sh
gh variable set AWS_ACCOUNT_ID --body 123456789012
gh variable set STAGING_URL --body https://...
gh variable set PRODUCTION_URL --body https://...
```

Until `AWS_ACCOUNT_ID` is there, changes are checked and built but not shipped.

## Checks

`pnpm verify` runs everything at once: types, lint, formatting, folder boundaries, tests on a real Postgres, unsafe database migrations, leaked secrets and vulnerable packages. GitHub Actions runs the same command on every pull request.

When the checks finish, a second workflow comments on the pull request with a one-page report. It gives the change a risk level, links to the exact lines worth reading, and says what can be skipped. `pnpm report` prints the same page for the files as they are now.

- **Low:** wording, styling, documentation or new tests. Nothing to read.
- **Normal:** a feature. The summary is enough.
- **High:** signing in, money, data, the build or the checks themselves. The report names the lines.

The rules are in [`scripts/risk-rules.ts`](scripts/risk-rules.ts), in plain order from top to bottom. The report always runs from `main`, so a pull request can't change how it is judged. [`ruleset-main.json`](.github/ruleset-main.json) holds the branch rules: changes reach `main` through a pull request with green checks.

For an API, the report also says whether the change breaks apps that already call it, and shows the SQL of new migrations.

## Common tasks

- **Change the database:** edit `src/db/schema.ts`, run `pnpm db:generate --name <what-changed>`, read the SQL, then run `pnpm db:migrate`.
- **Change the API:** edit the route, then run `pnpm openapi`. The change shows up in `openapi.json`, which the web app builds its types from.
- **Look at the data:** `pnpm db:studio` opens Drizzle Studio on the local database. Set `DATABASE_URL` first to open another one.
- **Test:** `pnpm test` starts a throwaway Postgres in Docker and runs every test against it.
- **Let another app test against it:** `pnpm dev:throwaway` starts the real server on port 3199, with a database that disappears when it stops.
