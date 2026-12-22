# Fastify API (`@zkorum/agora-api`)

Both the [SvelteKit application](../app/README.md) and the [legacy Vue client](../agora/README.md)
use this API. Fastify emits [the OpenAPI spec](openapi-zkorum.json) for the
[generated clients](../README.md#code-generation).

## Installation

Use the [repository toolchain](../../README.md#getting-started), Docker Compose
and `jq` for migration scripts. From `services/api`:

```bash
pnpm install --frozen-lockfile
```

## Starting or creating the database

Create `.env` from [env.example](env.example) and `database/flyway/flyway.conf`
from [flyway.conf.example](database/flyway/flyway.conf.example). Match the
PostgreSQL connection settings to [docker-compose.yml](docker-compose.yml).
Start PostgreSQL, the replica, Valkey and pgAdmin:

```bash
docker compose up -d
```

When PostgreSQL is ready, apply the checked-in [Flyway migrations](database/flyway/README.md).
For an existing database, review the backfill requirements there first.
pgAdmin is available at `http://localhost:5050`.

```bash
pnpm run db:migrate
```

The API and Conversation Email Updates worker use UTC on primary and replica
connections. Remove conflicting `timezone` parameters from connection URLs.
Use UTC for other writers too so email credential timestamps and audience
cutoffs agree. Changing the session setting does not correct past timestamps.

Only generate migrations when changing the [canonical Drizzle schema](../shared-backend/src/schema.ts).
Run `make sync-ts-backend` from the repository root, then `pnpm db:generate`
here to generate SQL and apply the Flyway naming convention. Review the
generated files before migrating.

## Survey geography on EC2

From the repository root after API setup and migrations, use `uv` and `curl`.
Set `CONNECTION_STRING` to the writer for import and status only.

```bash
make geography-check
export GEOGRAPHY_RELEASE='<reviewed-release>' GEOGRAPHY_EDITION='<reviewed-sha256>'
make geography-package
```

Package from a clean Git checkout. Review the manifest, including `importerCommit`,
the source checksums and [credits](scripts/geography/ATTRIBUTION.md). Before public
use, attach both `geography-<edition>.json` and `geography-<edition>.ndjson.gz`
from the cache to a public [agora-geography release](https://github.com/zkorum/agora-geography/releases)
tagged `geography-<edition>` using the full SHA-256. Verify
anonymous downloads and retain the assets for historical editions.
[Overture removes source files within 60 days](https://docs.overturemaps.org/release-calendar/#data-retention-policy).

```bash
make geography-import
make geography-status
```

Check and import use the latest [Overture Divisions](https://docs.overturemaps.org/guides/divisions/)
release unless `GEOGRAPHY_RELEASE` is set. Allow about 600 MB per release in
`GEOGRAPHY_CACHE_DIR` (default `.local/geography` at the repository root).
The 2026-12-16.0 release used about 2 GiB of peak importer memory, separate
from PostgreSQL. Reimport after upgrading the importer to publish localized
names and search aliases; older editions retain their original labels.
Import rejects a changed digest. Keep published editions in PostgreSQL for
existing questions. Schedule only the check with cron or systemd for manual review.

## Running the API

From the repository root, run `make dev-api`. This enables Conversation Email
Updates and the development-only [SNS simulator](../README.md#local-simulators).
Preview links target SvelteKit. For Vue, use `make dev-api FRONTEND=vue`.

From `services/api`, `pnpm start:dev` runs the API with Email Updates and the
simulator disabled by default. For a release, run `pnpm build` and then
`NODE_ENV=production pnpm start` with the production environment supplied.

## Route plugins

Group related HTTP operations in a native Fastify plugin under `src/controller/`.
See [conversation imports](src/controller/conversationImport.ts) for a small
example and [surveys](src/controller/survey.ts) for a feature with several
authentication requirements.

- Use `FastifyPluginCallbackZod<Options>` for synchronous registration and
  call `done()` once after declaring the routes. The handlers can be async.
  Bind the shared Zod DTOs to `schema` so the handler, validation, serialization
  and OpenAPI use the same contract.
- In [src/index.ts](src/index.ts), register infrastructure first, then call
  `server.register(featureRoutes, { prefix, ... })` with explicit, typed
  dependencies. Keep application services out of global decorators.
- `register()` creates a child scope. Use a hook only when its policy applies
  to every route in that scope. Otherwise authenticate in the handler. Keep
  data-backed authorization, transactions and queue operations in `src/service/`.
- Verify the registered prefixes, authentication and responses with
  `server.inject()`. Check `server.swagger()` after `server.ready()` for
  contract changes, including legacy aliases.

## Configuration

Start with [env.example](env.example) for local settings. The [API configuration
schema](src/app.ts) defines the defaults and validates overrides.
See [production configuration](../../scripts/infra/CONFIGURATION.md)
for Compose inputs and image versions.

| Topic | Guide |
| --- | --- |
| Email | [Invitation capture and delivery](ORGANIZATION_INVITATION_DELIVERY.md), [Conversation Email Updates](../conversation-email-update-worker/README.md) |
| Storage | [Exports, project documents and managed images](STORAGE.md) |
| Diagnostics | [Logging and privacy](../shared-backend/LOGGING.md) |

## Test

From `services/api`, `pnpm check:architecture` checks static service imports
and database access in controllers and `src/index.ts`. Service imports of
controllers and direct Drizzle operations in handlers fail the check.
[Import cycles](scripts/check-architecture.mjs) are advisory; run
`pnpm check:architecture --all` to include longer paths. The graph excludes
tests, generated copies, `import type` and `export type`. Inline `type`
specifiers can still leave a runtime import. The service boundary applies
even to type-only imports. Run `node --test eslint/replica-routing.test.mjs`
to test the typed database rules without starting a database.
See [architecture checks](../README.md#architecture-checks) for repeated
database reads and the combined command.

From `services/api`, with Docker or Podman running:

```bash
pnpm test
```

## Troubleshooting

If local requests hang, close unused app tabs. Each tab opens a persistent
event stream, and browsers typically allow only six HTTP/1.1 connections per
origin. A second browser or `127.0.0.1` instead of `localhost` gives you a
separate connection pool.

## License

[AGPL-3.0-only](COPYING).
