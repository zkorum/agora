# Activity export worker

Run `make dev-export-worker` with the writer `CONNECTION_STRING`, a private writable
`TMPDIR`, and the [API’s export bucket and region](../api/README.md#conversation-exports).
Optionally set `CONNECTION_STRING_READ` to a physical replica of the writer.
The generation pins a report checkpoint. If the replica cannot see it, capture
uses the writer immediately. A revoked or missing pin fails that generation;
retries never switch to a newer checkpoint. Each worker processes one export at a time.

For a finalized activity, the pin follows the report's served input mode and
revision. That can be the original Closing result, a published Closing
replacement, or a published Live result. A pending change of mode does not
change the export until the report serves the new result.

Open conversations without a complete checkpoint schedule analysis on demand.
Closing requests wait for finalization without holding a worker lease. A finalized
checkpoint from before this rollout cannot reconstruct private inputs and fails
with `snapshot_incomplete`. Existing downloadable files are unaffected.

The matrix supplies the counted choices; source revisions supply timestamps while
linked. If a linked vote is withdrawn or its source revision erased, an individual-vote
export of that input fails instead of publishing a partial matrix. Aggregate-only
exports still use the frozen totals. Survey rows are saved with their aggregate.
Account unlinking, cleared answers and withdrawals are checked before publication. The worker scrubs
superseded export-only links and answers once no active pin needs them.

## Production rollout

Stop old export workers before migrating. Deploy the API, math-updater and export
worker together so new checkpoints carry export inputs before serving new requests.

Build from the repository root with `-f services/export-worker/Dockerfile`.
Set `EXPORT_WORKER_IMAGE_TAG` in [Compose](../../scripts/infra/docker-compose-production.yml).

| S3 scope | API permissions | Worker permissions |
| --- | --- | --- |
| Export bucket | `s3:ListBucket` (startup check) | — |
| `exports/conversations/v2/*` | `s3:GetObject`, `s3:DeleteObject` | `s3:PutObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload` |

Block public access and use SSE-S3. Under `exports/conversations/`, expire objects
after `EXPORT_CONVOS_EXPIRY_DAYS` and abort incomplete multipart uploads after one day.

Keep API read/delete access to `exports/conversations/native/*` until existing exports expire.
