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

pgAdmin is available at `http://localhost:5050`.
For an existing database, follow the [Flyway upgrade instructions](database/flyway/README.md)
before migrating. For a fresh database, run this when PostgreSQL is ready:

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

## Survey geography

### Deploy a published directory

From `services/api` after [installation](#installation), use the reviewed
[edition](scripts/geography/ATTRIBUTION.md#download-an-edition). `prepare` downloads
and verifies the archive before downtime. Use this same checkout and user for
import. If `prepare` is unavailable, update the checkout first: older versions
of `check` and `import` rebuild the entire directory in memory.

```bash
export GEOGRAPHY_EDITION='<reviewed-sha256>'
node --max-old-space-size=96 --import tsx scripts/geography.ts prepare
```

After [Flyway](database/flyway/README.md#upgrade-from-v0136), set `CONNECTION_STRING`
to the writer in the same shell. Import verifies the archive before connecting
and streams batches in one transaction. A failed import can be retried; an
existing edition is skipped. Confirm the edition and area count before using
geographic surveys. Keep older editions for existing answers.

```bash
node --max-old-space-size=96 --import tsx scripts/geography.ts import
node --max-old-space-size=96 --import tsx scripts/geography.ts status
```

### Publish a new directory

Run only on a build machine with ample free memory. Both commands materialize
the Overture directory in memory. From the repository root, use `uv` and `curl`:

```bash
make geography-source-check
export GEOGRAPHY_RELEASE='<reviewed-release>' GEOGRAPHY_EDITION='<reviewed-sha256>'
make geography-package
```

Package from a clean checkout. Before public use, publish the manifest and
archive from `.local/geography` with the [required credits and edition tag](scripts/geography/ATTRIBUTION.md#download-an-edition).
Verify anonymous downloads and keep historical editions available.

## Running the API

From the repository root, run `make dev-api`. This enables Conversation Email
Updates and the development-only [SNS simulator](../README.md#local-simulators).
Preview links target SvelteKit. For Vue, use `make dev-api FRONTEND=vue`.

From `services/api`, `pnpm start:dev` runs the API with Email Updates and the
simulator disabled by default. For a release, run `pnpm build` and then
`NODE_ENV=production pnpm start` with the production environment supplied.
See [Buildx and push instructions](../../README.md#building-worker-images) for the API image.

## Route plugins

See [conversation imports](src/controller/conversationImport.ts) for a route
plugin and [src/index.ts](src/index.ts) for registration and dependencies.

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

From `services/api`, with Docker or Podman running:

```bash
pnpm lint
pnpm check:architecture
pnpm test
```

## Troubleshooting

If local requests hang, close unused app tabs. Each tab opens a persistent
event stream, and browsers typically allow only six HTTP/1.1 connections per
origin. A second browser or `127.0.0.1` instead of `localhost` gives you a
separate connection pool.

## License

[AGPL-3.0-only](COPYING).
