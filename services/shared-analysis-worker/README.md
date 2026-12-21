# Shared analysis worker package

`agora-shared-analysis-worker` provides Python database models and helpers for
opinion-group analysis, survey publication, description generation and translation.

## Run and build

This library ships inside each worker image. Run or rebuild the worker that
uses the code you changed:

- [Math updater](../math-updater/README.md)
- [Scoring worker](../scoring-worker/README.md)
- [AI description retry worker](../ai-description-retry-worker/README.md)
- [Description translation retry worker](../description-translation-retry-worker/README.md)
- [Credit voting worker](../credit-voting-worker/README.md)

## Development

Use Python 3.13+ and `uv` 0.13.4+. From `services/shared-analysis-worker`:

```bash
uv sync --extra dev --frozen
uv run --extra dev pytest
uv run --extra dev ruff check
uv run --extra dev basedpyright
```

To include PostgreSQL tests, point `AGORA_TEST_POSTGRES_DSN` at a disposable
local database whose user can create schemas:

```bash
PGTZ=UTC AGORA_TEST_POSTGRES_DSN=postgresql://postgres@localhost:5432/postgres \
  uv run --extra dev pytest
```

After changing the shared TypeScript schema or constants, run
`make sync-python-artifacts` from the repository root. Do not edit
`src/agora_analysis_worker_shared/generated_*.py` directly.

## License

AGPL-3.0. See [COPYING](./COPYING).
