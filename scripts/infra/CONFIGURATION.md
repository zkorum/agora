# Production configuration

Keep the live stack in a stable directory outside the Git checkout. The `app`
service is legacy Vue. SvelteKit publishes from `main` on Netlify.

## Host directory

Install the [Compose template](docker-compose-production.yml) as `docker-compose.yml`
and [update-agora.sh](update-agora.sh) from the same reviewed revision. The helper
also accepts `docker-compose-production.yml`, but refuses to choose between both
names. Keep the same directory and Compose project name: relative bind mounts
and the `agora-assets` volume depend on them.

To stage just these two files, run this from the host directory with `repo` set
to the checkout path and `revision` to the reviewed Git commit:

```sh
candidate=$(mktemp -d ./release.XXXXXXXX)
git -C "$repo" archive "$revision" scripts/infra/docker-compose-production.yml scripts/infra/update-agora.sh |
  tar -x -C "$candidate" --strip-components=2
docker compose --project-directory "$PWD" --env-file .env \
  -f "$candidate/docker-compose-production.yml" config --quiet
```

Use `.env.migrated` instead of `.env` when validating a draft. Include
`--env-file image-tags.env` after the main file if using saved pins. Compare
service settings, ports and mounts privately before installing the two files.
Keep backups of the prior files private: older Compose files may contain secrets.

Keep these host resources separate from the checkout:

- `.env` (mode `0600`), `image-tags.env`, Google credentials, the invitation
  control directory and the verificator configuration mounted at `/config`.
- `vhosts/`, `certbot/conf/` (including private keys), `certbot/www/`, and
  the certificate renewal schedule. The repository's [Nginx example](vhosts/nginx.conf)
  is for **staging**. Never replace production `vhosts/` with that directory.
- The private Netlify hook and any host backup or maintenance jobs.

## Production Nginx

Check the mounted configuration with `docker exec agora_nginx nginx -t` before
reloading. This checks syntax and referenced files, not routing. Verify that:

- The canonical HTTPS host serves `/api/` through `api:8080` without stripping
  the path or redirecting POSTs. This includes SNS webhooks, one-click unsubscribe
  and managed media. Keep the existing Vue and verificator routes.
