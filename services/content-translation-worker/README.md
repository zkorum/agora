# Content translation worker

Translates user content and saves the translations in PostgreSQL.

From `services/content-translation-worker`, set `CONTENT_TRANSLATION_WORKER_CONNECTION_STRING`
in `.env` to a local PostgreSQL writer. Simulation writes to the database
without calling Google.

```bash
uv sync --extra dev
make test
make lint
make typecheck
make -C ../.. dev-content-translation-worker-scenario SCENARIO=simulated-success
```

For Google Cloud Translation, configure the [provider and credentials](src/content_translation_worker/config.py).
Apply the [database migrations and backfills](../api/database/flyway/README.md)
before starting the [worker image](../../README.md#building-worker-images).
