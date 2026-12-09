# Survey-choice cleanup

The worker reclaims survey choices on the PostgreSQL writer. Set
`DELETION_WORKER_CONNECTION_STRING` to the writer. Sweeps require the
[V0120 upgrade](../api/database/flyway/COORDINATED_UPGRADE.md). Nothing starts
automatically when migrations are applied.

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
ballots and published scores. A current close, retained Mapping checkpoint or
active calculation protects its evidence. Explicit deletion of an activity
or project makes its owned capture data eligible; deletion of an external
source owner releases that source alone. If parent aggregates still reference
an emptied capture, parent purge must release those references before removing
the capture. This command does not erase the parent or the upstream answers.

Run `make sync-all sync-ts-backend` from the repository root after schema changes.
