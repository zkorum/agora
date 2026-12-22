# Credit voting worker

Updates participation counts and calculates quadratic voting results.

## Development

From `services/credit-voting-worker`, set `CREDIT_VOTING_WORKER_CONNECTION_STRING`
in `.env` to the PostgreSQL writer. See [configuration](src/credit_voting_worker/config.py).

```bash
uv sync --extra dev
uv run --extra dev pytest
uv run --extra dev ruff check .
uv run --extra dev basedpyright
make -C ../.. dev-credit-voting-worker
```

See [database upgrades](../api/database/flyway/README.md) and
[building and pushing images](../../README.md#building-worker-images).

## License

[AGPL-3.0-only](COPYING).
