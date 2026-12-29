# File storage

Use separate private S3 buckets for each purpose and environment. Block public
access and enable default encryption. See [env.example](env.example) for settings
and [src/app.ts](src/app.ts) for validation.

## Conversation exports

Configure the API and [export worker](../export-worker/README.md) with the same
bucket and region.

| Scope | API | Worker |
| --- | --- | --- |
| Bucket | `s3:ListBucket` | — |
| `exports/conversations/v2/*` | `s3:GetObject`, `s3:DeleteObject` | `s3:PutObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload` |

Use SSE-S3. Set lifecycle expiry under `exports/conversations/` to match
`EXPORT_CONVOS_EXPIRY_DAYS`. Include noncurrent versions and abort incomplete
multipart uploads after one day. Keep API read/delete access to `native/`
under that prefix until older exports expire. Expiring a signed link does
not delete the file.

## Project document storage

Disable website hosting. Grant the API `s3:ListBucket` on the bucket and
`s3:PutObject`, `s3:GetObject` and `s3:DeleteObject` on `projects/*`.
Do not apply export expiry here. Match the [web app’s document origin](../app/README.md#environment)
to the regional HTTPS origin of signed URLs.

Allow 100 MiB plus multipart overhead at the reverse proxy for uploads with
both participant and owner versions. Accept interactive HTML only from trusted
sources: scripts can navigate their own frame.

## Managed public images

Grant the API `s3:PutObject` and `s3:GetObject` on `managed-images/*`.
Keep current objects until the [cleanup job](../deletion-worker/README.md#managed-images)
removes them. Use an unversioned bucket or configure deletion of older versions.
From `services/api`, follow the [Flyway upgrade instructions](database/flyway/README.md)
through V0149. Verify that `database/flyway/flyway.conf` and the API's
`CONNECTION_STRING` target the same primary. Replace the deletion worker
before deploying the API and app. Stop older cleanup jobs before importing:
they can delete live localized images.

On the production Compose host, run the compiled command in the updated
API container. It uses the running API's database and storage configuration.

```sh
docker exec agora_api node --loader esm-module-alias/loader --no-warnings dist/cli/backfillManagedImages.js
docker exec agora_api node --loader esm-module-alias/loader --no-warnings dist/cli/backfillManagedImages.js --diagnose
docker exec agora_api node --loader esm-module-alias/loader --no-warnings dist/cli/backfillManagedImages.js --apply
```

From a configured source checkout, the equivalent is `pnpm backfill:managed-images`
in `services/api`, then repeat with `--apply`. Inspection counts candidates
without downloading files. Check that `IMAGES_SERVICE_BASE_URL` points to
trusted public artwork. Imports accept HTTPS images under that base and on
`agora-org-logos.s3.eu-west-1.amazonaws.com`. Other origins are skipped.
Redirects, invalid images and oversized files fail without replacing the source.

Use `--diagnose` alone to group remaining references by skip or failure reason.
It downloads eligible images and renders variants in memory without writing to
S3 or the database. It cannot verify uploads or attachment. Both `--diagnose`
and `--apply` report counts without URLs and exit nonzero on failures.

Run one copy at a time. Applying incurs storage reads and writes, preserves
originals and skips completed work. On failure the command exits nonzero;
fix access or source files and rerun. Repeat inspection to check for remaining
candidates. Add `--repair --apply` to regenerate even previously processed
managed variants after storage loss.
