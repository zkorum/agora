# Production worker rollout

The [production stack](docker-compose-production.yml) runs credit voting and
Gathering → Mapping by default. [Deletion jobs](docker-compose-deletion.yml)
use a separate Compose project and are never started by `update-agora.sh`.

## Release images

Build from the same reviewed checkout as the API, with current generated
models and shared copies. From the repository root, set `TAG` to the new
release identifier and build for the deployment architecture:

```sh
docker buildx build --platform linux/amd64 --pull --load -f services/credit-voting-worker/Dockerfile -t "quay.io/zkorum/agora-credit-voting-worker:${TAG:?}" .
docker buildx build --platform linux/amd64 --pull --load -t "quay.io/zkorum/agora-deletion-worker:${TAG:?}" services/deletion-worker
```

Publish reviewed images through the normal release process. The
[CI build](../../.github/workflows/worker-images.yml) does not publish them.
Gathering → Mapping uses the same [release API image](../../services/api/Dockerfile)
and `API_IMAGE_TAG` as the HTTP service. Use Docker Compose 2.23.1+.

Complete the [coordinated upgrade](../../services/api/database/flyway/COORDINATED_UPGRADE.md)
and replace incompatible writers before starting the new processes. Use UTC
database sessions. Supply real deployment settings through the protected
environment; the production example contains placeholders. Run the following
Compose commands from `scripts/infra/`. Use `config --quiet` to validate the
deployment inputs without printing credentials.

## Credit voting

Set `CREDIT_VOTING_WORKER_IMAGE_TAG` and the API's **writer** `CONNECTION_STRING`.
The container takes that URL as `CREDIT_VOTING_WORKER_CONNECTION_STRING`.
It polls PostgreSQL directly. Check that participant counts advance after a
save and that a closed calculation publishes in a staging activity before
rollout. See [credit voting](../../services/credit-voting-worker/README.md)
for reconciliation, lease and retry behavior.

## Gathering → Mapping

1. Production Compose starts `gathering-to-polis-worker` and enables API
   enqueue by default. To stage the rollout, set `GATHERING_TO_POLIS_ENABLED=false`
   during preparation. Stop old generators and review queued work: the
   worker can finish paid jobs even while new jobs and manual retries are disabled.
2. Provision the [shared AI allowance](../../services/api/README.md#shared-ai-allowance)
   after V0133. Verify production Turnstile (`gathering_to_mapping`), the provider-specific
   claim index and compatible draft writers. Grant the worker `bedrock:InvokeModel`
   for Mistral Large 3 (`AI_SUGGESTIONS_BEDROCK_REGION=us-east-1`) and Qwen3
   32B (`GATHERING_TO_POLIS_CHECK_REGION=eu-west-1`). Drain any jobs using
   older model IDs before changing regions.
   The API snapshots `AI_SUGGESTIONS_BEDROCK_MODEL_ID` and
   `GATHERING_TO_POLIS_CHECK_MODEL`. The worker sends selected responses
   from both **Everyone** and **Facilitators only** Gatherings to Bedrock.
3. Check worker startup, remove any temporary `false` override and recreate
   the API. Confirm suggestions reach a linked draft in staging. To roll
   back, disable enqueue first and drain queued work with compatible readers.
   See [generation and cost limits](../../services/api/README.md#gathering--mapping-seed-suggestions).

## Manual maintenance

Set `DELETION_WORKER_IMAGE_TAG` and a job-specific `DELETION_WORKER_CONNECTION_STRING`
pointing at the primary. `run` activates the targeted profile; no job is
selected by default. Check the [exit codes and eligibility rules](../../services/deletion-worker/README.md)
before interpreting a nonzero result.

```sh
docker compose -f docker-compose-deletion.yml run --rm deletion-worker accounts
docker compose -f docker-compose-deletion.yml run --rm deletion-worker survey-choices
```

`accounts` only checks the oldest accepted deletion and can use a read-only
role. Permanent account purge remains disabled. `survey-choices` checks
eligibility without writing but requires permission to lock conversation and
capture rows. Only after reviewing the result and authorizing a sweep, run
`survey-choices --apply` in place of `survey-choices` with the appropriate
writer role. It can resume an entire unfinished sweep.

**Managed-image cleanup has no dry run.** The command `managed-images --apply`
in place of `survey-choices` first applies **private abuse-report retention**,
then reclaims up to 100 images. Before authorizing either effect, verify the
[full coordinated upgrade](../../services/api/database/flyway/COORDINATED_UPGRADE.md#first-production-cutover),
holds, retention and restore procedures.
Match the API's `MANAGED_MEDIA_S3_BUCKET` and `MANAGED_MEDIA_S3_REGION`. Use
a workload role limited to `s3:DeleteObject` on `managed-images/*` in that
bucket. A storage failure can occur after report retention commits. Investigate
before retrying. Do not schedule these jobs or include them in stack startup.
