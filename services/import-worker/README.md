# Import Worker

Python worker that consumes conversation import jobs from Valkey and imports Polis URLs or CSV archives into the Agora database.

## Responsibilities

- Consume import requests from `queue:imports`.
- Import remote Polis conversations via `red-dwarf`.
- Parse and validate CSV imports.
- Persist imported conversations, users, opinions, and votes.
- Update `conversation_import` status rows.
- Persist import notifications and publish fanout events to `queue:imports:events` for the API SSE bridge.
- Clean up stale imports by marking them failed.

The API remains responsible for auth, request validation, creating import rows, enqueueing jobs, and broadcasting worker events to connected clients.

For the [project language upgrade](../api/database/flyway/README.md#project-languages),
drain imports before migration and start the matching worker release before
accepting new jobs. Older workers require a language policy in each job.

## Configuration

Environment variables use the `IMPORT_WORKER_` prefix.

| Variable                                      | Default                   | Description                                                |
| --------------------------------------------- | ------------------------- | ---------------------------------------------------------- |
| `IMPORT_WORKER_CONNECTION_STRING`             | Required                  | PostgreSQL primary DSN                                     |
| `IMPORT_WORKER_CONNECTION_STRING_READ`        | Same as primary           | PostgreSQL read replica DSN                                |
| `IMPORT_WORKER_VALKEY_URL`                    | `valkey://localhost:6379` | Valkey connection URL                                      |
| `IMPORT_WORKER_FLUSH_INTERVAL_MS`             | `1000`                    | Poll interval                                              |
| `IMPORT_WORKER_MAX_BATCH_SIZE`                | `4`                       | Max queue items per flush                                  |
| `IMPORT_WORKER_MAX_CONCURRENCY`               | `2`                       | Max concurrent import jobs                                 |
| `IMPORT_WORKER_STALE_THRESHOLD_MS`            | `300000`                  | Ingestion heartbeat age after which orphaned imports fail  |
| `IMPORT_WORKER_STALE_CLEANUP_EVERY_N_FLUSHES` | `60`                      | Maintenance interval in poll periods, including while busy |

Imports also have a shared one-hour deadline, defined by
`MAX_CONVERSATION_IMPORT_DURATION_MS` in `services/shared/src/shared.ts` and
generated into Python. It includes queueing and ingestion. Successful ingestion
publishes the conversation before queueing opinion-group analysis in the background.
Live ingestion receives heartbeats, but a heartbeat cannot extend this deadline.
The API enforces it during status polling, active-import checks, and import
admission even if this worker is unavailable.

Each worker loop completes fully saved imports before timeout cleanup. This
recovers older imports blocked on analysis or failed completion notifications.
Analysis requires `is_importing=false`, so it must follow publication rather than
be a prerequisite for it. Failed imports remain terminal and unpublished partial data
stays hidden. For existing stuck imports, deploy the fixed worker and drain its
saved-import recovery batches before deploying the updated API and frontend.

## Generated Artifacts

The worker uses generated Python artifacts:

- `generated_models.py` from `services/shared-backend/src/schema.ts`.
- `generated_shared_types.py` from `services/shared/src` constants.
- `generated_import_contracts.py` from API Zod import queue contracts.

Regenerate from the repository root:

```bash
make sync-python-artifacts
```

## Development

```bash
uv sync --extra dev
uv run python -m import_worker.worker
```

Prefer the repository-root target when you want durable logs:

```bash
make dev-import-worker
```

The root target runs the worker with unbuffered Python output and writes `.local/logs/latest/import-worker.log`.

Useful checks:

```bash
uv run --extra dev ruff check
uv run --extra dev basedpyright
uv run --extra dev pytest -v
```

The lifecycle integration tests require Docker (or a configured Podman
`DOCKER_HOST`) and apply the real Flyway migrations to a disposable PostgreSQL
container. Test data is read and written through generated SQLAlchemy models.

## Docker

```bash
make image-buildx
```

Add `NO_CACHE=1` for a fresh rebuild: `make image-buildx TAG=YOUR_TAG NO_CACHE=1`.
See the [worker image deployment guide](../../README.md#building-worker-images)
for when to bypass Docker's build cache and how to publish the new image.

## License

AGPL-3.0. See [COPYING](./COPYING).
