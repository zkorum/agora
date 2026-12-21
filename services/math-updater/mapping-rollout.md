# Mapping rollout and validation

## Before release

1. Build the API, both clients and all workers from the same reviewed revision.
   Record deployed images for rollback.
2. Confirm the PostgreSQL writer defaults to READ COMMITTED. The worker explicitly
   uses REPEATABLE READ for claim and input capture. Publication waits for the
   conversation lock and then reads the generation in a fresh statement.
3. Rehearse on staging with the full database triggers and an open Mapping
   conversation. Record the current report view, database CPU, read/write IOPS,
   replication lag, vote flush latency and idle retry-worker load.

## Release order

1. Confirm approval for retained Closing choices and survey exports. Check
   [existing activity settings](../api/database/flyway/README.md#activity-settings)
   before V0139. Drain [old scoring workers](../scoring-worker/README.md)
   before V0140.1 and stop old math and export workers before changing capture.
2. Drain and stop all old API and import writers, including any manual refresh
   jobs. Old writers can skip invalidation tracking. Follow the
   [project survey migration](../api/database/flyway/README.md#project-survey-migration)
   for the remaining workers and backup requirements.
3. Apply all Flyway migrations included in the release. The survey changes
   require migrations through V0144.
   Verify the V0138 concurrent Explore index is valid and the V0141 invalidation
   column and constraint exist. Existing Mapping rows start in exact-generation
   mode without a backfill.
4. Release both description retry workers with the Explore API change and both
   clients. Restart the updated import, scoring, credit voting, translation,
   export and deletion workers. Start the new math-updater last. Check startup,
   claims, activation and recovery.

## Acceptance checks

From `services/math-updater`, run the [read-only diagnostic](scripts/mapping-progress.sql)
against the writer. Replace `123` with the open conversation's numeric ID.

```bash
psql -X -v conversation_id=123 -f scripts/mapping-progress.sql
```

Compare the most recent activated analysis for each current spec with the report.
The query returns up to ten activations per spec. The work state columns show
the current values repeated on each row.

- During sustained new votes, activated generations should advance without a
  pause in voting. Gaps are expected. A pending first pass can temporarily
  separate the running, activated and completed generations.
- After voting stops, the latest activated and completed generations should
  equal the input generation for each current spec, with no remaining lease.
  Verify one new vote on a quiet conversation also triggers a refresh.
- On staging, interrupt a first pass, then verify recovery. Repeat with an edit,
  cancellation, moderation change and survey withdrawal. No newly activated
  result may predate an invalidation that committed before activation.
- Check closing against the exact drained generation, an export pinned to its
  checkpoint, and an erased link after retry. Check translation retry progress.
- Compare database and vote-flush metrics under similar traffic. Investigate
  repeated 40001s, deadlocks, expired leases or sustained activation stalls.

## Rollback

Stop the new math-updater first. From V0141.1 onward, follow the
[survey rollback instructions](../api/database/flyway/README.md#project-survey-migration)
before starting any version that reads the former project answers.
The previous worker requires exact generations. Ensure old and new writers never
overlap. Before re-enabling intermediate publication after legacy writes, stop
legacy writers and reset `polis_conversation_config.analysis_invalidation_generation`
to NULL before starting the new writers.
