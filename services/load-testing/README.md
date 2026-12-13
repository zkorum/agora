# Agora participation simulation and load testing

## Disposable workshop

From the repository root, use one of these commands. Each invocation owns a
fresh PostgreSQL database and Valkey container, applies Flyway, and starts
Fastify, math-updater, scoring and credit voting locally. The workers run
their normal numerical algorithms. With `DESCRIPTIONS` enabled, install the
editable environments for both `ai-description-retry-worker` and
`description-translation-retry-worker` too. They process later requests for
group descriptions and translations after math-updater's first pass.
Content translation and Email Updates are
opt-in. There is no database URL, remote target or shared-stack cleanup option.
Run on your machine or inside a [private staging sandbox](#private-staging-sandbox).
The launcher rejects staging and production `NODE_ENV` values.

```sh
make sim-empty                            # Svelte + Fastify, no fixtures
make sim                                  # inspect a populated workshop
make sim PRESET=moderation PAUSE=1         # watch a submission and Move
make sim-check PRESET=workshop FAULT=lost-reply CLOSE_QV=true
make sim-check PRESET=analysis TRANSLATION=success DESCRIPTIONS=retryable_error_then_success
make sim-check METHOD=gathering GENERATION=retry-then-success EMAIL_UPDATES=success
make sim-check PRESET=workshop PEOPLE=2 EMAIL_UPDATES=retryable_rejected_then_success
make sim-check METHOD=qv ACCOUNTS=phone TURNSTILE=reject-then-success
make sim-check METHOD=gathering ACCOUNTS=phone TURNSTILE=success GENERATION=success
make sim-load PRESET=analysis VUS=8 RATE=2
make sim-load METHOD=mapping PEOPLE=50 VUS=5 STEPS=6
make sim-load METHOD=qv PEOPLE=20 VUS=10 RATE=2 CLOSE_QV=true
make sim-load PROJECTS=2 PEOPLE=10 SCOPE=all ACCOUNTS=true
```

Use the service development prerequisites: Node 26, pnpm, installed dependencies
and generated code in `app`, `api` and `load-testing`, a built API email renderer
(`pnpm --dir services/api email:build`), and the workers' editable `.venv`s.
For Email Updates install its worker dependencies and run
`pnpm --dir services/conversation-email-update-worker email:build` too.
Load runs also need k6 with WebCrypto. Start local Podman (or set `ENGINE=docker`)
with `docker.io/library/postgres:16-alpine`, `docker.io/valkey/valkey:8-alpine`
and `docker.io/flyway/flyway:latest` available locally. Images are never pulled
automatically. Flyway applies the repository scripts to the new container only.

**Interactive use.** Follow the printed Svelte links. For a fresh registration,
use `fresh@example.org` or `+12025550123` in the normal sign-in dialog. For an
existing account use `owner@example.org` (then `owner2@example.org`, etc.) or
`river0@example.org` with `ACCOUNTS=true` or `+12025550100` with `ACCOUNTS=phone`.
Workshop OTP requests accept only `@example.org` and `+12025550100` through
`+12025550199`. Read the current OTP with the
printed command, substituting the exact lowercase email or E.164 number.
The CLI consumes the private delivery file; normal cooldowns and expiration
apply. Use independent browser profiles to exercise separate devices.
Ctrl+C stops the foreground stack. Checks and load tests stop automatically.

**Configuration.** `PRESET=showcase` defaults to one project, all five
activities, one required project survey, five guests and three steps.
`workshop` links Mapping statements to QV, uses accounts and six steps;
`analysis` uses 20 people and ten steps. It checks Mapping and comparison
reports for the selected methods and closes QV when present. Gathering is
verified through persisted responses. For example, `PRESET=analysis METHOD=mapping`
requires a successful opinion-group result without creating a QV activity.
`multi-project` visits two projects in
each of two organizations; `moderation` adds a participant statement and
verifies a facilitator decision. Explicit options override the preset.

| Option | Meaning |
|---|---|
| `METHOD` | `mixed`, `mapping`, `gathering`, `pairwise`, `bws` or `qv` |
| `PEOPLE`, `SEED` | Distinct devices and reproducible preferences. Keys, IDs, timings and server task order are live. |
| `PROJECTS`, `ORGANIZATIONS` | Projects per independently provisioned owner, and number of owners |
| `SCOPE` | `one` concentrates everyone on the first project; `spread` distributes participants round-robin; `all` reuses each identity across every project |
| `ACCOUNTS`, `SURVEY` | `false` (guest), `true` (email) or `phone` (up to 100 reserved US numbers). `SURVEY=false` omits the required project question. |
| `STEPS`, `PAUSE` | Up to ten Mapping statements and up to 30 comparisons per activity; seconds to think before activities and between comparisons |
| `RANKING_STRATEGY` | Reuse the Solidago voter: `cohorts` (default), `polarized`, `unanimous`, `majority`, `noisy` or `sparse`. Preferences follow the same wording across task shuffles. |
| `LINKED`, `MODERATE`, `CLOSE_QV` | Use a real linked QV draft, exercise Mapping moderation outside k6, or close and wait for QV results |
| `TRANSLATION`, `DESCRIPTIONS` | `off`, `success`, `retryable_error_then_success`, `retryable_error`, `non_retryable_error`. Translation defaults off; enabling it configures French and provisions dynamic translation. Descriptions default to simulated success when requested. |
| `DETECTION` | `off` (local detection only), `success` (English) or `error` for the Google fallback when translation is enabled. |
| `TURNSTILE` | `off`, `success` or `reject-then-success` for phone provisioning in checks and load runs. The latter requires a 403 for a wrong-action token before requesting the OTP. With `GENERATION`, the facilitator also answers the Mapping challenge after HTTP 428. |
| `EMAIL_UPDATES` | `off`, `success`, `retryable_rejected`, `retryable_rejected_then_success`, `permanent_rejected` or `unknown`. Enables simulated SES/SNS, email-verified participation and consent. Interactive runs leave sending to the facilitator. |
| `GENERATION` | `success`, `empty`, `slow`, `retry-then-success`, `unknown-outcome`, `always-retry`, `invalid-output`, `truncated` or `permanent-failure`. Explicit selection exercises a linked Mapping draft from the first project's Gathering responses after traffic. Interactive runs also support manual generation (default success). |
| `FAULT=lost-reply` | Deliberately discard method submission responses and verify outcomes through participant reads. No submission replay. |
| `VUS`, `RATE` | k6 concurrency and participant starts per second. Zero rate uses bounded shared iterations; a positive rate schedules new arrivals independently of completion. Set `PEOPLE > RATE` to allow a full second of arrivals. |

Interactive media uploads use the AWS SDK against a loopback, memory-only
image store (128 MiB per run). Project documents and exports are disabled.
The local Reacher endpoint recognizes `unreachable@example.org`,
`disposable@example.org` and `outage@example.org` for negative paths.
Email and SMS codes go to the run's private inbox. The API still issues,
throttles and verifies them. No cloud credentials are needed.

With `EMAIL_UPDATES` enabled, `sim-check` and `sim-load` prepare an update for
the first activity in the first project **after participation**. The owner
checks the audience estimate and sends a test. Only `retryable_rejected_then_success`
requests a second test after a confirmed rejection. Failed or ambiguous tests
stop there. On acceptance the owner sends once. The runner checks completion,
distinct participant deliveries and owner copies, then submits one simulated
SNS delivery receipt twice and verifies deduplication and worker processing.
The receipt uses the existing simulator directly, without granting site admin
rights to the facilitator. It does not exercise AWS signature verification.

**What passes.** Provisioning and key generation run before k6. Each iteration
uses an independent RSA device, signs real HTTP calls, reads the project,
honors onboarding and confirms each method. A Mapping confirmation measures
a batch including polling, not individual vote latency. k6 rejects missed
arrivals, missing participants and failed requests. After traffic stops the
runner compares PostgreSQL counts and waits for analysis/scoring generations;
QV closure checks the published participant count and net units separately.
Small Mapping runs may legitimately report `insufficient_data`; the `analysis`
preset also reads facilitator reports for each visited project after traffic.
It checks Mapping counts, the number and combined size of returned groups,
labels and summaries in success scenarios, and scored comparison reports
against the number of confirmed answers. A collapsed grouping can fail the
check even when the worker marked the generation successful. Explicit AI
failure scenarios require a matching provider event; retry-then-success must
recover the same lineage. `GENERATION=truncated` needs at least two people
visiting the first project.

Ordinary content translation and AI descriptions have separate settings.
For example, `TRANSLATION=success` adds French to the English project.
Open the printed Mapping URL with `/fr` before `/conversation` to see prepared
French labels, or `/de` to exercise on-demand group translation. The simulated
providers mark the output with its locale; they do not assess language quality.
See [measuring participation](PERFORMANCE.md#measuring-participation).
These small local runs
are correctness checks, not a capacity claim. Start small and compare
identical configurations while watching the generator as well as the API.

The private run directory contains `settings.json`, `plan.json`, per-service
logs, `outcomes.json` and, when applicable, `summary.json` (k6), `qv.json`,
`email.json` and `generation.json`. A failed k6 threshold still produces database outcomes. Device keys
and captured OTPs are removed on normal shutdown. If the launcher was killed
abruptly, inspect the `agora.simulation` container label against the run's
instance ID before removing that run's containers and private directory.

## Private staging sandbox

Use a dedicated, access-restricted machine with the prerequisites above, a
development checkout, a local container engine and no shared service credentials
or production network access. The sandbox runs the source stack on that machine.
It does not connect to a deployed staging API or require public listeners.

1. SSH to the sandbox and run `make sim PRESET=workshop` or `make sim-empty`
   in the foreground from the repository root.
2. In a second terminal on your workstation run the printed `ssh -N` command,
   replacing `<sandbox-host>` with the same SSH destination. It forwards only
   the Svelte and Fastify loopback ports. Both port numbers must match on the
   two machines for CORS and signed requests. Restart the workshop if a local
   port is busy.
3. Open the printed `127.0.0.1` link locally. Read the OTP in a separate
   interactive SSH shell on the sandbox as the user running the workshop.
4. Stop the workshop and tunnel with Ctrl+C. The runner also handles `SIGHUP`
   when its terminal disconnects. Check the run label after abrupt termination.

Run `make sim-check` and `make sim-load` **on** the sandbox for the same
isolated datasets without tunneling. Their HTTP timings exclude SSH.

## Monitoring Setup

The older focused benchmarks below target an existing **local** installation.
Their Docker monitoring setup uses Grafana, Prometheus and postgres-exporter.

---

## Local Docker Setup (Development)

### 1. Start Monitoring Stack

```bash
cd services/api
docker-compose up -d
```

This starts:

- **PostgreSQL** (port 5432) - Your local database
- **postgres-exporter** (port 9187) - Exports PostgreSQL metrics to Prometheus
- **Prometheus** (port 9090) - Collects metrics from k6 and PostgreSQL
- **Grafana** (port 3000) - Real-time dashboards
- **pgAdmin** (port 5050) - Database management UI

### 2. Access Grafana

Open <http://localhost:3000>

- Username: `admin`
- Password: `admin`

Pre-installed dashboards:

- **PostgreSQL Database** - Database performance metrics
- **k6 Prometheus** - Load test metrics

### 3. Enable pg_stat_statements Extension

First time only:

```bash
psql -h localhost -U postgres -d agora -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements;"
```

Password: see ../api/docker-compose.yml

### 4. Run Load Tests (Local)

#### Scenario 1: Conversation Voting

```bash
cd services/load-testing
pnpm install
./scripts/run-scenario1-with-monitoring.sh <CONVERSATION_SLUG_IDS>
```

Example:

```bash
./scripts/run-scenario1-with-monitoring.sh abc123xyz,def456uvw
```

The script wraps k6 with the root dev log runner. Outputs are written to:

- `.local/logs/latest/load-testing.log` for the full k6 console output.
- `.local/logs/latest/load-testing.events.jsonl` for semantic events such as user setup, opinion creation, votes, page fetches, and teardown failures.
- `.local/logs/latest/load-testing.summary.json` for the k6 summary export.

Search semantic events directly with `rg`, for example `rg '"outcome":"failure"' .local/logs/latest/load-testing.events.jsonl`.

#### Scenario 2: Solidago Ranking

For performance investigations, use the [performance workflow](PERFORMANCE.md). It adds phase timings, native/container resource samples, primary/replica query-statistics deltas, scoring freshness checks, ranking evaluation, and a run-scoped report to the existing durable logging system.

Use **disposable environments only**. Guest users and comparison history remain in the database; only load-generator keys are cleared after each participant. It requires distinct ranking fixtures, not the voting fixtures used by Scenario 1. Neither runner launches the other scenario. The former `test:all` command is now named `test:conversation-voting:build`; use `test:solidago-ranking:build` to build and run ranking load instead.

Precreate each conversation in the UI with:

- Conversation type `ranking`, `rankingMode: "bws"`, and `participationMode: "guest"`.
- At least 4 active ranking items.
- No required survey.
- Open participation and no moderation restrictions (open/unmoderated).

Start the API and scoring worker against the same disposable environment, for example with root `make dev-api` and `make dev-scoring-worker`. Setup validates the fixtures before participant load starts; the scenario does not create them. Keep fixture items and participation settings unchanged during the run.

From the repository root, a small single-conversation run with monitoring:

```bash
RANKING_USERS_PER_CONVERSATION=10 \
RANKING_VUS_PER_CONVERSATION=2 \
RANKING_COMPARISONS_PER_USER=3 \
make load-test-scenario2 CONVERSATION_SLUG_IDS=slug1
```

Three conversations with 100 users and 10 VUs **each** means 300 participants and 30 VUs total:

```bash
RANKING_USERS_PER_CONVERSATION=100 \
RANKING_VUS_PER_CONVERSATION=10 \
make load-test-scenario2 CONVERSATION_SLUG_IDS=slug1,slug2,slug3
```

The root target accepts the same `conversations=slug1,slug2` alias as Scenario 1; `CONVERSATION_SLUG_IDS` takes precedence. The monitoring wrapper builds first and can also be invoked from `services/load-testing` with `bash scripts/run-scenario2-with-monitoring.sh slug1,slug2`. It sends Prometheus remote-write metrics to `http://localhost:9090/api/v1/write` by default; set `K6_PROMETHEUS_RW_SERVER_URL` to override that endpoint.

Without Prometheus, from `services/load-testing`:

```bash
pnpm build
CONVERSATION_SLUG_IDS=slug1 pnpm test:solidago-ranking
```

Both Scenario 2 runners use the durable logger with service name `load-testing-solidago`. Outputs are relative to the repository root:

- `.local/logs/latest/load-testing-solidago.log` for k6 console output.
- `.local/logs/latest/load-testing-solidago.events.jsonl` for semantic events.
- `.local/logs/latest/load-testing-solidago.summary.json` for the k6 summary export.

Logs and metrics are tagged by conversation, so inspect individual conversations rather than only aggregate throughput. To follow scoring progress, inspect `.local/logs/latest/scoring-worker.log` (captured by `make dev-scoring-worker`).

Inspect failures and actual completed workloads without relying on terminal scrollback:

```bash
rg '"outcome":"failure"' .local/logs/latest/load-testing-solidago.events.jsonl
rg '"action":"user_completed"' .local/logs/latest/load-testing-solidago.events.jsonl
rg '"action":"results_observed"' .local/logs/latest/load-testing-solidago.events.jsonl
```

The configuration event records the target API, conversation list, per-conversation budgets/deadline, and total users/VUs. `comparison_saved` records accepted history growth and request timing; `user_completed` records the actual comparison count and `ranking_complete` or `comparison_budget` stop reason. `results_observed` records scored-item and participant counts before load, after each participant, and after cooldown, always with `scoringFreshnessVerified: false`. Request failures record status/transport codes, schema issue paths, or enumerated participation rejection reasons, not raw response bodies, credentials, or UCAN tokens. Inspect the preceding request failure when a terminal `user_failed` event reports a request failure.

Custom k6 metrics are `ranking_request_success`, `ranking_request_duration` (milliseconds), `ranking_users_completed`, `ranking_user_success`, `ranking_comparisons_saved` (new comparisons, not cumulative rewritten rows), and `ranking_history_length`. Request metrics include `conversation`, `operation`, and `phase` tags; other metrics include `conversation`. Thresholds require all configured users to finish in every conversation, over 95% request/user success, save p95 below 5 seconds both globally and per conversation, and HTTP failures below 5%. Interrupted or failed participant flows fail the completion threshold rather than silently reporting a smaller successful workload.

### 5. Monitor Real-Time (Local)

While tests are running, view Grafana dashboards at <http://localhost:3000>:

**PostgreSQL Dashboard shows:**

- Active connections and states
- Query performance (slow queries, execution times)
- Lock contention and blocking queries
- Transaction throughput and rollback rates
- Cache hit ratios
- Table statistics (inserts, updates, dead tuples)

**k6 Dashboard shows:**

- Virtual users (VUs) over time
- Request rate (requests/sec)
- Response times (p50, p95, p99)
- Error rates
- Custom metrics (opinions created, votes cast, success rates)

### 6. View PostgreSQL Logs (Local)

```bash
# View logs in real-time
docker exec -it postgres_container tail -f /data/postgres/log/postgresql-*.log

# Search for slow queries
docker exec -it postgres_container grep "duration:" /data/postgres/log/postgresql-*.log | tail -20

# Search for lock waits
docker exec -it postgres_container grep "lock wait" /data/postgres/log/postgresql-*.log

# Search for deadlocks
docker exec -it postgres_container grep "deadlock" /data/postgres/log/postgresql-*.log
```

---

## Test Scenarios

### Scenario 1: Conversation Voting Load

Tests voting load on one or more conversations:

- Configurable opinion creators and additional voters
- Initial opinions distributed across all configured conversations
- Each user votes on 50-100% of fetched opinions
- Users occasionally create new opinions while voting
- Page fetches are mixed in to simulate realistic browsing behavior
- Requires conversations with `participationMode: "guest"`. The scenario generates fresh guest identities and does not perform account registration, email verification, or strong verification.

Setup captures survey presence from conversation metadata. Guests skip form requests for conversations without surveys, avoiding expected "Survey not found" 404s in `http_req_failed`; existing surveys are still completed separately by each guest. Skips without requests do not contribute latency samples. Keep survey configuration unchanged during the run. Unexpected HTTP errors, including a form disappearing after setup, remain failures.

Page requests fetch HTML only. k6/http does not execute browser JavaScript.
SvelteKit can make server-side API reads while rendering a conversation, in
addition to the scenario's own API requests. The legacy Vue shell does not.

**What it tests:**

- Row-level locking on hot conversations
- Opinion table insert performance
- Vote table insert performance
- Multiple-conversation voting throughput
- Transaction throughput limits

### Scenario 2: Solidago Ranking Load

`src/scenario2-solidago-ranking.ts` builds to its own CommonJS entry, `dist/scenario2-solidago-ranking.cjs`. Each conversation gets an independent, concurrent k6 `shared-iterations` pool. Users and VUs are configured **per conversation**, not divided across the supplied slugs. Each iteration creates a fresh guest identity, even when the same VU runs multiple iterations.

Participants fetch active items and use deterministic preferences across four groups to choose best/worst items from server-provided candidate sets. They reuse the frontend's shared MaxDiff engine and save the whole comparison history, including final ranking/completion state in the final comparison's save. There is no extra completion write. `RANKING_COMPARISONS_PER_USER` is a maximum per participant: users stop earlier once the engine has resolved all pairs. Four-item fixtures can finish in just two comparisons; use more items (for example, 20-50) to sustain longer sessions. Budget-limited sessions remain incomplete but still trigger scoring. Terminal events record the stop reason and actual comparison count.

API success means the comparison history was accepted, **not that the scoring worker published updated results**. After the participant load ends, cooldown only waits and then reads results. It cannot prove the worker caught up, and existing results on previously used fixtures do not prove freshness for this run.

After load stops, monitor `.local/logs/latest/scoring-worker.log` and compare `ranking_conversation_config.scoring_input_revision` with `processed_scoring_input_revision` for each tested conversation. A lagging processed revision means there is still unprocessed scoring input; wait for it to catch up before interpreting results as current. Ensure other writers have stopped too when making this comparison.

The scoring worker consumes the Valkey dirty set lightest-first. Dirty-set entries deduplicate repeated updates for a single conversation, so a hot single-conversation run does not imply one queued scoring job per API save. Multiple conversations exercise scheduling across independent dirty entries; API throughput and worker publication throughput are different measurements.

## Configuration

### Scenario 1 Parameters

Set environment variables when invoking the runner:

- `API_BASE_URL` (default: `http://127.0.0.1:8084`)
- `FRONTEND_BASE_URL` (default: `http://localhost:5173` for SvelteKit); conversation pages use `/conversation/:slug`. For Vue, pass `FRONTEND=vue` to the root `make load-test-scenario1` target or set `FRONTEND_BASE_URL=http://localhost:3200` directly.
- `OPINION_CREATOR_COUNT` / `ADDITIONAL_VOTERS` (default: 50/50)
- `LOAD_TEST_VUS` (default: the smaller of total users and 100)
- `VOTING_PATTERN` (`random` by default; use `clustered` for Opinion Group testing)
- `VOTING_CLUSTER_COUNT` / `VOTING_NOISE_RATE` / `VOTING_OUTLIER_RATE` (default: 4/0.08/0.05). Clustered users share deterministic preferences within each synthetic group. Different groups have independently mixed preferences; the analysis still selects its own displayed group count.
- `CLUSTERABLE_VOTE_TARGET_PER_CONVERSATION` (default: 7); prioritizes this many votes in each participant's assigned conversation, subject to available statements.
- `AUTO_FILL_SURVEY` (default: `true`)
- `INTERMITTENT_OPINION_CREATION_PROBABILITY` (default: 0.1)
- `MAIN_PAGE_FETCH_PROBABILITY` / `CONVERSATION_PAGE_FETCH_PROBABILITY`
- `INITIAL_CONVERSATION_PAGE_FETCH_PROBABILITY` to override the initial frontend page-load probability. If omitted, an explicit `CONVERSATION_PAGE_FETCH_PROBABILITY` value is reused; otherwise the initial page load defaults to always on.

Adjust `SLEEP_BETWEEN_ACTIONS` and retry constants in the scenario file.

### Scenario 2 Parameters

Set these environment variables when invoking either Scenario 2 runner:

| Variable                         | Default                    | Meaning                                                               |
| -------------------------------- | -------------------------- | --------------------------------------------------------------------- |
| `CONVERSATION_SLUG_IDS`          | Required                   | One ranking conversation slug or a comma-separated list.              |
| `RANKING_USERS_PER_CONVERSATION` | `100`                      | Fresh guest participant iterations per conversation.                  |
| `RANKING_VUS_PER_CONVERSATION`   | `10`                       | Concurrent VUs in each conversation's independent pool.               |
| `RANKING_COMPARISONS_PER_USER`   | `20`                       | Maximum comparisons per guest; natural completion can stop earlier.   |
| `RANKING_THINK_TIME_SECONDS`     | `0.5`                      | Think time between participant actions.                               |
| `RANKING_COOLDOWN_SECONDS`       | `30`                       | Wait before reading final results, not a worker freshness guarantee.  |
| `RANKING_MAX_DURATION_SECONDS`   | `1800`                     | Deadline per conversation pool; increase for larger/slower workloads. |
| `API_BASE_URL`                   | `http://127.0.0.1:8084`    | Existing local API default.                                           |
| `BACKEND_DID`                    | `did:web:localhost%3A8084` | Must be explicitly set when overriding the API origin.                |

`API_BASE_URL` and `FRONTEND_BASE_URL` must be loopback HTTP(S) origins with an explicit port and no credentials, path, query, or fragment. Set `BACKEND_DID` to the actual backend audience. Requests do not follow redirects.

### Local Verification

From `services/load-testing`, these commands verify the bundles, voting-pattern regression tests, lint, and types without running a load test. Unit tests use Node.js 22.6+ with built-in TypeScript stripping:

```bash
pnpm build
pnpm test:unit
pnpm lint
pnpm exec tsc --noEmit
```

Building emits both separate scenario bundles but executes neither. Choose the runner matching your fixture type explicitly.

### Monitoring Configuration (Local Only)

Edit `services/api/postgresql-monitoring.conf` to adjust:

- `log_min_duration_statement` - Log queries slower than this (default: 1000ms)
- `pg_stat_statements.max` - Max distinct queries tracked (default: 10000)

## Troubleshooting (Local)

### Grafana shows no data

1. Check Prometheus is scraping metrics:
    - Open <http://localhost:9090>
    - Go to Status → Targets
    - Verify `postgresql` target is UP

2. Check postgres-exporter is running:

    ```bash
    docker logs postgres_exporter
    curl http://localhost:9187/metrics
    ```

### k6 metrics not appearing in Grafana

1. Verify k6 is sending to Prometheus:
    - Check k6 output shows "experimental-prometheus-rw" output
    - Verify `K6_PROMETHEUS_RW_SERVER_URL` is set correctly

2. Check Prometheus remote write is enabled:

    ```bash
    docker logs prometheus | grep "remote-write"
    ```

### pg_stat_statements not working

```bash
# Check extension is loaded
psql -h localhost -U postgres -d agora -c "SHOW shared_preload_libraries;"
# Should output: pg_stat_statements

# Check extension is created
psql -h localhost -U postgres -d agora -c "SELECT COUNT(*) FROM pg_stat_statements;"
# Should return a number (not an error)
```

## Clean Up (Local)

```bash
# Stop all containers
cd services/api
docker-compose down

# Remove volumes (deletes all data)
docker-compose down -v
```

## Architecture (Local Setup)

```
┌─────────┐
│   k6    │ ──── Prometheus Remote Write ───┐
└─────────┘                                  │
                                             ▼
┌────────────┐                        ┌────────────┐
│ PostgreSQL │ ───── queries ────────▶│ postgres-  │
│  (Docker)  │                         │ exporter   │
└────────────┘                        └────────────┘
                                             │
                                             │ scrape metrics
                                             ▼
                                      ┌────────────┐
                                      │ Prometheus │
                                      │            │
                                      └────────────┘
                                             │
                                             │ query metrics
                                             ▼
                                      ┌────────────┐
                                      │  Grafana   │◀─── User views dashboards
                                      │            │
                                      └────────────┘
```

## Next Steps

- Run baseline tests locally to establish performance expectations
- Identify bottleneck queries using Grafana dashboards
- Optimize indexes and queries based on findings
- Re-run tests to validate improvements

## License

AGPL-3.0. See [COPYING](./COPYING).