- `/api/v1/realtime/stream` supports long-lived, unbuffered responses. The
  [document upload limit](../../services/api/STORAGE.md#project-document-storage)
  and CSV imports need sufficient request body size.
- The trusted proxy overwrites client-supplied forwarding headers with the
  verified client address. Access logs exclude token-bearing email links.
- The ACME challenge path serves the Certbot webroot. After certificate renewal,
  test and reload Nginx so it serves the new certificate.

See the [production logging runbook](OBSERVABILITY.md) for the Docker daemon's
CloudWatch permissions, rollout checks, incident queries and recommended alarms.

See [database migrations](../../services/api/database/flyway/README.md) and
[manual releases](../../README.md#manual-releases).

## Validate the example

From `scripts/infra/` in a clean shell, use Docker Compose 2.23.1 or later:

```sh
docker compose --env-file compose.env.example -f docker-compose-production.yml config --quiet
```

[compose.env.example](compose.env.example) supplies synthetic inputs for this
check only. Shell variables override the file. `config --quiet` validates the
Compose model without starting services or printing credentials. It does not
test database connectivity, mounted files, cloud permissions or readiness.
On the host, `./update-agora.sh check` validates and lists services and images.

## Shared settings

Use the [example](compose.env.example) as a list of inputs. Set `CONNECTION_STRING`
once for the API and workers. They share the PostgreSQL login but open independent
connections. Services that support a reader use `CONNECTION_STRING_READ` when
provided and otherwise use the primary. Queue consumers share `QUEUE_VALKEY_URL`.
Compose only passes the settings listed for each service.

Set `GOOGLE_SERVICE_ACCOUNT_FILE` to the existing host JSON file shared read-only by
the API, import worker, math updater and both translation workers. Content
translation uses the file's `project_id` unless `GOOGLE_CLOUD_PROJECT_ID` is
set. Omit the override rather than leaving it empty.
Omit `IMAGES_SERVICE_BASE_URL` when using full S3 URLs and managed uploads.
Preserve unrelated entries in a shared `.env`.
For [invitations](../../services/api/ORGANIZATION_INVITATION_DELIVERY.md), supply
`ORGANIZATION_INVITATION_SES_ACCOUNT_ID` and the existing control directory.
Compose derives the sender role ARN and Updates topic ARN from this account
unless overridden. Generate the invitation suppression
and organization deletion signing keys separately with `openssl rand -hex 32`.
Preserve them on subsequent releases.

Unvalued environment keys pass through when supplied, otherwise the application
defaults apply. To keep seed suggestions and Conversation Email Updates active:

```dotenv
AI_SUGGESTIONS_ENABLED=true
CONVERSATION_EMAIL_UPDATES_ENABLED=true
CONVERSATION_EMAIL_UPDATES_KILL_SWITCH=false
```

## Image versions

Set `RELEASE_TAG` in `.env` for the first release. Use a common version for
all Agora images, with individual overrides only for compatible releases.
The helper saves selections in `image-tags.env`, loaded after `.env`.
Keep tag overrides out of the shell and `.env`. For direct Compose commands
after saving versions, include `--env-file .env --env-file image-tags.env`.

```sh
./update-agora.sh set all v2.0.0             # select release and clear individual pins
./update-agora.sh set math-updater v2.0.1    # optional per-service override
./update-agora.sh check
./update-agora.sh pull                       # download only
# Complete any required database work here.
./update-agora.sh apply                      # start from local images only
```

`pull` and `apply` also accept one or more service names. For an immediate
single-service update, use `./update-agora.sh service export-worker v2.0.2`.
`./update-agora.sh set export-worker --reset` clears its override without
starting anything. Each API-image process has its own tag override. Updating
`api` alone leaves both workers on their selected versions. Use `frontend`
separately for Netlify.

## Match the host to the release

| Setting | What to verify |
|---|---|
| Images | Publish `agora-api` once for the API, invitation sender and Gathering → Mapping worker. Keep them together for schema or shared-code changes. |
| `CONNECTION_STRING` | Point the API and worker writer settings at the same PostgreSQL primary. Use UTC sessions. PostgreSQL and Valkey run outside this stack. |
| `CONNECTION_STRING_READ` | Optional replica for eligible reads. Without it, reads use the primary. The example supplies the writer URL to prefixed worker settings that reject empty URLs. |
| `QUEUE_VALKEY_URL` | Use the same queue instance for the API, queue consumers and the Email Updates worker. The latter uses recent visits when deciding which unlisted activity links a subscriber may see. |
| Storage | Use separate private buckets for [exports](../../services/export-worker/README.md), [documents and managed images](../../services/api/STORAGE.md). Apply export expiry to both `exports/conversations/native/` and `exports/conversations/v2/`, including noncurrent versions. |
| Web origins | Match both sites' API origin, signing audience, CORS and Turnstile settings. Check the invitation acceptance origin and forward [one-click unsubscribe POSTs](../../services/app/netlify.toml) without redirects. |
| Delivery | Keep the API and Email Updates worker's enabled flag, kill switch, link origins and SES configuration set aligned. Verify the invitation sender's role, control directory, separate SES configuration set and SNS topic. |

Supply real credentials, signing material, provider settings, logging destinations
and mounted files through the protected deployment configuration. The example
uses YAML anchors for shared values; changing a shell variable only affects
fields that reference it. Preserve existing authentication peppers.

Set `GATHERING_TO_POLIS_ENABLED=false` on `organization-invitation-email-worker`.
It loads the API configuration, whose default enables generation and requires
Turnstile in production. The sender does not handle generation requests.
Configure `GATHERING_TO_POLIS_ENABLED` independently on the API.

Before enabling Gathering → Mapping, verify Turnstile, the shared AI budget
and Bedrock access for both generation and review. Selected responses can
include facilitator-only content. To stop queuing new generation jobs,
recreate the API container with `GATHERING_TO_POLIS_ENABLED=false`.
Queued jobs can still incur charges. Drain them before changing regions or
rolling back, or stop `gathering-to-polis-worker` to pause processing.

## Worker capacity and maintenance

Size each worker against measurements on representative data. The
[math updater](../../services/math-updater/README.md) runs opinion-group analysis
directly. Tune `MATH_UPDATER_MAX_COMPUTE_CONCURRENCY`,
`MATH_UPDATER_DB_CLAIM_BATCH_SIZE` and `MATH_UPDATER_DB_WRITE_BATCH_SIZE`
against CPU, memory, queue delay and database load. Budget connections across
all API and worker instances, including readers.

See [worker image builds](../../README.md#building-worker-images) and the
[deletion worker](../../services/deletion-worker/README.md) for cleanup jobs.
