# Math Updater

Python worker that computes opinion-group analysis for Agora conversations.

## Overview

The math-updater consumes queued conversation IDs from Valkey, claims work in PostgreSQL, builds immutable input snapshots, runs `red-dwarf` locally, and persists opinion-group analysis results. It also optionally generates and translates opinion-group labels and summaries.

## Responsibilities

- Consume queued conversation IDs from the `analysis:dirty` Valkey sorted set.
- Claim and lease analysis work in PostgreSQL.
- Build input snapshots from conversation opinions and votes.
- Run <a href="https://github.com/polis-community/red-dwarf"><u>red-dwarf</u></a> locally for opinion-group analysis.
- Persist analysis results, candidates, group membership, representative opinions, and opinion metrics.
- Retry retryable failures and mark non-retryable work states.
- Recover expired running work leases.
- Optionally generate AWS Bedrock labels/summaries and Google Cloud translations.

See [Mapping rollout, diagnostics and rollback](mapping-rollout.md).

## Insufficient-data traceability

Insufficient data is a completed analysis outcome, not a retryable error. For
example, `not_enough_unique_points` means there are too few distinct participant
positions to form a requested grouping. The worker completes that data generation
and becomes eligible again when a newer generation is available.

The INFO-level `Persisting computed results` log includes the conversation ID and
slug, spec ID, data generation, overall outcome/reason, and the variant ID, group
count, and reason for each insufficient-data candidate. This also exposes skipped
group counts when smaller groupings succeed.

