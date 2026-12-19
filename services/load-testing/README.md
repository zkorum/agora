# Load testing

Run these commands from the repository root. Use synthetic data only.

## Disposable workshop

Each run starts a fresh PostgreSQL database, Valkey, Fastify and the numerical
workers. Participants send signed HTTP requests. External providers are
simulated; project documents and exports are disabled.

Use Node from `.nvmrc` and pnpm. Install dependencies and generate code for
`app`, `api` and `load-testing`. Set up the workers’ editable environments.
Run `pnpm --dir services/api email:build` once. Install k6 with WebCrypto for
load runs. Start Podman (or set `ENGINE=docker`) with `postgres:16-alpine`,
`valkey/valkey:8-alpine` and `flyway/flyway:latest` already pulled.

```sh
make sim-empty                        # Open Svelte without fixtures
make sim                              # Explore a populated project
make sim-check PRESET=workshop FAULT=lost-reply
make sim-load PRESET=analysis PEOPLE=20 RATE=1 VUS=10
make sim-load METHOD=mapping PEOPLE=50 VUS=10 STEPS=6
```

Follow the printed links and OTP instructions for interactive runs. Use
`owner@example.org` for the owner. Ctrl+C stops the workshop. Checks and load
runs verify persisted results and worker progress, then stop automatically.

- `METHOD`: `mixed`, `mapping`, `gathering`, `pairwise`, `bws` or `qv`.
- `PEOPLE` sets participant count, `VUS` concurrency and `RATE` new participants
  per second (`0` for fixed concurrency). `STEPS` caps votes or comparisons.
- `PER_TURN=1` loads Discover each Mapping turn and repeats admission checks
  before subsequent votes or comparisons. `CLOSE_QV=1` waits for closed results.
- See [run options and presets](tools/simulation/run.ts) for other scenarios.

Check `summary.json` for k6 failures and dropped arrivals, and `outcomes.json`
for database counts in the printed private run directory.

## Profiling

```sh
make sim-load PRESET=analysis RATE=1 VUS=10 PER_TURN=1 REPORT_READS=10
```

`REPORT_READS` records idle, concurrent facilitator and repeated endpoint
measurements in `reads.json` using PostgreSQL statistics and cgroup v2 CPU
counters. Use 1–12 repetitions for mixed runs or 1–60 for one method.

To count browser requests with mocked HTTP and SSE, install Playwright Chromium
and run these from `services/app`:

```sh
PROFILE_READS=1 pnpm exec playwright test --config playwright.participant-project.config.ts -g 'profile reads' --reporter=list
PROFILE_READS=1 pnpm exec playwright test --config playwright.api.config.ts -g 'profile reads' --reporter=list
```

## Existing local fixtures

These k6 scenarios write to an **existing disposable local stack** and leave
data behind. Start the API, workers and local monitoring stack. Scenario 1
also needs the frontend and a guest Mapping activity. Scenario 2 needs an
open, unmoderated guest BWS activity with at least four items and no survey.

```sh
make load-test-scenario1 CONVERSATION_SLUG_IDS=slug1
make load-test-scenario2 CONVERSATION_SLUG_IDS=slug2 RANKING_STRATEGY=unanimous
```

`RANKING_STRATEGY` accepts `cohorts`, `unanimous`, `noisy`, `majority`,
`polarized` or `sparse`. Logs and summaries go to `.local/logs/latest/`.

For scoring freshness and ranking quality, run `make prepare-ranking-monitoring`
on the local primary and replica stack. Start the API and scoring worker in
separate terminals with tracing enabled, then run the performance target:

```sh
API_RANKING_PERFORMANCE_ENABLED=true make dev-api
SCORING_WORKER_PERFORMANCE_ENABLED=true make dev-scoring-worker
make load-test-scenario2-performance CONVERSATION_SLUG_IDS=slug2
```
