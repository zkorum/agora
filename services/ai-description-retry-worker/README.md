# AI description retry worker

Generates missing English labels and summaries for opinion groups and retries
failed requests. The [math updater](../math-updater/README.md) handles the
initial generation.

## Run locally

Use Python 3.13+ and `uv` 0.13.4+. Copy [env.example](./env.example) to `.env`
in this directory and set `AI_DESCRIPTION_RETRY_WORKER_CONNECTION_STRING` to
the API's migrated local PostgreSQL database.

From the repository root, run with a simulated provider:

```bash
make dev-ai-description-retry-worker-scenario SCENARIO=simulated-success
```

For real generation, configure AWS credentials and run
`make dev-ai-description-retry-worker` from the repository root. Bedrock is
enabled by default and may incur charges.

## Check and build

From `services/ai-description-retry-worker`:

```bash
make test
make lint
make typecheck
make image-buildx TAG=YOUR_TAG
make image-push TAG=YOUR_TAG
```

See [shared package tests](../shared-analysis-worker/README.md#development)
and [worker image builds](../../README.md#building-worker-images).

## Inspect or repair descriptions

From this directory, inspect one conversation without writing to the database:

```bash
uv run python -m ai_description_retry_worker.repair --conversation SLUG
```

Inspection may call Google language detection if configured. Add `--apply`
to write corrections using the real provider. Use `--help` for batch options.
