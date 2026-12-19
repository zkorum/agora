# File storage

Outside production, use dedicated buckets. The API rejects `agora-prod-*`
buckets and defaults to disabling exports when no bucket is configured.

## Conversation exports

Set `EXPORT_CONVOS_AWS_S3_BUCKET_NAME` and `EXPORT_CONVOS_AWS_S3_REGION` on both
the API and the export worker. See [worker deployment](../export-worker/README.md#production-rollout)
for S3 permissions and retention, and the [API configuration schema](src/app.ts)
for `EXPORT_CONVOS_*` defaults.

The API signs download links for five minutes by default, capped by the
export's remaining lifetime. Set `EXPORT_CONVOS_S3_PRESIGNED_URL_EXPIRY_SECONDS`
on the API to override this. Link expiry is separate from S3 file retention.
Signed links instruct S3 to return `Cache-Control: private, no-store` on
the download itself.

## Project Document Storage

Project documents use a dedicated private S3 bucket. Do not reuse the
conversation export bucket: export lifecycle rules delete objects after 30
days, while project documents remain available until an administrator removes
them.

Create one bucket per deployment environment, enable S3 Block Public Access
and default encryption, and leave static website hosting disabled. Do not add
an expiry lifecycle rule for the `projects/` prefix.

Configure the API deployment with:

```bash
PROJECT_DOCUMENTS_AWS_S3_REGION=us-east-1
PROJECT_DOCUMENTS_AWS_S3_BUCKET_NAME=agora-project-documents-production
PROJECT_DOCUMENTS_S3_PRESIGNED_URL_EXPIRY_SECONDS=300
```

The API role needs the following policy, with the bucket name changed for the
deployment environment:

```json
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Effect": "Allow",
            "Action": "s3:ListBucket",
            "Resource": "arn:aws:s3:::agora-project-documents-production"
        },
        {
            "Effect": "Allow",
            "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
            "Resource": "arn:aws:s3:::agora-project-documents-production/projects/*"
        }
    ]
}
```

The API uploads objects under
`projects/<project-id>/documents/<document-id>/participant` and
`projects/<project-id>/documents/<document-id>/owner`. S3 remains private; the
API checks access before issuing a short-lived presigned download URL. The API
also checks bucket access during startup when both project-document S3
variables are configured.

Legacy project and project-conversation responses contain `documents[].versions`
with a required `participant` entry and an optional `owner` entry. Owner metadata is
included only for a verified, eligible requester with the
`project_view_restricted_documents` capability.
Each version carries its literal audience and content type. Owners can access
both versions independently; the owner file never replaces the participant file.
Document access requests must specify `audience: "participant" | "owner"`, and
authorization is checked again before signing that exact file. A missing owner
file returns 404 rather than falling back to the participant version.

Svelte's participant project overview includes only a positive `documentCount`.
`/api/v1/project/participant/page/documents/fetch` returns up to 20 documents
per page, including a resolved project slug for the existing access endpoint.
Unlisted projects expose no documents, even through an invitation. Configure
the [app's document origin](../app/README.md#environment) for this bucket.

HTML uploads are normalized using `parse5` before storage. A CSP at the start of
`<head>` permits only the uploaded inline scripts by SHA-256 hash, blocks inline
event-handler attributes, and restricts external resources and network APIs.
Inline styles and embedded data images/fonts remain available. Declarative
external links and refresh redirects are removed. Interactive reports run with
`sandbox="allow-scripts"`, never `allow-same-origin`, forms, or popups. Email
previews remain script-free. PDF previews use the native browser viewer.

Only trusted reports should be uploaded: an authorized script can still navigate
its own iframe, so these restrictions are not a guarantee of zero network egress.
The database's `html_scripts_enabled` flag defaults to false. Existing HTML stays
script-free until reuploaded through the new normalization path. Uploads support
50 MiB per file (including the normalized policy); owner downloads receive a
localized restricted filename suffix to distinguish them from participant
downloads. Uploading both versions can total 100 MiB plus multipart overhead,
so the reverse proxy's request-body limit must accommodate the combined request.

## Managed public images

Full URLs, including public S3 URLs, bypass the legacy image base. Relative
paths from the Vue admin forms resolve under `/images/` on the API origin by
default. To serve them elsewhere, set `IMAGES_SERVICE_BASE_URL` to the image
host and path, ending in `/`. Production requires HTTPS.

`MANAGED_MEDIA_MODE` defaults to `s3` in production, using
`agora-prod-managed-media` in `eu-west-1`. Override with `MANAGED_MEDIA_S3_BUCKET`
and `MANAGED_MEDIA_S3_REGION`, or set the mode to `disabled` to opt out.
Outside production, uploads are off unless you supply a separate bucket.
The [local workshop](../load-testing/README.md#disposable-workshop) selects
`simulated` for its in-memory image store.

Use a dedicated private bucket per environment with
public access blocked and default encryption. The API role needs `s3:PutObject`
and `s3:GetObject` on `managed-images/*`. Do not expire current objects by age.
Use an unversioned bucket if the cleanup job is expected to fully erase an
object with one delete; versioned buckets retain old versions unless separately
configured. Deploy the media schema before enabling API uploads or cleanup.

For project banners, apply the coordinated upgrade and upgrade the managed-image cleanup job
before deploying the banner API. Older cleanup jobs do not recognize project
banner attachments and can reclaim an image that is still in use.

The browser sends bounded image uploads to Fastify; only decoded and re-encoded
WebP reaches S3. Publishing attaches the uploaded image in PostgreSQL. The
opaque `/api/v1/media/images/…` URL on the configured API origin serves only
images still in use, including to signed-out visitors. Existing URLs are left
in place; no legacy bucket data is migrated or removed. If uploads are not
configured, text editing remains available. Run the separate
[managed image job](../deletion-worker/README.md#managed-images) to reclaim
unused files.
