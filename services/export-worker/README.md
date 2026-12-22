# Activity export worker

Generates XLSX and Parquet exports from activity report checkpoints and
uploads them to S3.

Run `make dev-export-worker` from the repository root with the writer
`CONNECTION_STRING`, a private writable `TMPDIR`, and the
[API’s export bucket and region](../api/STORAGE.md#conversation-exports).
Optionally set `CONNECTION_STRING_READ` to a physical replica of the writer.

From `services/export-worker`, run `uv run --frozen pytest`. Set
`EXPORT_TEST_DATABASE_URL` to a disposable PostgreSQL database to include
database tests.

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
