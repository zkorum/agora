# Services and shared code

Run `make` commands from the repository root. Each service manages its own
dependencies and environment. Follow its README before starting it.

## Applications

| Directory | Role | Development |
| --- | --- | --- |
| [app](app/README.md) | Main SvelteKit application and public website | `make dev-app` |
| [api](api/README.md) | Fastify HTTP API, authorization, persistence and OpenAPI | `make dev-api` |
| [agora](agora/README.md) | Legacy Vue/Quasar application | `make dev-legacy` |

The [local Compose file](api/docker-compose.yml) provides PostgreSQL, a read
replica, Valkey and pgAdmin. The API and workers share PostgreSQL. Valkey
carries import requests and events, and signals pending analysis and scoring
work. Other workers claim durable work from PostgreSQL.

## Architecture checks

With `uv`, Python 3.13+ and dependencies installed in [app](app/README.md#development)
and [api](api/README.md#installation), run `make check-architecture` from
the root. No running services are needed. To run a subset:

- `pnpm check:architecture` in [app](app/README.md#testing) or
  [api](api/README.md#test) checks that service's policies.
- `make check-database-loops` from the root checks for direct Drizzle and
  SQLAlchemy reads inside collection loops across the API, workers, shared
  code and tools under `services/*/src`. It skips the two frontends and generated
  copies. The scanners recognize common batching and locking patterns but
  cannot follow arbitrary helpers or tell when an ORM lookup hits a cache.

Errors fail the check. Warnings need judgment: check caller limits, query
counts and transaction boundaries before changing code. A match can be a
false positive.

When changing the database scanners, run their regression tests from the root:

```bash
node --test services/api/scripts/check-database-loops.test.mjs
uv run --no-project --python '>=3.13' python scripts/test_check_database_loops.py
```

## Background workers

The table lists runnable code, not a deployment manifest. Check the
[production Compose configuration](../scripts/infra/docker-compose-production.yml)
and service-specific rollout requirements before deploying.

| Worker | Responsibility | Development |
| --- | --- | --- |
| [import-worker](import-worker/README.md) | Import Polis URLs and CSV archives | `make dev-import-worker` |
| [export-worker](export-worker/README.md) | Generate XLSX and Parquet exports | `make dev-export-worker` |
| [math-updater](math-updater/README.md) | Compute opinion groups with red-dwarf and generate initial descriptions | `make dev-math-updater` |
| [ai-description-retry-worker](ai-description-retry-worker/README.md) | Retry and backfill descriptions | `make dev-ai-description-retry-worker` |
| [description-translation-retry-worker](description-translation-retry-worker/README.md) | Retry and backfill description translations | `make dev-description-translation-retry-worker` |
| [content-translation-worker](content-translation-worker/README.md) | Translate user content | `make dev-content-translation-worker` |
| [scoring-worker](scoring-worker/README.md) | Rank best-worst and pairwise comparisons with Solidago | `make dev-scoring-worker` |
| [credit-voting-worker](credit-voting-worker/README.md) | Maintain participation counts and compute closed quadratic voting results | `make dev-credit-voting-worker` |
| [conversation-email-update-worker](conversation-email-update-worker/README.md) | Deliver email updates and process SES feedback | `make dev-conversation-email-update-worker` |
| [deletion-worker](deletion-worker/README.md) | Journal and purge accepted account deletions, reclaim survey choices and managed images, and apply report retention | See [eligibility and commands](deletion-worker/README.md) |

Two additional processes live in [api](api/package.json):

- Gathering to Mapping:
  `make dev-gathering-to-polis-worker` runs the simulated provider locally.
- [Organization invitation delivery](api/ORGANIZATION_INVITATION_DELIVERY.md):
  `pnpm start:organization-invitation-email-worker` runs the built worker from
  `services/api`. For local testing, [capture an invitation](api/ORGANIZATION_INVITATION_DELIVERY.md#capture-an-organization-invitation-email)
  without sending it.

## Local simulators

The [kitty launcher](../run_all_in_kitty_tabs.sh) opens one frontend, the
development API, selected workers, and generation and sync watchers. Enable
kitty remote control and configure each service first. From the repository root:

```bash
./run_all_in_kitty_tabs.sh
./run_all_in_kitty_tabs.sh --frontend vue
./run_all_in_kitty_tabs.sh --simulate-workers all=simulated-retry-then-success
```

Choose one command. The default frontend is SvelteKit (`localhost:5173`).
`--frontend vue` selects Quasar (`localhost:3200`). The selection also sets
the API preview and simulated email link origins. In separate terminals,
pass `FRONTEND=vue` to each relevant root `make` command to use Vue.

Kitty starts import, scoring and credit voting with their normal development
targets, even with `--simulate-workers all=…`. Start PostgreSQL and Valkey
first. After applying the [migrations](api/database/flyway/README.md),
set `CREDIT_VOTING_WORKER_CONNECTION_STRING` in
`services/credit-voting-worker/.env` to the API's local **writer** database.
The [credit voting worker](credit-voting-worker/README.md#development) polls
it for participant counts and results. For exports, configure the [private
temporary directory and S3 bucket](export-worker/README.md) and run
`make dev-export-worker` separately.

The math, description and translation simulators operate through the same
backend for either client. The launcher defaults to `all=simulated-success`.
Use `--help` for per-worker overrides. Unlisted workers in a partial list use
their normal development targets, which may call external providers.

- [Email updates](conversation-email-update-worker/README.md) and Gathering to Mapping
  have separate scenario controls.
- For [isolated workshops and participation benchmarks](load-testing/README.md#disposable-workshop), use `make sim`, `make sim-check` or `make sim-load`. These start their own stack.
- For [k6 scenario 1](load-testing/README.md), `make load-test-scenario1`
  uses the selected frontend for HTML requests. Set `FRONTEND_BASE_URL` to
  override the origin. Scenario 2 exercises the API directly.

## Shared code

| Canonical source | Consumers |
| --- | --- |
| [shared](shared/README.md) | Common types, Zod schemas, constants and utilities. Svelte imports source directly. Vue, API, email updates and load testing receive copies; deletion receives a subset. |
| [shared-app-api](shared-app-api/README.md) | Svelte imports selected UCAN and phone contracts directly. Vue and the API receive copies. |
| [shared-backend](shared-backend/README.md) | The API receives the full Drizzle schema and backend utilities. Email updates, deletion and load testing receive selected files. |
| [shared-analysis-worker](shared-analysis-worker/README.md) | Python models, analysis, provider and retry helpers used by math-updater and description workers. |
| [shared-language](shared-language/README.md) | Local Python package for Lingua and Google language detection, used by import and analysis code. |

### Code generation

Edit the sources above, never generated copies. The Python packages are local
`uv` dependencies; their generated models and contracts come from TypeScript.

| Change | Regenerate once | Watch |
| --- | --- | --- |
| Shared types and contracts | `make sync` | `make dev-sync` |
| Browser/API code | `make sync-app-api` | `make dev-sync-app-api` |
| Backend TypeScript | `make sync-ts-backend` | `make dev-sync-ts-backend` |
| Python models, rules and contracts | `make sync-python-artifacts` | Run again after schema changes |
| OpenAPI clients | `make generate` | `make dev-generate` |

`make sync` includes all three TypeScript syncs, Python generation and API test
fixtures. `make sync-all` copies only `shared`. For database changes, edit
[schema.ts](shared-backend/src/schema.ts), sync backend code, then follow the
[migration workflow](api/database/flyway/README.md). Generating Python models
does not migrate the database.

After Fastify emits [the spec](api/openapi-zkorum.json), `make generate-svelte`
runs [Hey API](app/openapi-ts.config.ts) for the Fetch SDK, TypeScript wire
types and Zod response validators. `make generate-axios` runs OpenAPI Generator
in Docker for Vue and load testing. `make generate` runs both.

## Tools and research

- [load-testing](load-testing/README.md): k6 scenarios, monitoring and [performance diagnostics](load-testing/PERFORMANCE.md).
- [x-analyzer](x-analyzer/README.md): X reply and quote analysis for import data (`make dev-x-analyzer`).
- [llm](llm/README.md): prompt experiments and sample inputs.
- [experiments](../experiments/README.md): research outside runtime services.

## Development environment

Use the [pinned Node.js and pnpm versions](../README.md#getting-started).
Run `pnpm install --frozen-lockfile` in each TypeScript service after dependency
changes. Sync and generation use Make, Bash, rsync, sed, jq and Docker.
Watch commands require Watchman and `watchman-make`.

pnpm reads overrides, patches and `allowBuilds` from each service's
`pnpm-workspace.yaml`. Keep explicit build permissions, the five-day release
age policy and narrowly scoped exceptions. Commit workspace and lockfile
changes together. Check configuration from the root with
`node --test scripts/node-configuration.test.mjs scripts/pnpm-configuration.test.mjs`.

### Worker builds

Python workers require Python 3.13+ and uv 0.13.4+. Refresh local environments
with `uv sync --locked`. Keep certifi at 2026.10.19 or newer for the October
2026 eMudhra CA update. The Python development launcher selects the certifi
bundle for gRPC; explicit `GRPC_DEFAULT_SSL_ROOTS_FILE_PATH` overrides must
point to an updated bundle too.

See [worker image builds](../README.md#building-worker-images) for cache options.
For the scoring worker's GPU image, use `make image-buildx-gpu GPU_TAG=YOUR_TAG`
and `make image-push-gpu GPU_TAG=YOUR_TAG`. Add `NO_CACHE=1` to the build for
a fresh install. Rebuild, publish and restart after trust-store updates.

### Development logs

`make logs`, `make logs-tail service=api` and `make logs-clean` operate on
`.local/logs/`. The [log runner](../scripts/dev-log-runner.mjs) groups files
by `runs/<run-id>/` and links the latest files under `latest/`. The kitty
launcher shares one `AGORA_LOG_RUN_ID` across tabs.

Each service has a `.log` file. Optional `.events.jsonl`, `-browser.jsonl`
and `.summary.json` files contain load events, Vue browser events and k6
summaries. Defaults are 25 MB per file, five files per service, seven days
of retention and 750 MB total. Configure `AGORA_LOG_DIR`, `AGORA_LOG_MAX_BYTES`,
`AGORA_LOG_MAX_FILES`, `AGORA_LOG_RETENTION_DAYS` and `AGORA_LOG_MAX_TOTAL_BYTES`.
See [backend logging](shared-backend/LOGGING.md) for privacy and diagnostics.
