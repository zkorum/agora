# Description translation retry worker

Translates opinion-group labels and summaries into requested languages and
retries failed translations. The [math updater](../math-updater/README.md)
handles the initial translations.

## Run locally

Use Python 3.13+ and `uv` 0.13.4+. Copy [env.example](./env.example) to `.env`
in this directory and set `DESCRIPTION_TRANSLATION_RETRY_WORKER_CONNECTION_STRING`
to the API's migrated local PostgreSQL database.

From the repository root, run with a simulated provider and leave Google
credentials unset:

```bash
make dev-description-translation-retry-worker-scenario SCENARIO=simulated-success
```

For real translations, configure AWS credentials and run
`make dev-description-translation-retry-worker` from the repository root.
Bedrock is enabled by default and may incur charges. Google Cloud Translation
is optional.

## Check and build

From `services/description-translation-retry-worker`:

```bash
uv run --extra dev pytest
make lint
make typecheck
make image-buildx TAG=YOUR_TAG
make image-push TAG=YOUR_TAG
```

See [shared package tests](../shared-analysis-worker/README.md#development)
and [worker image builds](../../README.md#building-worker-images).
