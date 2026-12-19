# Activity export worker

Run `make dev-export-worker` with the writer `CONNECTION_STRING`, a private writable
`TMPDIR`, and the [API’s export bucket and region](../api/STORAGE.md#conversation-exports).
Optionally set `CONNECTION_STRING_READ` to a physical replica of the writer.
The generation pins a report checkpoint. Capture uses the writer if the replica
cannot see the checkpoint, the active request, or the current disclosure revision.
A revoked or missing pin fails that generation; retries never switch to a newer
checkpoint. Each worker processes one export at a time.

For a finalized activity, the pin follows the report's served input mode and
revision. That can be the original Closing result, a published Closing
replacement, or a published Live result. A pending change of mode does not
change the export until the report serves the new result.

Open conversations without a complete checkpoint schedule analysis on demand.
Closing requests wait for finalization without holding a worker lease. A finalized
checkpoint from before the initial checkpoint rollout cannot reconstruct private
inputs and fails with `snapshot_incomplete`.

The matrix supplies the counted choices; source revisions supply timestamps while
linked. If a linked vote is withdrawn or its source revision erased, an individual-vote
export of that input fails instead of publishing a partial matrix. Aggregate-only
exports still use the frozen totals. Survey rows are saved with their aggregate.
Account unlinking, cleared answers and withdrawals are checked before publication. The worker scrubs
superseded export-only links and answers once no active pin needs them.

Export format version 3 adds **Write-in** to the owner-only **Survey answers**
sheet and `write_in` to `data/survey-answers.parquet`. The `answer` field
remains the selected option label. Project surveys contribute only write-ins
from completed, counted respondents. Activity surveys retain their existing
choice, skip and completion rows. The worker resolves each write-in against
its pinned version, so an edit cannot disclose newer text in an older report.
Public breakdowns and scoring use only choices. Already generated files do
not change after an edit or withdrawal.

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
