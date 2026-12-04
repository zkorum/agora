# Activity export worker

Each worker claims one PostgreSQL job at a time with `SKIP LOCKED` and a renewable
lease. It captures rows in a read-only `REPEATABLE READ` transaction on the writer,
closes the transaction, then encodes XLSX or Parquet and uploads to private S3.

Run `make dev-export-worker` from the repository root. Set `CONNECTION_STRING`
to the writer, `EXPORT_CONVOS_AWS_S3_BUCKET_NAME` and `EXPORT_CONVOS_AWS_S3_REGION`.
AWS credentials use the SDK default chain. `TMPDIR` must be private and writable.

## Production rollout

- Build `services/export-worker/Dockerfile` with the repository root as the build
  context. [Production Compose](../../scripts/infra/docker-compose-production.yml)
  uses `EXPORT_WORKER_IMAGE_TAG` and caps scratch space with `EXPORT_WORKER_TMPFS_SIZE`.
- Grant the worker `s3:PutObject`, `s3:AbortMultipartUpload` and `s3:DeleteObject`
  on `exports/conversations/native/*`. Expire objects after 30 days and abort
  incomplete multipart uploads through S3 lifecycle.
- Run `pnpm db:migrate` from `services/api`. Deploy all API replicas, math-updater
  and export-worker before enabling the new frontend so older API replicas cannot
  claim native jobs. No data backfill is required.
