# Activity export worker

Run `make dev-export-worker` with the writer `CONNECTION_STRING`, a private writable
`TMPDIR`, and the [API’s export bucket and region](../api/README.md#conversation-exports).
Optionally set `CONNECTION_STRING_READ` to a physical PostgreSQL replica. Capture
uses the replica once it sees the job’s lease token; after one 500 ms retry on lag,
it falls back to the writer. Each worker processes one export at a time.

## Production rollout

Build from the repository root with `-f services/export-worker/Dockerfile`.
Set `EXPORT_WORKER_IMAGE_TAG` in [Compose](../../scripts/infra/docker-compose-production.yml).

| S3 scope | API permissions | Worker permissions |
| --- | --- | --- |
| Export bucket | `s3:ListBucket` (startup check) | — |
| `exports/conversations/v2/*` | `s3:GetObject`, `s3:DeleteObject` | `s3:PutObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload` |

Block public access and use SSE-S3. Under `exports/conversations/`, expire objects
after `EXPORT_CONVOS_EXPIRY_DAYS` and abort incomplete multipart uploads after one day.

Keep API read/delete access to `exports/conversations/native/*` until existing exports expire.
