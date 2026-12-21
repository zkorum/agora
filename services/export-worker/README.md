# Activity export worker

Run `make dev-export-worker` with the writer `CONNECTION_STRING`, a private writable
`TMPDIR`, and the [API’s export bucket and region](../api/STORAGE.md#conversation-exports).
Optionally set `CONNECTION_STRING_READ` to a physical replica of the writer.
The generation pins a report checkpoint. Survey checkpoints and Closing replacements
use the writer to check current disclosure, including project withdrawals. Other
captures use the writer if the replica cannot see the checkpoint, the active
request, or the current disclosure revision.
A revoked or missing pin fails that generation; retries never switch to a newer
checkpoint. Each worker processes one export at a time.

For a finalized activity, the pin follows the report's served input mode and
revision. That can be the original Closing result, a published Closing
replacement, or a published Live result. A pending change of mode does not
change the export until the report serves the new result.

The XLSX **Overview** and Parquet package manifest (`agora`) report **Total
participants** (`totalParticipantCount`), **Used for analysis** (`countedVoters`)
and **Excluded** (`excludedParticipantCount`). The total counts distinct source
voters before moderation and survey exclusions. Only counted voters have roster
rows. A voter excluded for several reasons contributes once to the difference.

Open conversations without a complete checkpoint schedule analysis on demand.
Closing requests wait for finalization without holding a worker lease. A finalized
checkpoint from before the initial checkpoint rollout cannot reconstruct private
inputs and fails with `snapshot_incomplete`.

The matrix supplies the counted choices; source revisions supply timestamps while
linked. If a linked vote is withdrawn or its source revision erased, an individual-vote
export of that input fails instead of publishing a partial matrix. Aggregate-only
exports still use the frozen totals. Survey rows are saved with their aggregate.
The worker checks survey answers when reading its database snapshot. It scrubs
superseded export-only links and answers once no active pin needs them.

Format 4 adds `totalVoteCount`, `totalStatementCount` and `moderatedStatementCount`
(including hidden statements) to the manifest. Excel also calculates vote shares
over all counted participants in each population, including **No vote**.
**Ungrouped** requires observations for every group in that variant.

Survey rows include **Survey scope** (`survey_scope`: `project` or `activity`).
Owner files include choices, skips, completion and optional write-ins for counted
participants. Project responses require recorded completion. `projectSurveyAnswers`
distinguishes `selections`, `no_project_survey` at the checkpoint, `unavailable`
evidence and `not_authorized` for public downloads.
Removing a choice excludes just that selection from fresh exports of the older
checkpoint. A text-only edit revokes the old write-in independently. A project
survey withdrawal excludes the response from subsequent reads. An export that
already read the response can finish. Downloads expire within 30 days of generation.

The XLSX **Opinion groups** sheet and `data/groups.parquet` contain one row per
exported opinion group. They include the original English AI label and summary,
when a complete set is available for that variant at export time. If AI labeling
is disabled or a variant's descriptions are incomplete, those cells are blank
in XLSX and null in Parquet. Exporting does not trigger generation or translation.

**Statement scores** (XLSX) and `data/variant-statement-scores.parquet` contain
the checkpoint's raw agreement, disagreement and divisiveness scores for each
permitted variant. Each metric ranks only statements with a score, using the
report's participation weight: `votes / max(votes + 0.1 × checkpoint participants, 1)`.
Votes include Unsure. Higher weighted scores rank first; ties favor newer statements,
then higher original statement IDs. Approval and rejection require a raw score of at
least 0.6. Divisiveness requires at least 60% of the highest positive raw score
in the full variant, regardless of weighted rank or the report's on-screen
limits. Missing metrics, ranks and flags are blank or null. A statement with
no scores in a variant stays in `statements` but has no score row for that variant.

The existing per-variant group sheets and `data/group-statement-counts.parquet`
include every representative stance retained by the analysis and its estimated
probability. The probability refers to the selected stance (agreement or
disagreement), and is distinct from the observed vote share.

## Production rollout

Follow the [project survey migration](../api/database/flyway/README.md#project-survey-migration)
before deploying the math updater and export worker.

For the initial checkpoint rollout (`V0118` and `V0118.1`), stop old export workers
before migrating. Deploy the API, math-updater and export worker together so new
checkpoints carry export inputs before serving new requests.

Apply `V0118.2` before deploying the export worker with group descriptions. Changes
to the AI labeling setting then invalidate in-flight exports of that conversation.

Build from the repository root with `-f services/export-worker/Dockerfile`.
Use the same [release tag](../../scripts/infra/CONFIGURATION.md#image-versions) as the API.

| S3 scope | API permissions | Worker permissions |
| --- | --- | --- |
| Export bucket | `s3:ListBucket` (startup check) | — |
| `exports/conversations/v2/*` | `s3:GetObject`, `s3:DeleteObject` | `s3:PutObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload` |

Block public access and use SSE-S3. Under `exports/conversations/`, expire objects
after `EXPORT_CONVOS_EXPIRY_DAYS` and abort incomplete multipart uploads after one day.

Keep API read/delete access to `exports/conversations/native/*` until existing exports expire.
On versioned buckets, configure noncurrent-version expiration as well. Leave retired
objects to the bucket lifecycle; the API does not backfill their storage addresses.

## License

[AGPL-3.0-only](COPYING).
