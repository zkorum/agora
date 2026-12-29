# Deletion worker

Journals and purges accepted account deletions, reclaims survey choices,
obsolete export references and managed images, and applies report retention.
From `services/deletion-worker`, run `pnpm install --frozen-lockfile` and
`pnpm typecheck`. [Build and push the image](../../README.md#building-worker-images)
before running the [Compose jobs](../../scripts/infra/docker-compose-deletion.yml).

## Container jobs

Set `DELETION_WORKER_IMAGE_TAG` and a job-specific `DELETION_WORKER_CONNECTION_STRING`
for the primary. From the directory containing `docker-compose-deletion.yml`,
run either inspection independently:

```sh
docker compose -f docker-compose-deletion.yml run --rm deletion-worker accounts
docker compose -f docker-compose-deletion.yml run --rm deletion-worker survey-choices
```

The [container entrypoint](run-job.sh) limits `accounts` to inspection. Run
[account journaling and purge](#account-journal-and-cleanup) separately from
`services/deletion-worker`. `survey-choices` requires row-lock permissions even
for inspection. After approval, `survey-choices --apply` starts or resumes a
full sweep.

**`managed-images --apply` has no dry run.** It applies [report retention](#private-reporting-evidence)
before [image cleanup](#managed-images). Verify holds and authorize both
operations first. An S3 failure can occur after retention commits.

## Export references

Schedule the `--apply` command hourly on the writer. PostgreSQL marks affected
conversations as their checkpoints and export requests change. Pending work
survives downtime; each batch rechecks which references are still needed.
From the directory containing `docker-compose-deletion.yml`:

```sh
docker compose -f docker-compose-deletion.yml run --rm deletion-worker export-references
docker compose -f docker-compose-deletion.yml run --rm deletion-worker export-references --apply
```

Inspection only reads `conversation_export_disclosure`. Apply requires V0147.4,
permission to execute `public.prepare_export_reference_cleanup()` and its
underlying reads and updates, and `DELETE` on `analysis_export_vote_source`.
Reserve that permission for the deletion worker. It permanently deletes obsolete
vote reference rows, including already disconnected rows on eligible inputs,
and clears obsolete survey links. Original votes, numerical snapshots and
download files are unchanged. Each run admits batches
for up to ten minutes with a one-second pause between them. Run one copy at
a time. Exit `0` means no work due, `3` means work remains, `4` means interrupted
and `1` means failure. Retry the same command after interruption or failure;
investigate repeated `3` exits before a backlog grows.

## Account cleanup inspection

Point `DELETION_WORKER_CONNECTION_STRING` at the primary. `pnpm accounts:inspect`
(`accounts` in Compose) reads the oldest accepted deletion, including work in
progress. This includes guest merges with `deletion_requested_at`. Legacy
rows without that timestamp remain excluded.
Exit status: 0 none, 1 error, 3 eligible now, 4 at least 24 hours,
5 at least seven days, 6 at or beyond the 15-day deadline.

Run cleanup hourly. Permanent cleanup can start immediately. Remove the account and its private
account data from live systems within 15 days of acceptance. Retries and
blocked work do not extend that deadline.

## Account journal and cleanup

The API accepts deletion, ends access and memberships, records the task and,
for direct deletion, writes a 15-day digest receipt in one transaction. The
outcome endpoint still requires a signature from the original device. Guest
sign-in transfers the proving key. A merge records acceptance and the purge
task in the same transaction as the transfers. Cleanup removes the guest
sign-in outcome with the guest's private data, so recovery of that outcome
can end before session expiry. Never enqueue legacy tombstones or guest
merges based on age or `is_deleted`.

Deploy the updated schema, worker and restore tools before enabling merge
acceptance in the API. Ordinary account events keep the `hide` action.
The `guest_merge` action identifies the source guest only.

The [account worker](src/accountWorker.ts) requires the primary
`DELETION_WORKER_CONNECTION_STRING` and an absolute `ACCOUNT_DELETION_JOURNAL`
on a dedicated, access-restricted, externally replicated POSIX volume
outside the database restore domain.
Provision `.journal-id` with the deployment's random UUID and supply the
same UUID independently in `ACCOUNT_DELETION_JOURNAL_ID`. Require durable
file and directory fsync, atomic no-overwrite hard links, encryption and
independently protected, immutable copies. A local container directory is
unsuitable. Journal data contains account and event UUIDs and timestamps;
restrict it as personal data. Never use a restore copy as the live journal.

* `pnpm accounts:journal` publishes pending acceptances without starting
  permanent removal. Run continuously in short, supervised invocations from
  first acceptance. An existing event must match byte for byte. An interrupted
  append can leave a hidden temporary file; reconcile it against the primary
  and immutable copy before sealing the inventory.
* `pnpm accounts:purge --apply` processes [eligible accounts](src/accountPurge.ts)
  and expires receipts. It requires `ACCOUNT_PURGE_ENABLED=true` and the API's
  `QUEUE_VALKEY_URL`. Grant `SCAN` and `UNLINK` for History cleanup. Each
  finalization scans the queue keyspace for the account's visit keys, including
  entries missing from its index. The worker renews its lease as the scan
  progresses. A Valkey failure blocks completion; restore connectivity and retry.
  Deploy the API's visit write token support and drain older API instances
  before relying on cleanup to exclude delayed writes.
  Verify retention dependencies, object lifecycles, replica consistency and
  [restore replay](#isolated-restore-fence) before running it.
  Before enabling purge, check the primary for `ranking_score` rows where
  `user_weights_snapshot IS NOT NULL AND user_weights_snapshot <> 'null'::jsonb`.
  Even one unclassified legacy snapshot blocks **all** account purges. Reconcile
  the legacy evidence before proceeding; never bypass the guard.
* Each invocation attempts at most `ACCOUNT_PURGE_PAGE_BUDGET` pages (default
  100, maximum 1000). Exit 0 means no more due work was found; 4 means
  interrupted or budget exhausted; 1 means a failure. Repeat on a short cadence.
  None certifies an empty queue. Admission uses a two-minute lease and skips
  locked tasks. Failures back off from 30 seconds to 32 minutes; losing an
  acknowledgment cannot reschedule a successor. Escalate repeated failures
  immediately, then by original age at 24 hours, seven days and the 15-day limit.
  Inspect aggregate counts by `phase` and `failure_count` on the primary.
  Never advance a blocked phase manually.

Each purge page rechecks the journal entry and locked
acceptance. Cleanup removes account links from retained numerical inputs
without recalculating saved results. Missing comparison evidence,
unresolved delivery or import work, outstanding private export objects and
unexpected FK dependencies must be reconciled, not bypassed. Independently
retained reports, restrictions, OTP destination throttles, shared content and
inactive ticket nullifiers follow their own policies.

Expire restricted backups within 30 days of live removal. Copies and restores
do not restart that period. Keep each journal entry for at least 45 days from
acceptance and until every backup that could restore the account has expired,
even if cleanup or backup expiry runs late.

### Isolated restore fence

1. Quarantine the target: no serving traffic, outgoing providers, cache reuse,
   replication to serving nodes or general workers. Freeze source writers,
   finish committed requests and run `accounts:journal` to drain publication.
   If the source was lost, reconstruct it through the last acknowledged commit
   using independently protected WAL or equivalent evidence. **An old backup
   plus the journal alone cannot cover the commit-to-publication gap.** If the
   cut cannot be proven complete, keep the target isolated.
2. Freeze journal writes and verify against the independent append history,
   including prior completed deletions. Seal a read-only copy containing only
   `.journal-id` and one or more account event files. Record the cut separately.
   From that directory, hash `.journal-id` then all `*.json` files in
   byte order, using the standard two-space `sha256sum` format. Pin the SHA-256
   of that manifest separately with the cut. For example, with `LC_ALL=C` and
   `pipefail`, `sha256sum .journal-id *.json | sha256sum`. Never derive the
   expected digest from an untrusted restored directory.
3. In `services/api`, set the journal path and UUID above,
   `ACCOUNT_DELETION_MANIFEST_SHA256`, `ACCOUNT_FENCE_CONNECTION_STRING` and
   `ACCOUNT_FENCE_DATABASE` (exact database name). With `ACCOUNT_FENCE_SCOPE=frozen-source`
   run `pnpm accounts:restore-fence check-source` on the authoritative frozen
   source. This checks every outstanding task against the pinned inventory.
4. Point the fence connection and database at the isolated, upgraded restore,
   set `ACCOUNT_FENCE_SCOPE=isolated-restore`, and run
   `pnpm accounts:restore-fence replay`. It reapplies acceptance by original
   account UUID and timestamp for ordinary deletions. **Before replay, prove
   independently that the target includes every journaled merge commit**
   using a verified recovery point or protected WAL through the frozen cut.
   The journal cannot reconstruct transfers. Replay rejects an active source
   guest or a conflicting acceptance. An absent guest can also mean the backup
   predates guest creation. If coverage is uncertain, keep the target isolated
   and recover through the merge commits. A conflict, including an older last-Admin
   dependency, blocks release. Reconcile under isolation; never skip a subject.
   Replay is restartable. Run the gated cleanup against that target with its
   own writable clone of the verified journal. Reconcile outstanding external
   work without sending old deliveries or modifying live objects.
5. Run `pnpm accounts:restore-fence verify` against the target and original
   sealed inventory. Only exit 0 passes the account fence. Check cache, replica,
   object, outbox, other deletion policies and any later journal cut separately
   before releasing traffic. No fence command enables serving automatically.

## Survey-choice cleanup

The worker reclaims survey choices on the PostgreSQL writer. Set
`DELETION_WORKER_CONNECTION_STRING` to the writer and apply the
[migrations](../api/database/flyway/README.md) before running a sweep.

| Command | Behavior |
| --- | --- |
| `pnpm run-once` | Check whether any capture is eligible without writing or advancing the sweep. Exit `0` for none, `3` for eligible, `4` if interrupted. |
| `pnpm run-once --apply` | Start a sweep now or resume the active sweep. Exit `0` on completion, `4` if another process owns the page or shutdown interrupted it, `1` on failure. |
| `pnpm worker --apply` | Resume unfinished work on startup or run the next due sweep. The default interval after completion is one hour (`DELETION_WORKER_INTERVAL_SECONDS`). |

`survey_choice_cleanup_sweep` stores a cursor and an upper capture ID. The
worker locks that row and commits each cleanup page together with the cursor.
A capture that needs another page gets another turn after the other captures.
New captures are considered on the next sweep. A failed page rolls back and the
worker visits the remaining captures. The singleton's `had_errors` flag
reports a failed pass; `through_capture_id IS NULL` identifies a finished
sweep. The worker retries on the next interval. A manual run exits `1` on a
failed sweep and can retry immediately with `run-once --apply`. SIGTERM and SIGINT interrupt idle
waiting and stop admission after the current transaction.

For a single capture, from this directory,
`pnpm survey-choices <capture-id>` checks eligibility without changing data.
`pnpm survey-choices <capture-id> --apply` rechecks under the conversation
publication lock and reclaims one page. Exit codes: `0` eligible/done, `3`
retained, `4` more pages, `1` error. A retry rechecks all references.

Mapping keeps its catalogue while an aggregate refers to it. Its close
certificate protects the difference between unavailable evidence and a captured
question with zero answers. QV releases obsolete captures independently of raw
ballots and published scores. Current closes, retained Mapping and comparison
checkpoints, and active calculations protect their evidence. Explicit deletion of an activity
or project makes its owned capture data eligible; deletion of an external
source owner releases that source alone. If parent aggregates still reference
an emptied capture, parent purge must release those references before removing
the capture. This command does not erase the parent or the upstream answers.

Run `make sync-all sync-ts-backend` from the repository root after schema changes.

## Managed images

Use the PostgreSQL writer (`DELETION_WORKER_CONNECTION_STRING`) and the same
`MANAGED_MEDIA_S3_BUCKET` / `MANAGED_MEDIA_S3_REGION` as the API. Grant only
`s3:DeleteObject` on the managed bucket's `managed-images/*` prefix. Start
`pnpm managed-images worker` as a separate job in this service after applying
the media schema through V0149. The job needs `SELECT` on
`project_contact`, `project_content_banner_localization` and
`project_external_organization_localization` to retain active references.
`pnpm managed-images once` runs one batch. Persistent mode
runs up to 100 deletions per interval (`DELETION_WORKER_INTERVAL_SECONDS`,
default 3600).

Unattached uploads can be reclaimed after 24 hours. An explicitly deleted
organization releases its managed logo and cover references. External credit
logos remain while a live project credit or contact references them; replacing or removing
the last reference makes the image eligible for cleanup. The claim and attachment
use the same database lock. Failed S3 deletes are retried. The job does not
touch legacy images or survey-choice state.

### Private reporting evidence

Private reporting requires [migration V0130](../api/database/flyway/README.md).
Grant the worker read access to `opinion`, `gathering_response`, `ranking_item`,
`conversation` and `project` and update access to `facilitator_report_review`.
Each sweep marks up to 100 open facilitator reviews unavailable as of the first
deletion of their activity or project. This records no moderator or moderation
action and leaves the site review open if it was open. Check existing deletions
and holds before applying: already overdue reports can expire in the same sweep.

The sweep then processes up to 100 closed abuse reports. A facilitator
decision alone never starts retention. After both applicable reviews close, keep the explanation,
snapshot and managed image reference for 180 days; then clear them. Keep the
limited report, receipt references and decision audit until 12 calendar months
after closure or the end of an active restriction, whichever is later. This
purge applies only to the new abuse-report tables. Original legacy tables are
restricted migration sources, outside this sweep.

A documented investigation or legal hold (`hold_reference` on the private
site review) suspends both stages. Site operations must lock that row before
changing a hold, restriction or disposition. Retention never grants access
to a public image URL. As with other attachment writes, intake and the final
image cleanup check serialize on the asset row.

## License

[AGPL-3.0-only](COPYING).
