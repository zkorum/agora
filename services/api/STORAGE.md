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
Upgrade the cleanup job before enabling project banners. Older jobs can
delete banners still in use.
