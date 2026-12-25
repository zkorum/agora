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

### Import an edition

From `services/api`, download and verify the [reviewed edition](scripts/geography/ATTRIBUTION.md#download-an-edition)
before downtime. If `geography:prepare` is missing, update the checkout first.
Older scripts rebuild the entire directory in memory.

```bash
export GEOGRAPHY_EDITION='<reviewed-sha256>'
pnpm geography:prepare
```

Apply [Flyway](database/flyway/README.md#upgrade-from-v0136) through V0147.3 and
deploy the matching API and export worker everywhere before importing.
Older readers can expose partial editions or omit inherited areas. Set
`CONNECTION_STRING` to a direct PostgreSQL writer connection in the same shell.
For writers that require TLS,
include `sslmode=require` in the URL or use a stricter verification mode.
On small databases, import during low traffic to limit the impact on queries.

```bash
pnpm geography:preview
pnpm geography:import
pnpm geography:status
```

The first versioned import loads the whole directory, even if a legacy edition
exists. Allow at least two hours for 340,000 areas. Later imports compare the
verified archives locally and write only changes. Keep the current archive;
if missing, the importer downloads it from the published release. Review
additions, modifications and removals before importing. If more than 1% of the
base count changes, use both hashes from the reviewed preview:
`GEOGRAPHY_APPROVED_UPDATE='<base>:<edition>' pnpm geography:import`.

The importer holds a session advisory lock and commits up to 250 changes at a
time. It waits at least five seconds between batches, longer for slow writes.
It pauses for visible database contention, slow probes or replica backlog.
These PostgreSQL checks depend on statistics visibility and cannot detect host
memory exhaustion or disconnected replicas. Monitor application latency, memory,
swap, storage and replication independently. Stop with Ctrl+C if they deteriorate.

After interruption or timeout, check `geography:status` and rerun
`geography:import` with the same edition. `committedChanges` counts changes,
including retirements. `publishedAt: null` means incomplete; finish that edition
before starting another. Confirm publication and area count before enabling
geographic surveys. Keep compatible readers deployed after publication.

### Publish an edition

Use a build machine with `uv`, `curl` and enough RAM for the full Overture
directory. From the root of a clean checkout:

```bash
make geography-source-check
export GEOGRAPHY_RELEASE='<reviewed-release>' GEOGRAPHY_EDITION='<reviewed-sha256>'
make geography-package
```

Publish the manifest and archive from `.local/geography` with the
[required credits and edition tag](scripts/geography/ATTRIBUTION.md#download-an-edition).
Verify public downloads and keep older editions available.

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

For reader-requested Mapping group descriptions and translations, configure
`QUEUE_VALKEY_URL` for rate limiting. Staging and production also require
`TURNSTILE_ENABLED`, the matching secret and allowed hostnames, and
`VITE_TURNSTILE_SITE_KEY` when building Svelte or Vue. Existing descriptions remain
readable if verification is unavailable. For prompt worker wakeups, point
`AI_DESCRIPTION_RETRY_WORKER_VALKEY_URL` and
`DESCRIPTION_TRANSLATION_RETRY_WORKER_VALKEY_URL` at the same queue as
`QUEUE_VALKEY_URL`. Workers still discover missed requests through PostgreSQL.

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
