# Scoring worker

Computes community rankings from Best–Worst and pairwise comparisons
using [Solidago](https://solidago.tournesol.app/).

From `services/scoring-worker`, set `SCORING_WORKER_CONNECTION_STRING` in
`.env` to the PostgreSQL writer and start Valkey. See [configuration](src/scoring_worker/config.py)
for connection options.

```bash
uv sync --extra dev
make test
make lint
make typecheck
make -C ../.. dev-scoring-worker
```

For local GPU support, add `--extra gpu` to `uv sync`. To evaluate ranking
quality offline, run `uv run python scripts/evaluate_bws_quality.py --help`.

See [database upgrades](../api/database/flyway/README.md) and
[building and pushing images](../../README.md#building-worker-images).

## License

AGPL-3.0. See [COPYING](COPYING).
