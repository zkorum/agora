# Math updater

Computes opinion groups for Mapping activities and optionally generates
and translates group descriptions.

From `services/math-updater`, copy [env.example](env.example) to `.env`
and configure the PostgreSQL writer and Valkey. To run locally with simulated
providers and check the worker:

```bash
uv sync --extra dev
make test
make lint
make typecheck
make -C ../.. dev-math-updater-scenario SCENARIO=simulated-success
```

See [database upgrades](../api/database/flyway/README.md) and
[building and pushing images](../../README.md#building-worker-images).

## License

AGPL-3.0. See [COPYING](COPYING). Contributions must comply with the
[Fiduciary Licensing Agreement](https://cla-assistant.io/zkorum/zkorum).
