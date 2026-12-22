# Conversation Email Updates Worker

Independent TypeScript worker for durable Conversation Email Updates delivery and SES event processing.

The worker claims and materializes delivery work with Drizzle, renders localized messages, sends through SESv2, applies durable SNS inbox events, and updates delivery state. Fastify owns SNS signature verification and durable inbox insertion; this service owns inbox processing.

## Responsibilities

- Claim leased delivery and SNS inbox work from PostgreSQL.
- Materialize subscribers from project defaults and activity overrides. Only previously accepted legacy deliveries use the participation-based audience.
- Filter unlisted activity links per subscriber. Set `QUEUE_VALKEY_URL` to the API's queue Valkey to check recent visits to selected activities. The worker waits up to 500 ms before taking delivery locks. Without visit evidence, only an explicit activity subscription or a current contribution can authorize an unlisted link. Delivery can proceed with no visible links.
- Render localized owner, test, and participant messages.
- Send messages through Amazon SESv2 with bounded concurrency and rate limiting.
- Apply SES delivery, bounce, complaint, and rejection events to durable delivery state.
- Retry transient failures and recover expired leases after worker interruption.

PostgreSQL is the source of truth for work and delivery progress. The worker does not use Valkey or an in-memory queue for correctness. The [API](../api) remains responsible for authorization, update creation, SNS signature verification, and durable SNS inbox insertion.

## Shared Source

From the repository root, `make sync-ts-backend` copies the canonical schema and required backend utilities from [`services/shared-backend/src`](../shared-backend/src) into `src/shared-backend`. `make sync-all` copies the universal shared source tree, including language helpers, from [`services/shared/src`](../shared/src) into `src/shared`. Both destination directories contain generated warning headers and must not be edited directly.

Email rendering lives in [`services/shared-backend/src/email`](../shared-backend/src/email): a typed Vue template compiled to a Node ESM renderer. The API renders review/history/dev previews and the worker renders delivery through the same implementation. The frontend displays backend-produced HTML; it does not render email templates. Shared branding primitives and palettes live in [`services/shared/src/branding`](../shared/src/branding) and are also used by the project UI.

`pnpm email:build` checks templates with `vue-tsc`, generates declarations, and compiles the renderer into disposable `src/generated/email/` output. Normal build, typecheck, test, and development startup commands run this first. Production builds include the compiled renderer under `dist/generated/email/`; no runtime Vue-file loader is needed. Development watches email/branding source and publishes only successful builds. Never edit generated renderer files.

The dev build also watches the renderer's shared TypeScript dependencies. It keeps the last successful output after a template error and stops its owned compiler/service processes on shutdown. Restart the command after changing build tooling or configuration. Builds do not load service `.env` files. Direct exercise runtime commands compile the renderer in a credential-free subprocess; `plan` and usage checks do not require it.

New updates use the project title for the message and sender display name, including selections labeled **No Project** in the legacy Vue workspace. They use project-wide unsubscribe links even when an activity override enables sending. Historical deliveries retain their snapshotted branding and recorded unsubscribe scope. Agora appears as a platform credit in the footer.

### Email Preview