After persistence commits, the reasons remain in
`analysis_snapshot_result.outcome_reason` and
`opinion_group_candidate.outcome_reason` (also in the candidate's `raw_output`).
Join through `analysis_snapshot` for the conversation and data generation, and
`opinion_group_variant` for the group count. These normal analysis outcomes do not
populate `analysis_work_state.last_error_code`.

## Computed-result persistence failures

A PostgreSQL NOT NULL violation (`23502`) while persisting computed results is
recorded as `analysis_persist_not_null_violation`. The failed generation is marked
non-retryable for the current analysis engine epoch rather than immediately
requeued. For a failed multi-conversation batch, persistence is isolated by
conversation so unaffected conversations can still complete.

Database error logs include safe schema, table, column, and constraint identifiers
when available, without SQL parameters or failing-row contents. Fix the underlying
code/schema issue before retrying. A newer data generation makes the work eligible
again; to retry the same generation after a corrective deployment, increase
`MATH_UPDATER_ANALYSIS_ENGINE_EPOCH` above its previously deployed value. The normal
database reconciliation discovers eligible work.

Failures after computed-result persistence commits retain the persisted result
and lease-recovery path; they must not clear the persisted marker and rerun the
same computation.

## Diagnosing a pause after queue pop

`Popped ... queued conversation(s)` precedes all math computation. The following
INFO logs distinguish non-processable-work cleanup, PostgreSQL work claiming,
and vote-input loading. `Claimed ...` is emitted only after the claim/input
transaction commits. A pause before that message is not evidence of slow
red-dwarf computation or a Bedrock call.

Database statements time out after 30 seconds by default, including lock waits.
Cleanup/claim failures roll back and requeue the popped IDs. Explicit connection
string `options` take precedence over the configured timeout defaults.

While the production worker is paused, run this read-only diagnostic on the
primary database:

```sql
SELECT pid, application_name, state, wait_event_type, wait_event,
       clock_timestamp() - query_start AS query_age,
       pg_blocking_pids(pid) AS blocking_pids
FROM pg_stat_activity
WHERE datname = current_database()
  AND pid <> pg_backend_pid()
  AND (application_name ILIKE '%mathupdater%'
       OR cardinality(pg_blocking_pids(pid)) > 0)
ORDER BY query_start;
```

`wait_event_type = 'Lock'` with blocking PIDs identifies lock contention; an
active backend without blockers needs query-plan/resource investigation. No
rows can also mean an older deployment or connection-string override uses a
different `application_name`. Use a database role with activity visibility.

## Configuration

Environment variables use the `MATH_UPDATER_` prefix.

| Variable                                         | Default                   | Description                          |
| ------------------------------------------------ | ------------------------- | ------------------------------------ |
| `MATH_UPDATER_CONNECTION_STRING`                 | Required                  | PostgreSQL primary DSN               |
| `MATH_UPDATER_CONNECTION_STRING_READ`            | Same as primary           | PostgreSQL read replica DSN          |
| `MATH_UPDATER_DB_STATEMENT_TIMEOUT_SECONDS`      | `30`                      | Cancel slow statements, including lock waits, on primary and read connections |
| `MATH_UPDATER_DB_IDLE_TRANSACTION_TIMEOUT_SECONDS` | `60`                    | Terminate connections left idle inside a transaction |
| `MATH_UPDATER_VALKEY_URL`                        | `valkey://localhost:6379` | Valkey connection URL                |
| `MATH_UPDATER_DB_CLAIM_BATCH_SIZE`               | `8`                       | Max conversations claimed per cycle. Lower it to reduce peak memory for large analyses. |
| `MATH_UPDATER_DB_WRITE_BATCH_SIZE`               | `10`                      | Accepted for compatibility with existing `.env` files. Has no effect. |
| `MATH_UPDATER_MAX_COMPUTE_CONCURRENCY`           | `4`                       | Max concurrent analysis computations |
| `MATH_UPDATER_LEASE_TTL_SECONDS`                 | `45`                      | DB work lease TTL                    |
| `MATH_UPDATER_HEARTBEAT_INTERVAL_SECONDS`        | `15`                      | Lease heartbeat cadence              |
| `MATH_UPDATER_WORKER_POLL_IDLE_SLEEP_SECONDS`    | `0.5`                     | Idle sleep between poll cycles       |
| `MATH_UPDATER_DEFAULT_DEBOUNCE_SECONDS`          | `5`                       | Default dirty-work debounce          |
| `MATH_UPDATER_RECONCILIATION_INTERVAL_SECONDS`   | `60`                      | DB-to-Valkey reconciliation cadence  |
| `MATH_UPDATER_RUNNING_RECOVERY_INTERVAL_SECONDS` | `10`                      | Expired lease recovery cadence       |
| `MATH_UPDATER_ANALYSIS_ENGINE_EPOCH`              | `1`                       | Increase after fixing non-retryable analysis failures to retry unchanged generations |

AI label/summary generation and Bedrock translation are enabled by default through `MATH_UPDATER_AWS_AI_LABEL_SUMMARY_ENABLE=true` and `MATH_UPDATER_AWS_DESCRIPTION_TRANSLATION_ENABLE=true`. Bedrock uses normal AWS credentials plus the `MATH_UPDATER_AWS_*_REGION` and model settings; there is no explicit Bedrock URL. The required runtime infrastructure is PostgreSQL and Valkey. Google translation fallback/direct translation is configured with `MATH_UPDATER_GOOGLE_*` and optional AWS Secrets Manager credential variables.

### Dev-only AI simulation

The worker can simulate AI description and translation providers for load-testing retry, fallback, and first-pass behavior without calling Bedrock or Google. This is dev-only. Config validation refuses to start the process unless `AGORA_DEV_MODE=true` is present.

The repository dev Make targets set `AGORA_DEV_MODE=true` automatically. Plain `uv run ...` does not imply dev mode.

Example:

```bash
AGORA_DEV_MODE=true
MATH_UPDATER_AWS_AI_LABEL_SUMMARY_ENABLE=false
MATH_UPDATER_AWS_DESCRIPTION_TRANSLATION_ENABLE=false
MATH_UPDATER_SIMULATION_PROVIDERS_ENABLE=true
MATH_UPDATER_AI_DESCRIPTION_SIMULATION_MODE=retryable_error_then_success
MATH_UPDATER_DESCRIPTION_TRANSLATION_SIMULATION_MODE=success
MATH_UPDATER_SIMULATION_RETRYABLE_FAILURE_ATTEMPTS=1
```

Simulation modes are `off`, `success`, `retryable_error`, `retryable_error_then_success`, and `non_retryable_error`.

Logs use the `[SimulationProvider]` prefix and also emit `AGORA_LOAD_EVENT` JSON markers. When services are launched through the root Make targets, marker payloads are written to files such as `.local/logs/latest/math-updater.events.jsonl`, `.local/logs/latest/ai-description-retry-worker.events.jsonl`, and `.local/logs/latest/description-translation-retry-worker.events.jsonl`.

Useful checks:

```bash
rg "SimulationProvider|first_pass|retry" .local/logs/latest/math-updater.log
rg '"action":"ai-generate"|"action":"translation"|"action":"retry-scheduled"' .local/logs/latest/*.events.jsonl
```

See `env.example` for a local template.

## Generated Artifacts

Shared worker code uses generated Python artifacts:

- `services/shared-analysis-worker/src/agora_analysis_worker_shared/generated_models.py` from `services/shared-backend/src/schema.ts`.
- `services/shared-analysis-worker/src/agora_analysis_worker_shared/generated_shared_types.py` from `services/shared/src` constants.

Regenerate from the repository root:

```bash
make sync-python-artifacts
```

## Development

```bash
uv sync --extra dev
uv run python -m math_updater.worker
```

Prefer the repository-root target when you want durable logs:

```bash
make dev-math-updater
```

The root target runs the worker with unbuffered Python output and writes `.local/logs/latest/math-updater.log`.

## Shutdown

The container runs under `tini` and handles `SIGTERM` by finishing the in-flight batch before exiting. During that drain period, active analysis leases keep heartbeating; successful completion clears the lease normally. Docker deployments should provide a stop grace period long enough for the current batch to finish. The production Compose template sets `stop_grace_period: 10m` for the worker containers.

The dedicated [`ai-description-retry-worker`](../ai-description-retry-worker) and [`description-translation-retry-worker`](../description-translation-retry-worker) services process retry/backlog queues. This service owns red-dwarf analysis and immediate first-pass AI description/translation work.

Useful checks:

```bash
uv run --extra dev ruff check
uv run --extra dev basedpyright
```

## Docker

```bash
make image-buildx TAG=2.0.4
make image-push TAG=2.0.4
```

For a fresh rebuild, use `make image-buildx TAG=2.0.4 NO_CACHE=1`. See the
[worker image deployment guide](../../README.md#building-worker-images) for when
to bypass Docker's build cache, including package and certificate security updates.

Retry workers are built and deployed as separate services with their own Docker images.

## Related Services

- [`api`](../api): creates dirty analysis work and serves analysis results.
- [`import-worker`](../import-worker): imports conversations and queues math work by adding to `analysis:dirty`.
- [`scoring-worker`](../scoring-worker): computes MaxDiff community rankings.
- [`shared-backend`](../shared-backend): source schema for generated SQLAlchemy models.

## License

AGPL-3.0. See [COPYING](./COPYING).

## Contributing

Contributions must comply with the [Fiduciary Licensing Agreement (FLA)](https://cla-assistant.io/zkorum/zkorum).
