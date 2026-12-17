# Production configuration

The [Compose file](docker-compose-production.yml) shows how the services fit
together. Its credentials, endpoint values, paths and image tags are examples.
Maintain the live file separately on EC2 beside [update-agora.sh](update-agora.sh).
See the [production logging runbook](OBSERVABILITY.md) for the Docker daemon's
CloudWatch permissions, rollout checks, incident queries and recommended alarms.
The `app` service is legacy Vue. SvelteKit publishes from `main` on Netlify.

**First deployment from V0118.2:** use the [coordinated cutover](../../services/api/database/flyway/COORDINATED_UPGRADE.md#first-production-cutover).
For subsequent compatible releases, see [manual releases](../../README.md#manual-releases).

## Validate the example

From `scripts/infra/` in a clean shell, use Docker Compose 2.23.1 or later:

```sh
docker compose --env-file compose.env.example -f docker-compose-production.yml config --quiet
```

[compose.env.example](compose.env.example) supplies synthetic inputs for this
check only. Shell variables override the file. `config --quiet` validates the
Compose model without starting services or printing credentials. It does not
test database connectivity, mounted files, cloud permissions or readiness.
On the host, run `docker compose -f docker-compose-production.yml config --quiet`
with the deployment's own protected settings.

## Match the host to the release

| Setting | What to verify |
|---|---|
| Images | Use reviewed images from the same release. The API, invitation sender and Gathering → Mapping worker share `API_IMAGE_TAG`. Check literal tags in the host file too. |
| `CONNECTION_STRING` | Point the API and worker writer settings at the same PostgreSQL primary. Use UTC sessions. PostgreSQL and Valkey run outside this stack. |
| `CONNECTION_STRING_READ` | Optional replica for eligible reads. Without it, reads use the primary. The example supplies the writer URL to prefixed worker settings that reject empty URLs. |
| `QUEUE_VALKEY_URL` | Use the same queue instance for the API, queue consumers and the Email Updates worker. The latter uses recent visits when deciding which unlisted activity links a subscriber may see. |
| Storage | Use separate private buckets for [exports](../../services/export-worker/README.md), [documents and managed images](../../services/api/README.md). Apply export expiry to both `exports/conversations/native/` and `exports/conversations/v2/`, including noncurrent versions. |
| Web origins | Match both sites' API origin, signing audience, CORS and Turnstile settings. Check the invitation acceptance origin and the [email link and proxy requirements](../../services/api/database/flyway/COORDINATED_UPGRADE.md#coexistence-deployment). |
| Delivery | Keep the API and Email Updates worker's enabled flag, kill switch, link origins and SES configuration set aligned. Verify the invitation sender's role, control directory, separate SES configuration set and SNS topic. |

Supply real credentials, signing material, provider settings, logging destinations
and mounted files through the protected deployment configuration. The example
uses YAML anchors for shared values; changing a shell variable only affects
fields that reference it. Preserve existing authentication peppers.

Set `GATHERING_TO_POLIS_ENABLED=false` on `organization-invitation-email-worker`.
It loads the API configuration, whose default enables generation and requires
Turnstile in production. The sender does not handle generation requests.
Configure the API's [generation switch](WORKERS.md#gathering--mapping) independently.

## Worker capacity and maintenance

Size each worker against measurements on representative data. The
[math updater](../../services/math-updater/README.md) runs opinion-group analysis
directly. Tune `MATH_UPDATER_MAX_COMPUTE_CONCURRENCY`,
`MATH_UPDATER_DB_CLAIM_BATCH_SIZE` and `MATH_UPDATER_DB_WRITE_BATCH_SIZE`
against CPU, memory, queue delay and database load. Budget connections across
all API and worker instances, including readers.

Follow the [worker rollout guide](WORKERS.md) for image builds, feature
switches and manual jobs. Deletion and managed-image cleanup use a separate
Compose project. Updating the job image does not authorize running it.