For the SvelteKit delivery flow, open the target activity under `/manage`,
then **Activity settings → Email updates** with the [SES simulator](#ses-simulator)
running. Use the same local database for Fastify and the worker.

The separate `/dev/conversation-updates` comparison page is available in the
legacy client (`make dev-legacy`). In **Real workspace data**, sign in, load
authorized conversations, and enter a subject and message. The API resolves
branding, Reply-To, conversation titles/URLs and unsubscribe scope, then
renders admin, participant and test copies without creating a review or
sending anything. Admin and participant copies appear side by side, with an
optional test-copy disclosure, language selection, narrow viewport and plaintext.

The optional participant subset is a manual simulation of selected conversations, never a recipient lookup. No recipient identity, address, or participation history is exposed. Actual deliveries can contain a different eligible subset and private action URLs; previews keep links inactive. Global sending can remain disabled during comparison. Selection authorization and scope configuration are still enforced, and real-data comparison runs in a read-only transaction.

**Examples** remains a clearly labeled, unauthenticated fallback using bounded fictional project, organization, and personal fixtures. Both dev endpoints are absent outside development mode. Neither mode creates reviews, deliveries, or recipient action tokens.

The API prepares preview documents with a restrictive content security policy, controlled image origins, and link destinations removed. The iframe has no sandbox privileges. Authored content is normalized/sanitized before rendering, and preview responses use `Cache-Control: no-store`. Recipient-specific action URLs, conversation subsets, and fixed-copy language vary in real sends. History previews retain an explicit language request; changing only that language does not mark a preview reconstructed. Legacy or incomplete snapshots and template-version changes can still require reconstruction. History previews are not archived email-client captures.

### Locked Review Sessions

Preparing a review persists immutable authored content, branding, unsubscribe scope, template version, conversation URLs, and the verified test destination/credential without queueing a test or delivery. The production prepare request has no language field: the API reads the authenticated sender's current saved display language, falling back to English, and returns `review.language` only as rendered preview metadata. Language is not part of the locked snapshot.

At delivery the worker validates the reviewed origin and exact activity routes, including links hidden from a subscriber. SvelteKit `/activity/` links can use an unlisted project's current custom address. Permanent project links must match the stable project ID. Legacy Vue `/conversation/` links still require listing for branding. When a reviewed address no longer qualifies, the worker omits the header link and uses standalone URLs on the reviewed origin for visible activities. The stored review stays intact.

A test references that review and uses its frozen destination, but the worker reads the sender's current saved display language when claiming the test, falling back to English. Changing display language does not invalidate the review; preparing another review uses the newly saved language. Final owner and participant copies retain their existing per-recipient language behavior. Both dev preview endpoints keep explicit language selection.

Changing the primary email requires a new review. Final sending requires an accepted test from the same active review. Leaving review cancels its authorization even if the author later submits identical content; another review requires another test.

Reviews expire after 24 hours. API cancellation and final acceptance serialize on the update row; worker final test authorization takes the same lock before transitioning to `attempting`. A test already authorized with the provider cannot be recalled. Review expiry never interrupts an already accepted delivery. Unknown provider/network outcomes are reconciled or retried idempotently rather than treated as proof that nothing was sent. Browser tab closure cannot guarantee cancellation delivery; abandoned reviews are bounded by server expiry.

## Development

Provision and migrate the API's PostgreSQL database before starting the worker. For the first local setup:

```bash
pnpm install
cp env.example .env
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm start:dev
```

Configuration is parsed from the environment at startup. See [`env.example`](./env.example); sending is disabled and the kill switch is active by default. Build, typecheck, lint, and unit tests do not require a running worker, while `pnpm start:dev` requires database connectivity.

## Configuration

The worker accepts either a direct `CONNECTION_STRING` or the database and AWS Secrets Manager settings supported by `src/config.ts`. The API and worker use [UTC database sessions](../api/README.md#starting-or-creating-the-database) so credential timestamps and audience cutoffs agree. The principal Email Updates settings are:

| Setting                                           | Purpose                                                                                                           |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `CONVERSATION_EMAIL_UPDATES_ENABLED`              | Enables processing. Defaults to `false`.                                                                          |
| `CONVERSATION_EMAIL_UPDATES_KILL_SWITCH`          | Stops delivery when armed. Defaults to `true`.                                                                    |
| `CONVERSATION_EMAIL_UPDATE_SES_REGION`            | AWS region used by SESv2.                                                                                         |
| `CONVERSATION_EMAIL_UPDATE_EMAIL_FROM_ADDRESS`    | Verified sender address; required for enabled SES delivery.                                                       |
| `CONVERSATION_EMAIL_UPDATE_SES_CONFIGURATION_SET` | SES configuration set used for event publishing; required for enabled SES delivery.                               |
| `CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL`         | HTTPS origin for message links. The development simulator also accepts the two local frontend origins below and the workshop's `127.0.0.1` origin. |
| `CONVERSATION_EMAIL_UPDATE_MANAGEMENT_SITE_BASE_URL` | Optional second trusted origin for management reviews. Match the API configuration. |
| `CONVERSATION_EMAIL_UPDATE_PREVIOUS_SITE_BASE_URL` | Optional historical HTTPS origin for existing snapshots only. Keep the corresponding action routes available. |
| `CONVERSATION_EMAIL_UPDATE_WORKER_*`              | Worker identity, reconciliation, heartbeat, batch, concurrency, rate, lease, and log settings.                    |

The simulator settings are development-only. Startup rejects a simulated provider outside `NODE_ENV=development` with `AGORA_DEV_MODE=true`, and rejects incompatible simulated and SES settings.

### SES Simulator

For an isolated end-to-end check, run `make sim-check METHOD=gathering PEOPLE=2 EMAIL_UPDATES=retryable_rejected_then_success`.
The [disposable workshop](../load-testing/README.md#disposable-workshop) provisions
subscribers, exercises the test and final send gates, and checks delivery and SNS
deduplication without an existing database or AWS credentials.

From the repository root, run a development-only provider scenario against the configured local database.
The simulator renders links for SvelteKit (`http://localhost:5173`) by default.
For Vue (`http://localhost:3200`), pass `FRONTEND=vue` to both `make dev-api`
and the worker command, or run `./run_all_in_kitty_tabs.sh --frontend vue`.

```bash
make dev-conversation-email-update-worker
# Equivalent explicit scenario:
make dev-conversation-email-update-worker-scenario SCENARIO=simulated-success
```

The normal `make dev-conversation-email-update-worker` command and the service-local `make dev` command default to `simulated-success`; they never select SES. Use `make dev DEV_SCENARIO=simulated-retry-then-success` for an explicit scenario from this directory. Available scenarios are `simulated-success`, `simulated-retry-then-success`, `simulated-retry-always`, `simulated-non-retryable`, and `simulated-unknown`. The simulator requires `NODE_ENV=development`, `AGORA_DEV_MODE=true`, `CONVERSATION_EMAIL_UPDATE_PROVIDER=simulated`, and `CONVERSATION_EMAIL_UPDATE_SIMULATOR_ENABLED=true`; startup rejects simulated delivery in every other environment.

### Development Exercise

`src/devExercise/index.ts` is a separate, fail-closed entry point for exercising the real worker loop with a local instrumented provider. Its guard is statically imported; database, worker, and network-capable modules are dynamically imported only after every safety condition passes. The launcher loads only `.env.dev-exercise`, supplies local-safe exercise defaults, and starts the guarded entry point with a sanitized environment. It does not load the normal `.env` or use the normal worker configuration defaults.

The exercise is not a single test command. It deliberately separates fixture creation, safety checks, worker execution, observation, verification, and cleanup so a failure cannot silently modify the wrong database or be mistaken for a successful delivery.

| Command               | Purpose                                                                                                                                                      | Evidence produced                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `plan`                | Freezes the scenario, target slug, participant count, deterministic identities, and database marker before any database write.                               | Creates `<namespace>.manifest.json` in the local artifact directory.                                          |
| `initialize-database` | Confirms the narrowly named loopback database and installs only the exercise marker and target-reservation tables. It does not run application migrations.   | Prints the confirmed database name.                                                                           |
| `prepare`             | Validates the untouched target and inserts deterministic participant users, `.invalid` emails, preferences, and votes.                                       | Updates the manifest with every inserted relationship.                                                        |
| `attach`              | Re-reads the target and fixture and fails if anything changed after preparation.                                                                             | Transitions the manifest to `fixture_attached`.                                                               |
| `run`                 | Starts the real conversation-scoped worker with the local instrumented provider while the facilitator sends the test and final update through the normal UI. | Logs delivery status changes, stops automatically at a terminal status, and writes `<namespace>.report.json`. |
| `observe`             | Correlates the provider report with the exact update, delivery, recipients, attempts, and tokens in PostgreSQL.                                              | Adds the database observation and prints delivery/count summaries.                                            |
| `verify`              | Compares the provider and database evidence with the selected scenario's exact expected outcome.                                                             | Prints pass/fail and writes the final report.                                                                 |
| `cleanup`             | Removes only exercise-owned update and participant rows after ownership checks.                                                                              | Marks the manifest `cleaned`; preserves the target and report artifacts.                                      |

Before creating a plan:

1. Create a dedicated local database named `agora_email_exercise_*` and apply all normal application migrations.
2. Run the API against that same database with `CONVERSATION_EMAIL_UPDATES_ENABLED=true`, `CONVERSATION_EMAIL_UPDATES_KILL_SWITCH=false`, and no read-replica connection.
3. Use a literal loopback address for the exercise. Start SvelteKit with `pnpm --dir services/app dev --host 127.0.0.1 --strictPort` from the repository root (`http://127.0.0.1:5173`), or use `make dev-legacy` for Vue (`http://127.0.0.1:3200`).
4. Bootstrap a site administrator and add the facilitator to the organization as an admin or manager. Both roles include the Email Updates capability.
5. Create the target through the normal UI. It must be an active, open Polis conversation in an active listed project, have current conversation content and at least one active opinion with current content, and have no votes, participants, or previous Email Update.
6. Record the generated eight-character conversation slug for the environment below.

Create the ignored exercise environment once. It contains only the connection, persistent safety marker, and target conversation slug because all other local exercise settings have safe defaults:

```bash
cp env.dev-exercise.example .env.dev-exercise
openssl rand -hex 32 # Paste this once as the marker; it must remain unchanged.
# Edit .env.dev-exercise with the real password, marker, and generated slug.

pnpm dev:exercise plan
pnpm dev:exercise initialize-database
pnpm dev:exercise prepare
pnpm dev:exercise attach
pnpm dev:exercise run
pnpm dev:exercise observe
pnpm dev:exercise verify
pnpm dev:exercise cleanup
```

The launcher defaults to database name `agora_email_exercise_local`, site URL `http://127.0.0.1:5173`, 30 participants, namespace `my-local-exercise`, scenario `success`, and body capture disabled. Optional overrides are documented in `env.dev-exercise.example`; selecting `kill_switch` automatically arms the kill switch. From the repository root, `make dev-conversation-email-update-worker-exercise COMMAND=plan` is equivalent to `pnpm dev:exercise plan` in this directory. For Vue, add `FRONTEND=vue` to each root command or set `CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL=http://127.0.0.1:3200` in `.env.dev-exercise`.

Run each command only after the previous command reports its result and next action. During `run`, open **Activity settings → Email updates** in SvelteKit (`/manage/project/<projectSlugId>/email-updates/new?activity=<generated-slug>`) or `/email-updates/?conversationSlugId=<generated-slug>` in Vue. Send exactly one test, wait for provider acceptance, then send the unchanged final update. The worker logs each delivery status transition and exits automatically when the delivery reaches its scenario-specific terminal status. `observe` and `verify` then provide the authoritative result; a terminal UI status alone is not considered a passing exercise.

The launcher allowlists only exercise configuration, so inherited database, PostgreSQL, AWS, and SES variables cannot reach the exercise process. The guard independently rejects production/staging, missing flags, non-loopback database or site URLs, database-name mismatches, read-replica variables, `DB_HOST`/`PG*`/`DATABASE_URL` alternate database configuration, every `AWS_*` variable, and all real SES region/sender/configuration-set variables. The expected database name must match `agora_email_exercise_[a-z0-9_]+`. The conversation slug must be exactly eight alphanumeric characters and the participant count must be an integer from 1 through 10,000. `mixed_participant_outcomes` requires at least three participants so every outcome cohort exists. The database marker is a mandatory random or explicit confirmation value of at least 32 characters. The kill switch must be false except when `CONVERSATION_EMAIL_UPDATE_DEV_EXERCISE_SCENARIO=kill_switch`, where it must be true. Process tests prove these guards run before importing the database/worker runtime.

Supported scenarios are `success`, `owner_permanent_rejection`, `participant_retry_then_success`, `mixed_participant_outcomes`, and `kill_switch`. Participant UUIDs, usernames, unique reserved `.invalid` emails, and ordinal cohorts are deterministic within the namespace; existing project owners are never added to the participant cohort. Test messages are always accepted. Final owner copies are identified by their update tag and absent unsubscribe URL, and participant behavior is selected only by an exact fixture email match. The provider is entirely local and never constructs or calls SES. Provider reports contain hashes and counts plus exact update/recipient correlation IDs, not rendered bodies. Setting `CONVERSATION_EMAIL_UPDATE_DEV_EXERCISE_CAPTURE_BODIES=true` stores full messages locally as mode-`0600` files.

Artifacts use exact lifecycle states `planned`, `fixture_prepared`, `fixture_attached`, `worker_running`, `awaiting_ui_action`, `observing`, `verified`, `failed`, and `cleaned`. Manifests, reports, and optional message captures are atomically written under the repository-root `.local/conversation-email-update-fixtures/` directory.

`initialize-database` is the only command that creates the narrowly named dev-only marker and target-reservation tables. It first verifies `current_database()` and then records the exact confirmation value from the guarded plan. Every later database command requires the same marker. The dedicated name, literal loopback URL, and marker prevent accidental production use and reject an uninitialized forwarded database. They cannot prove physical locality if an operator deliberately initializes a forwarded matching database. Cleanup deliberately retains the marker table; remove the dedicated database itself when it is no longer needed.

Before `prepare`, the target must already have the normal owner membership, capability, contact, and email-update configuration needed by the UI. The fixture store does not create or modify any of those records.

`prepare` verifies `current_database()`, rejects a target with any existing participation or Conversation Email Update, atomically reserves the exact conversation for the namespace and fixture, freezes the exact project/conversation/content/opinion internal IDs plus every inserted email, composite preference, vote, and vote-content ID in the manifest, and inserts only the namespaced fixture relationships. Eligibility timestamps precede the future delivery cutoff. A competing namespace or any preexisting deterministic user, username, or email fails clearly instead of being merged. `attach` re-queries the unchanged target, validates reservation ownership, repeats target isolation, and rejects missing, duplicate, changed, or extra fixture relationships. `run` repeats the attachment validation immediately before starting the scoped worker.

Run `pnpm dev:exercise run`, use the normal local UI to send and accept a test and then start the final delivery. The exercise worker skips SNS entirely and scopes lease recovery, materialization, claims, kill-switch handling, and aggregation to updates linked exclusively to the frozen conversation. It stops automatically after observing a terminal delivery. Ctrl-C remains available for aborting a stuck or mistaken run, but an abort marks the exercise failed and exits nonzero; run `cleanup` rather than `observe` afterward. The dev-only reservation prevents another exercise namespace from seeding the target, but normal frontend writes do not honor it: do not add participation or create other updates for the target while the exercise is running. The `kill_switch` scenario starts with the guarded switch armed: the exercise runtime permits the required test and owner gate, then activates the switch as soon as the final delivery reaches the local provider so participant sends are stopped. Same-namespace commands are serialized by an owner-token lock with heartbeats and fail-closed dead-process recovery. Always stop the worker before `observe`, `verify`, or `cleanup`.

`observe` requires one correlated update and delivery, using the exact update ID recorded in provider tags when messages were emitted. `verify` compares materialized participants, owner-gate behavior, attempts, provider IDs/outcomes, terminal status, action-token counts, and the complete recipient set. `cleanup` does not require scenario verification to pass. Under a transaction-scoped advisory lock it accepts ownership only from exactly one provider-observed update ID or one update reached through fixture-recipient rows, validates the exact project, exclusive target, and second-precision preparation boundary, and removes only that update graph and the exact recorded fixture relationships. Drafts with no provider or fixture-recipient evidence are preserved; multiple or conflicting evidence fails without deletion. Cleanup releases only the exact target reservation after successful fixture cleanup. It preserves the marker, conversation, project, facilitator, entitlement, and unrelated rows. A manifest already in `cleaned` state is a no-op success.

The production TypeScript build excludes `src/devExercise`; the exercise runs only through the source-only `pnpm dev:exercise` command and is not copied into the production image output.

Run the focused safety suite with:

```bash
pnpm test:dev-exercise
pnpm test:dev-exercise:process
```

## Production Observability

Production writes one Pino JSON event per stdout/stderr line. Docker Compose's `awslogs` driver automatically sends those lines to CloudWatch Logs group `agora-prod-docker`, stream `conversation-email-update-worker`; the application does not need or use an AWS logging SDK.

Every operational event includes `service`, `event`, `environment`, `workerId`, and `outcome`. Depending on the event, records also include `durationMs`, an allowlisted `counts` object, operational `deliveryId`/`snsInboxId`, or public `attemptId`/`testAttemptId`. Errors contain only allowlisted `name`, `code`, and `category`, plus an optional `causes` array with the same three fields per cause; error messages and stacks are omitted. Cause traversal follows at most four links, nearest cause first, and stops at cycles. PostgreSQL connection codes such as `CONNECT_TIMEOUT` survive normalization even inside Drizzle query errors; SQLSTATEs remain the generic `PostgresSqlState` code. SQL query logs are suppressed, including development parameter values. Destination addresses, usernames, user IDs, content, links, tokens, authorization, connection strings, provider request payloads, and provider message IDs are never operational log fields.

`iteration_failed` includes an allowlisted `lane`: `sns`, `recovery`, `materialization`, `testSends`, `recipientSends`, or `aggregation`. Inspect both `error.code` and `error.causes` when investigating failures: an outer `ApplicationError` / `UnknownError` can wrap a classified driver error. Idle heartbeats indicate liveness of an idle iteration, not health of every lane.

PostgreSQL notifications wake independent SNS, recovery, materialization, test-send, and recipient-send lanes after relevant transactions commit. Delivery aggregation has its own lane and is woken by local state transitions rather than every database notification, avoiding a full active-delivery scan after each recipient update. The database tables remain the durable work source: every lane scans on startup and at `CONVERSATION_EMAIL_UPDATE_WORKER_POLL_INTERVAL_MS` even if a notification is lost. The reconciliation interval defaults to 30 seconds.

On `SIGINT` or `SIGTERM`, the worker stops admitting claims and authorizations, releases claimed work that has not been authorized, and drains authorized provider requests and their durable finalization before closing SES and PostgreSQL resources. A second signal forces an immediate exit; the production entrypoint also forces exit after 150 seconds, leaving 30 seconds before Docker's three-minute stop deadline.

`CONVERSATION_EMAIL_UPDATE_WORKER_HEARTBEAT_INTERVAL_MS` controls idle heartbeats and defaults to 60 seconds. It is bounded from 60 seconds through 1 hour. Empty reconciliations do not emit summaries; `tick_summary` appears only when work occurred, while `worker_heartbeat` provides low-frequency liveness.

Example CloudWatch Logs Insights queries:

```text
# Errors by normalized category and code
fields @timestamp, event, workerId, lane, error.name, error.category, error.code, error.causes, durationMs
| filter outcome = "failure" or level >= 50
| sort @timestamp desc
| limit 200
```

```text
# Test, participant, and owner provider outcomes
fields @timestamp, event, outcome, recipientKind, attemptId, testAttemptId, durationMs, error.code
| filter event in ["test_provider_outcome", "recipient_provider_outcome"]
| stats count(*) as attempts, pct(durationMs, 95) as p95DurationMs by event, recipientKind, outcome
```

```text
# Materialization volume and eligibility results
fields @timestamp, deliveryId, exhausted, counts.pageCandidates, counts.inserted, counts.materializedParticipants, counts.frequencyCapped, counts.ineligible
| filter event = "materialization_page"
| sort @timestamp desc
```

```text
# Heartbeat and stalled-worker investigation
fields @timestamp, workerId, event, outcome
| filter event in ["worker_started", "worker_heartbeat", "tick_summary", "worker_stopped"]
| stats max(@timestamp) as lastSeen, latest(event) as lastEvent by workerId
| sort lastSeen asc
```

```text
# Correlate one public attempt or operational delivery
fields @timestamp, event, outcome, attemptId, testAttemptId, deliveryId, error.code
| filter attemptId = "PUBLIC-ATTEMPT-UUID" or testAttemptId = "PUBLIC-TEST-ATTEMPT-UUID" or deliveryId = 12345
| sort @timestamp asc
```

## Image

The production image runs the compiled worker as an unprivileged Node.js user. See the [production Compose configuration](../../scripts/infra/docker-compose-production.yml) for the deployment wiring. Enabled SES delivery requires staging or production with development mode off. Production must provide AWS credentials with permission to call `ses:SendEmail`; the AWS SDK default credential provider chain supports environment credentials and workload roles.

For a fresh image rebuild, use `make image-buildx TAG=YOUR_TAG NO_CACHE=1`, then
`make image-push TAG=YOUR_TAG`. See the
[worker image deployment guide](../../README.md#building-worker-images) for when
to bypass Docker's build cache, including package and certificate security updates.

Enable Email Updates and disarm the kill switch deliberately in both the API and worker deployments. Keeping either service fail-closed prevents new delivery work from being processed end to end.

```bash
pnpm image:buildx 1.0.0
pnpm image:push 1.0.0
```

## License

AGPL-3.0. See [COPYING](./COPYING).
