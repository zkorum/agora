# Credit voting worker

This worker updates quadratic voting participant counts and calculates results
for closed votes.

## Development

Create `.env` with a **writer** connection:

```dotenv
CREDIT_VOTING_WORKER_CONNECTION_STRING=postgresql://postgres:postgres@localhost:5432/agora
CREDIT_VOTING_WORKER_POLL_INTERVAL_SECONDS=1
CREDIT_VOTING_WORKER_RECONCILE_SECONDS=60
CREDIT_VOTING_WORKER_MIN_STATS_REFRESH_SECONDS=1
CREDIT_VOTING_WORKER_STATEMENT_TIMEOUT_SECONDS=30
CREDIT_VOTING_WORKER_CALCULATION_LEASE_SECONDS=120
```

Once dependencies are provisioned, run `python -m credit_voting_worker` in the service environment
(or `make dev-credit-voting-worker` from the root).

- `make sync-python-models` regenerates SQLAlchemy models from the canonical
  TypeScript schema and rule constants from the shared QV utility, without
  generating/applying database migrations.
- `uv run --extra dev pytest` runs tests, including disposable PostgreSQL tests.
- `uv run --extra dev ruff check .` and `uv run --extra dev basedpyright` check code.

## Deployment

Build from the repository root so Docker can include the shared Python
packages. Set `TAG` to the [API release tag](../../scripts/infra/CONFIGURATION.md#image-versions).

```sh
docker buildx build --platform linux/amd64 --pull --load -f services/credit-voting-worker/Dockerfile -t "quay.io/zkorum/agora-credit-voting-worker:${TAG:?}" .
```

Publish the image after review. In staging, verify that the count advances
after a new participant saves a ballot and that closing the vote publishes results.

## Guarantees

### Plural Voting

`plural_config.py` provides two internal writer operations: save a configuration
at its expected revision, and enqueue an approved batch against an exact close
and snapshot. The caller supplies the authorized Mapping views. Candidate
selection follows the Mapping facilitator’s preference, with its normal Auto
fallback. Callers must authorize source use before submission and check
current disclosure permissions before serving results. No HTTP endpoint or
participant-facing integration is provided by this worker.

A saved Mapping facilitator preference advances a revision (V0120.1). The worker
checks the latest approved Live batch on its existing ballot capture and Mapping
view. If the effective candidate changes, it recalculates the affected options
and carries forward the other scores. Closing publications remain immutable.

The calculation loop claims queued batches, resolves shared sources once in a
repeatable-read transaction on the writer, and stores only item scores, source
provenance and disclosure-checked ballot coverage. Where all disjoint source
overlaps pass the small-count check, coverage includes the eligible ballot
count and how many matched each source, any source, and every usable source.
These are not the linked Mapping’s group sizes. A fresh writer transaction checks the
configuration, capture, current close and claim, then inserts the results for
all pending rankings and their item scores in batches before marking the work
ready. Original Closing capture also freezes the configured survey questions
and validated option selections by ballot index in the shared survey-choice
tables (V0120.1) with input guards installed by V0120.8. Closing tallies read
these choices after checking source availability; they never recover missing
historical answers from current accounts. A captured question with no matching
ballots is distinct from an omitted source. Live does not persist its survey
memberships.
Connections require a writable PostgreSQL server. A new Live request can
refresh the scores; an existing successful Closing result is immutable.
Single-choice questions can come from the project, the QV activity, or its
directly linked same-project Mapping. Selecting a Mapping question does not
select its opinion groups or require QV voters to participate in the Mapping.
If a selected source has no usable groups or question version, the worker
records its position as omitted and calculates with the remaining memberships.
If all sources are omitted, every ballot contributes its direct credits on
each side with no cross-group adjustment. Permission to disclose the score or
the omission remains a separate decision.
The [ranking tables](../api/database/flyway/V0120.1__expand_activity_schema.sql)
and their companion [source constraint triggers](../api/database/flyway/V0120.7__seal_ranking_choice_sources.sql)
must exist before deploying this worker. PostgreSQL rejects duplicate source sets
within a configuration revision (`ranking_choice_sources_unique`). The calculator
does not check for duplicates or decide which rankings are allowed.

- Accepted mutations append transactionally to `qv_stats_refresh`; no hot counter
  row update or ballot aggregation in participant Saves. Duplicate command receipts
  do not enqueue another refresh.
- A repeatable-read transaction locks one statistics row with `SKIP LOCKED`, counts
  eligible current nonempty responses and marks visible refresh signals processed.
  The initial refresh publishes even zero; later unchanged counts only advance the
  reconciliation timestamp/ACK, without incrementing revision or emitting an event.
  Changed counts and their outbox event commit atomically with the ACK.
  These SQL-only tasks use transaction locks, not long-lived computation leases.
- The running worker coalesces repeated refreshes behind a per-conversation minimum
  interval (one second by default). Signals remain pending until the next complete
  refresh; a sustained burst cannot trigger an aggregate per individual Save.
- Account-deleted/hidden, detached, withdrawn and retired responses do not count.
  Live counts and new captures check both the current project survey and the
  QV activity’s own survey. Required questions need a valid current answer.
  Missing or outdated optional answers leave existing ballots eligible. Participants
  must answer or skip those questions before participating again. Only current
  valid choices contribute to new survey totals. Withdrawing either active survey
  excludes the ballot until that survey is complete again. Linked Mapping surveys only supply
  memberships. Survey reads are bounded in participant batches; withdrawing
  later does not rewrite a frozen capture.
- Startup discovery drains bounded batches, then runs at reconciliation cadence,
  not before every refresh. Periodic reconciliation
  repairs absent wakeups, including source changes outside the normal API paths.
  Notifications are not required for correctness.
- A crashed worker releases its lock; a database outage leaves signals pending and
  uses capped, jittered backoff outside transactions. No fixed attempt budget.
- A failed conversation refresh rolls back its count/event/ACK, then persists a
  30-second `retry_after` cooldown without delaying healthy conversations. Its
  signals stay pending; a successful concurrent refresh is not overwritten by
  the cooldown write. Database-wide outages still use process-wide backoff.
- Live statistics publish no scores or aggregate vote/credit/ballot/allocation
  counters. Their SSE contains count/revision only, never private inputs or lifecycle
  state. A separate calculation event carries generation/state, not scores or ballots.
- Live counts may lag accepted participation. A result's participant count comes
  from its own saved capture, not this projection.

## Closed calculations

- API close stops writes, advances a lifecycle generation and inserts one durable
  `qv_calculation` job. It does not copy ballots or create a close-time manifest.
  Workers poll PostgreSQL; no notification delivery is required for correctness.
- A separate bounded calculation thread claims current closed work using row locks,
  tokens and database-time leases. Live-statistics processing runs independently.
  Unexpected calculation-thread failures stop statistics too and fail the process
  after resource cleanup, allowing supervision to restart the complete worker.
- Repeatable-read capture copies the eligible nonempty saved responses, exact
  statement content and rule/algorithm provenance. Snapshot-local ballot indices
  have no account, participant, response or version foreign keys. Capture commits
  completely before computation; retries reuse its saved pointer, never recapture.
- Capture checks each original ballot's rules and full quadratic spending before
  projecting currently available allocations. An unavailable item/version or a
  retired allocation removes only that allocation, without redistributing credits,
  changing surviving signed votes or rewriting the saved ballot. A fully excluded
  ballot does not count as a captured participant. Invalid original provenance
  still fails rather than being hidden by projection.
- Capture and SQL tally stages continuously lock the job row and renew the lease
  before releasing that lock. A standalone heartbeat would block on that same row;
  the transaction lock is the stronger active-stage ownership fence. Expired claims
  are recovered only when unlocked. Shutdown interrupts between capture batches.
- Tally sums signed vote units, keeps positive/absolute-negative totals and per-item
  participant counts, includes untouched zeroes and uses competition ranks 1, 1, 3.
- The first publication binds Closing. A Live refresh can publish without being
  selected. The report reads the served generation, omits locally moderated
  items and applies competition ranks to the remaining totals. A takedown changes
  neither the captured ballot count nor another item's votes. Restore uses the
  same evidence, including when the item was hidden before capture.
- Publication locks lifecycle before work, verifies generation/claim/lease using
  database wall time, and atomically writes all result rows, current pointer,
  finalization state and outbox event. Failed publication cannot expose a partial set.
- Reopen advances generation without waiting for bulk capture, hides old results
  and keeps working responses. Re-close captures new eligible inputs and replaces
  the current reference only after completion. Old/pending evidence may coexist;
  no history API or two-physical-version guarantee is provided.
- Transient failures schedule capped, jittered backoff and release the calculation
  slot. There is no small retry budget or public Retry action. Invalid persisted
  input/provenance fails explicitly without publishing an incomplete result.
- Ordinary account changes after capture do not change Closing evidence; Live
  can refresh from current eligibility. Deletion
  before the capture snapshot may exclude a participant. Parent deletion revokes
  reads/publication. Future physical cleanup must coordinate job locks/leases and
  retain the current result-owned graph; it is not implemented here.

Reserve permanent removal of processed wakeups and deleted parent records for
the deletion worker.

## License

[AGPL-3.0-only](COPYING).
