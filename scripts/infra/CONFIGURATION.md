# Compose deployment

## Host directory

Keep [Compose](docker-compose-production.yml) and [the release helper](update-agora.sh)
from the same revision in a stable directory outside the checkout. Preserve the
Compose project name, mounted files, credentials and signing keys across releases.
Keep `.env` private (`0600`). PostgreSQL and Valkey run separately.

[compose.env.example](compose.env.example) contains synthetic values for validation
only. From `scripts/infra` with Docker Compose 2.23.1 or later:

```sh
docker compose --env-file compose.env.example -f docker-compose-production.yml config --quiet
```

For a new deployment, generate separate invitation suppression and organization
deletion keys with `openssl rand -hex 32`. See [storage](../../services/api/STORAGE.md),
[invitation delivery](../../services/api/ORGANIZATION_INVITATION_DELIVERY.md)
and [logging](OBSERVABILITY.md) for external setup.

## Production Nginx

The checked-in [virtual host](vhosts/nginx.conf) is for staging. Preserve
production certificates and renewal jobs. Forward `/api/` without redirects,
disable buffering for `/api/v1/realtime/stream` and allow [document uploads](../../services/api/STORAGE.md#project-document-storage).
Overwrite untrusted forwarding headers and exclude token-bearing links from
access logs. Run `docker exec agora_nginx nginx -t` before reloading.

## Manual releases

The `app` container serves Vue. For SvelteKit, save the private Netlify `main`
build hook in `~/.config/agora/netlify-hook` (`0600`) for the release user.
Keep Netlify builds and auto publishing enabled.

For compatible releases, run `./update-agora.sh` in the host directory.
`backend` updates the full Compose stack, including Vue. `frontend` triggers
only SvelteKit. Check Netlify **Deploys** before retrying a failed hook.

## Image versions

Set `RELEASE_TAG` in `.env` initially. The helper saves overrides in
`image-tags.env`; load it after `.env` when running Compose directly.
Update the API, invitation sender and Gathering → Mapping worker together
when their shared image changes incompatibly.

```sh
./update-agora.sh set all v2.0.0
./update-agora.sh check
./update-agora.sh pull
```

Complete [database upgrades](../../services/api/database/flyway/README.md)
before applying images. Follow the [V0136 upgrade restart order](../../services/api/database/flyway/README.md#upgrade-from-v0136)
by running `./update-agora.sh apply NAME ...`
separately for each stage; omitting names starts the entire Compose stack.
At the client stage, apply `app` for Vue and run `./update-agora.sh frontend`
for SvelteKit after confirming Netlify `main` matches the images.
[Deletion jobs](../../services/deletion-worker/README.md) deploy separately.

Before switching Gathering → Mapping to Amazon Ergo, verify worker access
to the [US inference profile and its destination Regions](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html).
Remove previous Mapping model and region overrides to use the
[defaults](../../services/api/env.example). The API saves model IDs when
queuing work. Update the worker before the API and retain access to previous
models until queued jobs finish.

Disabling Gathering → Mapping in the API stops new jobs. Queued work can
still incur charges. Drain it before rollback or stop `gathering-to-polis-worker`
to pause processing.
