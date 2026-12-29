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
Deploy the deletion worker before the API, then deploy the app. Older jobs
can delete live project banners or leave display variants behind.

From `services/api`, run `pnpm backfill:managed-images` to count published
masters. With `--apply` it reads each master and regenerates the applicable
display files. This incurs S3 reads and writes. Run one copy at a time.
After interruption, rerun the command; originals stay available throughout.

For a legacy URL, obtain the approved original locally. The API does not
fetch arbitrary remote images. Prepare a private JSON file with `userId`
(the operator's own authorized account), `file` (absolute path),
`expectedUrl` (the current editor URL) and `target`. Use `organizationSlugId`
in `target` for an organization logo, `projectSlugId` for a project banner,
or both `projectSlugId` and `attributionSlugId` for an external logo.
Run `pnpm backfill:managed-images --legacy /absolute/path/to/input.json`
to verify access and the current reference. Confirm that the local file
matches the URL before adding `--apply`: this publishes the file through
the editor and leaves the external object in place. Check the editor after
an interrupted save before retrying.
