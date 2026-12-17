# Fastify API (`@zkorum/agora-api`)

Both the [SvelteKit application](../app/README.md) and the [legacy Vue client](../agora/README.md)
use this API. Fastify emits [the OpenAPI spec](openapi-zkorum.json) for the
[generated clients](../README.md#code-generation).

## Installation

Use the [repository toolchain](../../README.md#getting-started), Docker Compose
and `jq` for migration scripts. From `services/api`:

```bash
pnpm install --frozen-lockfile
```

## Starting or creating the database

Create `.env` from [env.example](env.example) and `database/flyway/flyway.conf`
from [flyway.conf.example](database/flyway/flyway.conf.example). Match the
PostgreSQL connection settings to [docker-compose.yml](docker-compose.yml).
Start PostgreSQL, the replica, Valkey and pgAdmin:

```bash
docker compose up -d
```

When PostgreSQL is ready, apply the checked-in [Flyway migrations](database/flyway/README.md).
For an existing database, follow the [coordinated upgrade guide](database/flyway/COORDINATED_UPGRADE.md)
first. pgAdmin is available at `http://localhost:5050`.

The API and Conversation Email Updates worker set `TimeZone=UTC` on each
PostgreSQL connection, including replicas. Remove conflicting `timezone`
parameters from connection URLs before rollout. Use UTC for other writers
too: `timestamp` defaults such as an email credential's creation time use
the session time zone, while the audience cutoff is in UTC. Changing the
session setting does not correct historical timestamps.

```bash
pnpm run db:migrate
```

Only generate migrations when changing the [canonical Drizzle schema](../shared-backend/src/schema.ts).
Run `make sync-ts-backend` from the repository root, then `pnpm db:generate`
here to generate SQL and apply the Flyway naming convention. Review the
generated files before migrating.

## Running the api

```bash
# Development with fail-closed Email Updates defaults
pnpm start:dev

# From the repository root: Email Updates and its SNS simulator enabled
make dev-api

# Production mode from services/api
pnpm build && pnpm start
```

`make dev-api` explicitly sets `NODE_ENV=development`, enables Conversation
Email Updates, disables its kill switch, and enables the development-only SNS
simulator. Direct API startup keeps the application defaults: Email Updates
disabled, kill switch active, and simulator disabled. The API rejects simulator
startup outside development, so production and staging must configure their
delivery gates explicitly and cannot inherit the local simulator behavior.
Local preview links target SvelteKit by default. For the legacy Vue client,
run `make dev-api FRONTEND=vue` and select the same [simulator frontend](../README.md#local-simulators).

## Route plugins

Group related HTTP operations in a native Fastify plugin under `src/controller/`.
See [conversation imports](src/controller/conversationImport.ts) for a small
example and [surveys](src/controller/survey.ts) for a feature with several
authentication requirements.

- Use `FastifyPluginCallbackZod<Options>` for synchronous registration and
  call `done()` once after declaring the routes. The handlers can be async.
  Bind the shared Zod DTOs to `schema` so the handler, validation, serialization
  and OpenAPI use the same contract.
- In [src/index.ts](src/index.ts), register infrastructure first, then call
  `server.register(featureRoutes, { prefix, ... })` with explicit, typed
  dependencies. Keep application services out of global decorators.
- `register()` creates a child scope. Use a hook only when its policy applies
  to every route in that scope. Otherwise authenticate in the handler. Keep
  data-backed authorization, transactions and queue operations in `src/service/`.
- Verify the registered prefixes, authentication and responses with
  `server.inject()`. Check `server.swagger()` after `server.ready()` for
  contract changes, including legacy aliases.

## Production signed requests

Set `QUEUE_VALKEY_URL` to the same queue Valkey on every API instance.
Only non-production APIs can track used UCANs in memory. If the shared store
is unavailable at startup or cannot confirm a new token, production returns
`503` for signed requests, including signed realtime connections. Unsigned
public reads do not need a replay check. A duplicate token still returns `401`.

With a configured URL the API retries the connection automatically. Production
Compose requires the URL; if launching the API directly without one, signed
requests stay disabled until you configure it and restart. A `503` is not a
logout. Keep drafts and never automatically resubmit a write.

## Realtime delivery

`GET /api/v1/realtime/stream` resumes from `Last-Event-ID`. The
[stream writer](src/service/realtimeSSEWriter.ts) holds live events during
replay and drops duplicate delivery IDs. Before releasing personal events,
the API rechecks the signed reader's access on the primary. Individual vote
counts are only eligible for immediate live delivery under the current
visibility policy. Replay and delayed writes retain the aggregates and omit
the breakdown.

A connection can queue up to 1,024 events or 1 MiB of payloads. Overflow
discards the backlog and tries to send `resync_required` before closing.
A write that stalls for 10 seconds also closes the stream. After a gap without
a usable cursor, discard potentially stale reports and read current state.

## Feature access rollout

Surveys, opinion-group variants, dynamic translation and Conversation Email
Updates use ordinary authorization and feature settings. Entitlement records
are administrative history. Apply the [full coordinated upgrade](database/flyway/COORDINATED_UPGRADE.md)
and replace the email, analysis and content translation workers before
enabling the new API. Old email workers cannot authorize new
reviews with a null historical entitlement reference.

Historical Analysis results expose the group counts that were actually
generated. Missing counts remain unavailable at those checkpoints. Normal
recalculation of live activities generates new variants; no rollout refresh
is required.

## Svelte organization deletion

Set `ORGANIZATION_DELETION_SIGNING_KEY` to the same 32-byte hex secret on all
Fastify instances in an environment (`openssl rand -hex 32`). A review proof is
valid for 30 minutes and is bound to the signed-in account and organization.
Replacing the key invalidates outstanding reviews and outcome checks. Without
the key, Svelte organization deletion cannot proceed.

The legacy project, organization and published activity deletion requests carry
only an identifier. Fastify returns `428 Precondition Required` after authentication
because it cannot check which state the user reviewed. Draft discard still
accepts a draft UUID and `expectedRevision` and rechecks access before writing.

## Local authentication and releases

Use [the disposable workshop](../load-testing/README.md#disposable-workshop)
to exercise real signup, returning devices and participation without external
delivery. A standalone `NODE_ENV=development` source server delivers to
`~/.local/state/agora/otp` by default. Override `AGORA_OTP_INBOX` with an
absolute, owner-only directory outside the repository. Read a delivery in
an interactive terminal from the repository root
with `node services/load-testing/tools/simulation/run.ts otp <directory> <destination>`.
Use an exact lowercase address or E.164 number. Codes are no longer logged.
The release build requires `NODE_ENV=production` and excludes local delivery,
test-code selection, invitation capture and the simulation providers. Local
inboxes and workshop mode are rejected on ordinary staging and production.
The source API in `NODE_ENV=staging` disables phone authentication and refuses
email OTP issuance rather than issuing undeliverable codes. For remote synthetic
signup, use a [private staging sandbox](../load-testing/README.md#private-staging-sandbox).
The production artifact cannot be switched to development by changing its environment.

## Capture an organization invitation email

On a development or staging database, create an invitation from the roster for
a test address. Use its `invitationSlugId` from the create response and run this
from `services/api`:

```bash
NODE_ENV=staging ORGANIZATION_INVITATION_EMAIL_MODE=mock \
  ORGANIZATION_INVITATION_FRONTEND_ORIGIN=https://staging.agoracitizen.app \
  pnpm invitations:capture --invitation='<slugId>' --output /private/path/invitation.json
```

In development, use `NODE_ENV=development`, a trusted HTTPS frontend origin,
and `pnpm dev:invitations:capture`. Both commands run from source. Use the intended
non-production database configuration. The command claims only the specified
due offer, captures the actual email to a new owner-only file, and records the
mock send on that offer. It does not send SMTP or SES email. Use a disposable
test invitation, keep the captured address and link private, and remove the
capture when finished. Exit status `2` means the offer was not captured as a
completed mock send. The API and CLI reject mock configuration on production
startup. The non-production default is `disabled`; production requires `ses`
and refuses to start if a required setting is missing or invalid. See
[production invitation delivery](./ORGANIZATION_INVITATION_DELIVERY.md)
for the AWS setup, pause, and release checks.

## Phone country policy

`PHONE_AUTH_MODE` is a global upper bound. `disabled` stops phone authentication;
`login_only` permits eligible existing credentials only. With global `enabled`,
new phone enrollment is still limited by `PHONE_REGISTRATION_ALLOWED_COUNTRIES`.
This includes attaching a new phone to an existing email/Rarimo account.

The backend derives the country from the submitted international number, not the
client's selected country or its calling-code hint. It enforces the policy on
initiation, resends, and completion; an older OTP cannot bypass a newly closed
registration policy. Guest participation can still merge into an eligible existing
phone account after proof of control. Phone blocks and account restrictions remain
authoritative, including before delivery.

`PHONE_AUTH_ALLOWED_COUNTRIES` and `PHONE_REGISTRATION_ALLOWED_COUNTRIES` accept
comma-separated ISO country codes and are validated at startup. The canonical
country defaults live in
[`phone-country-policy.ts`](../shared/src/types/phone-country-policy.ts).

The registration list must be a subset of the authentication list. An explicitly
empty registration list closes enrollment everywhere. Authentication-only
destinations stay login-only when global registration reopens. All destinations
outside the authentication list are disabled. These are reviewed deployment
settings, not rules dynamically inferred from account counts.

Twilio Geo Permissions must allow SMS **with Fraud Guard** for all authentication
destinations, including login-only ones. Disable other SMS destinations and unused
Voice verification. Safe List exceptions can bypass Twilio Geo/Fraud Guard rules;
the API's country policy is independently enforced.

`POST /api/v1/auth/phone/policy` accepts `{}` and exposes only the global mode and
country rules. It does not accept a phone number or disclose accounts, quotas, or
spending. The frontend caches these rules and filters login versus enrollment
country pickers. Build with `VITE_PHONE_AUTH_MODE=enabled` to let the backend control
registration availability at runtime; a frontend build set to `login_only` remains
an additional presentation restriction and must be rebuilt to reopen enrollment.

Both active modes use response padding (default 2 seconds plus up to 500 ms jitter),
synthetic challenges for ineligible destinations/accounts, detached delivery, and
matching API-controlled wrong-guess/expiry handling. `THROTTLE_SMS_SECONDS_INTERVAL`
defaults to 30 seconds, shared by destination across requesting devices.

## Phone SMS budget defaults

After the migrations, a missing `phone_sms_budget_policy` is initialized automatically
and shared by all API instances. No manual policy insert is needed for new defaults:

| Setting                             | Default                                                        |
| ----------------------------------- | -------------------------------------------------------------- |
| Monthly estimated-spend ceiling     | **US$100** (`10000` cents)                                     |
| Warning / new-enrollment pause      | **75%** (US$75 for the default policy)                         |
| Reservation cost                    | Conservative destination estimate, with a 15-cent policy floor |
| Hourly/daily send and spending caps | Unset (`NULL`); optional operator limits                       |
| Monthly period                      | UTC calendar month, resetting at 00:00 UTC on the first        |

Normal bursts can use remaining monthly capacity. Optional burst limits are global
rolling-hour/24-hour caps. Every send/resend reserves capacity under a writer-side
database lock before calling Twilio; failed/uncertain deliveries retain their debit.
Existing login can use the allowance after a warning until its next reservation
would exceed a hard cap. Already-issued login OTPs remain verifiable during a budget
pause. Enrollment is rechecked against the writer policy after provider approval.

Automatic registration pauses expire at the next UTC month boundary and recheck
usage. Manual pauses with no `registration_pause_expires_at`, static global
restrictions, country login-only rules, and account/phone blocks do not expire with
the monthly reset. Clear both pause fields when deliberately reopening a manual pause.

Destination estimates are source-controlled in `src/service/phoneSmsPricing.ts` using
the October 2026 [Twilio SMS price CSV](https://assets.cdn.prod.twilio.com/pricing-csv/SMSPricing.csv).
They reserve **two segments**, the US$0.05 successful-Verify fee on every attempt,
and **20% headroom**, rounding up to whole cents. A 15-cent floor gives inexpensive
routes extra room. There are no live pricing calls in the authentication path.

`PHONE_SMS_COST_CENTS_BY_COUNTRY` accepts reviewed JSON integer-cent overrides, e.g.
`{"FR":30}`. Adding a destination without a built-in rate requires an explicit cost
override. Reservations use the greater of the destination estimate and the persisted
`estimated_cents_per_send` floor, preserving more conservative operator settings.
Past reservations keep their original estimates when pricing changes.

This limits **estimated application spending**, not the exact invoice. Reconcile
actual Verify prices, message segments, additional fees, taxes, and any earlier
unbudgeted/underestimated usage before reducing estimates. The read-only planner is
optional for custom burst/forecast limits; its default monthly ceiling is US$100.

Defaults only affect missing policies. Existing configured limits and shutdowns are
preserved. V0098.1's legacy backfill assigns US$30 to previously enabled zero-default
policies; V0099 changes the default for newly created policies to US$100. To adopt
the approved US$100 limit on an existing row, run this deliberate writer update:

```sql
UPDATE phone_sms_budget_policy
SET monthly_budget_cents = 10000, warning_percent = 75, updated_at = clock_timestamp()
WHERE id = 1;
```

This does not clear pauses or enable a disabled policy. `PHONE_SMS_BUDGET_ALERT_EMAIL`
enables retryable SES alerts; ensure the configured region/sender can deliver to it.

### Production rollout

1. Build and pull updated **api** and **agora** images. Previously built images do not
   include the country policy or revised pricing.
2. Stop old API/import notification writers before running unrestricted Flyway
   migration (`docker compose -f docker-compose-production.yml stop api import-worker`).
   Otherwise use the staged notification-constraint rollout described in PR #1270.
3. Run the usual production-writer `pnpm db:migrate`, including V0097, V0098,
   V0098.1 and V0099. Retain the existing peppers and cloud/provider credentials.
4. Start the updated services with `PHONE_AUTH_MODE=disabled` while applying the
   reviewed incident restrictions. Use the normal `update-agora.sh` deployment helper.
5. Run the operator importer from `services/api` with production writer settings:
   `NODE_ENV=production pnpm exec tsx scripts/import-blocked-phones.ts /private/path/reviewed.json --apply`.
   The private file is an operator artifact, not a repository file. The standalone
   importer does not inherit Compose environment values; load your operator env file
   with `tsx --env-file=...` or provide the normal writer/AWS settings in the shell.
6. Set Twilio SMS Geo Permissions to **Monitor all traffic for blocking fraud** for
   the configured authentication countries. Keep other destinations disabled and
   preserve eligible existing-user access while restricting the reviewed incident
   credentials individually.
7. Inspect any existing budget row and apply the US$100 update above if desired.
   Re-enable `sending_enabled` only if its existing shutdown is ready to be lifted.
8. Deploy/restart the API with `PHONE_AUTH_MODE=login_only`, production Turnstile
   enforcement for `agoracitizen.app`, and the alert recipient. New policies initialize
   at US$100; existing settings remain authoritative. Verify login, resend, and alerts.
9. When ready for new phone enrollment, set only the API's global mode to `enabled`
   (and rebuild a frontend that was explicitly capped at `login_only`). Country
   registration restrictions remain in force.

Keep populated incident files private and preserve the frontend asset volume during
updates. The checked-in Compose file is a deployment example; use your actual image
tags, production secret injection, and existing SES/database/Valkey infrastructure.

## Logging privacy

The API uses schema-projected request/error metadata, reviewed message templates,
and a final Pino output projection. See
[the shared logging guide](../shared-backend/LOGGING.md) for the policy, typed
event API, diagnostics behavior, and regression checks.

## Moderation

Svelte moderation requires the project's `conversation_moderate` capability.
`/conversation/management/moderation/feed` includes published contributions,
pre-publication decisions and the overlapping Reported filter. QV only offers
review and dismissal. Site roles do not confer project access.

### Abuse reporting

Drain legacy report writers and readers before the coordinated upgrade. V0129 imports historical reports and opens private site reviews.
Roll out the [managed image cleanup job](../deletion-worker/README.md#private-reporting-evidence)
before enabling intake so it respects retained evidence. Historical reports
stay private to Agora. Legacy Vue create operations use the same intake as
Svelte; the legacy fetch operations and report viewer are retired.

`/abuse-report/submit` requires a registered, logged-in account. Confirm a
lost response with `/abuse-report/outcome` using the original submission
reference. `/mine` and `/read` return only the reporter's own receipts.
Original evidence is server-resolved; `reportedDisplay` is untrusted context
from the client. Never render evidence as trusted HTML.

Only contribution reports get a facilitator review. Its separate UUID,
reason, explanation, source version and local status are the entire detail
projection. Dismissal addresses the exact open UUIDs reviewed; confirm it
with `/conversation/management/moderation/reports/outcome`. Agora review
and holds are independent. Site staff tooling is outside this API.

## Integrations

### MaxDiff GitHub Connector

The MaxDiff/BWS GitHub connector uses `GITHUB_ACCESS_TOKEN` for issue preview and sync requests.

Production tokens must be GitHub fine-grained personal access tokens with these constraints:

- Repository access: only `zkorum/agora`
- Permissions: read-only `Issues` and read-only `Metadata`
- No write permissions
- No access to other repositories

`GITHUB_WEBHOOK_SECRET` and `GITHUB_ACCESS_TOKEN` must either both be set or both be unset. Configure production values as deployment secrets, not in committed files.

Connector usage is additionally gated by `IS_MAXDIFF_GITHUB_ORG_ONLY`, `MAXDIFF_GITHUB_ALLOWED_ORGS`, and `MAXDIFF_GITHUB_ALLOWED_USERS`; these control which Agora users or organizations may use the connector, not which GitHub repositories the token can access.

### Cloudflare Turnstile

Use one **Managed** widget for everyone. Vue and Svelte set
`appearance: "interaction-only"` and `size: "flexible"` so the checkbox
appears only when Cloudflare requires interaction.

1. Allow `agoracitizen.app` and `agoracitizen.network` on the existing widget
   (Cloudflare includes subdomains).
2. Keep `TURNSTILE_ENABLED=true` and the matching `TURNSTILE_SECRET_KEY` on
   EC2. Production Compose sets `TURNSTILE_ALLOWED_HOSTNAMES` to
   `agoracitizen.app,www.agoracitizen.app,agoracitizen.network,www.agoracitizen.network`.
   Fastify checks the exact hostname and action returned by Siteverify.
3. Use the same public `VITE_TURNSTILE_SITE_KEY` in Vue `.env.production` and
   the Svelte Netlify production build environment. Deploy the API and rebuild
   both clients. For local development with verification off, omit the site key.
4. Verify phone sign-in and adding a phone (`phone_sms`), a new translation
   signed out and signed in on each domain, and the AI flows below where
   enabled. Check for a single newly signed submission after a 428 and
   confirm the result by reading it back. Do not log tokens.

### Reader-requested translations

Svelte Analysis uses the route's `Accept-Language` and the signed reader's
spoken languages. For the shared Mapping reads (`fetch-page`, `next-unanswered`
and `fetch-by-slug-id-list`), `X-Agora-Display-Language-Source: request`
selects this same behavior. Without it, signed reads use the saved display
language as before.

The first signed request has no token. Only HTTP 428 means the reader needs
a fresh `content_translation` token. Render the Managed widget and sign
a new request with `x-turnstile-token`. After
an uncertain response, read the content again instead of replaying the request
or token.

Existing translations and pending/running work need no verification. Reading
or requesting a translation does not create a guest. Publication and automatic
opinion-group descriptions do not use this challenge.

`/participant/translation/request` allows 60 requests per minute per IP on
each API instance, including challenge follow-ups. Admission for new work
has a separate shared limit of 20 per minute per requester. Concurrent
readers can each spend quota before their requests converge on the same
revision and language. Honor `Retry-After` on 429 and wait for a new user
action. The [worker](../content-translation-worker/README.md) also scans
PostgreSQL, so a failed Valkey wakeup after a committed edit only delays work.

### Project survey translations

Project surveys start empty on the first upgrade from V0118.2. Survey and
language settings changes schedule translation of current question wording
for the project's languages and eligible activity overrides. Each page
checks its own language policy before displaying a translation.

### AI Suggestions for Seed Statements

On the Add Seed Statements page, authors can ask a model for statements drawn from the conversation's title and description (`POST /api/v1/conversation/seed/generate`). The request also carries the statements already on the page, both those the author wrote and the suggestions shown before, so that new suggestions differ from them; suggestions repeating one of them are dropped. A description over the limits that apply when publishing (5,000 characters) is refused before any model call. Code: `src/service/seedSuggestion*.ts`. How the prompt was chosen and evaluated: `experiments/initiatives/seed-opinions/seed-opinions-description.md`.

- **Model**: Mistral Large 3 on AWS Bedrock (Converse API). The API reuses the existing AWS credentials/profile or workload IAM role and checks credential resolution at startup when enabled. The role needs `bedrock:InvokeModel` for `AI_SUGGESTIONS_BEDROCK_MODEL_ID` in `AI_SUGGESTIONS_BEDROCK_REGION` (default `us-east-1`). Credential resolution does not verify model permissions; verify those in the deployment's IAM policy.
- **Source**: `AI_SUGGESTIONS_SOURCE=bedrock`, or `simulated` for canned answers with no model call. Production refuses `simulated`. With `simulated`, the keywords `simulate:not-confident`, `simulate:failure` and `simulate:slow` in the conversation title select the other cases.
- **Access**: `AI_SUGGESTIONS_ENABLED` is off by default. Svelte requests require access to edit the Mapping draft; the Vue endpoint retains its signed account and organization membership checks. The Vue frontend's `VITE_AI_SUGGESTIONS_ENABLED` controls whether its button is shown.
- **Abuse protection**: all three generation endpoints use the [Managed widget](#cloudflare-turnstile) with action `ai_seed_suggestions`; phone and translation tokens cannot authorize generation. Production requires Turnstile and an available `QUEUE_VALKEY_URL`. Organization access checks current membership on the writer.
- **Tuning**: `AI_SUGGESTIONS_TEMPERATURE` (0.3), `AI_SUGGESTIONS_TIMEOUT_MS` (30000, maximum 60000) and `AI_SUGGESTIONS_PROMPT` (replaces the base system prompt; prioritization-specific instructions are appended for ranking conversations). Generations are limited to 5 per minute per user across API instances using Valkey; only non-production can use the in-process fallback. The usage endpoint is limited to 30 per minute per user. A stalled Bedrock attempt is retried once after 12 seconds within the overall deadline; SDK retries are disabled. Disconnects cancel model requests. The frontend uses a 90-second long-running request timeout.
- **Usage**: privacy-filtered structured logs use the static `AGORA_AI_SUGGESTION_EVENT` message and a `seedSuggestion` object containing approved identifiers, source, duration, outcome and confidence. No title, description, provider error text or suggestion text is logged. Added events require an issued suggestion matching the user, draft and generation, and are counted once. Issuance identifiers expire after 24 hours and are ephemeral; this metric records acceptance into the draft, not publication. Locally: `rg AGORA_AI_SUGGESTION_EVENT .local/logs/latest/api.log`.
- **Switching off**: set `AI_SUGGESTIONS_ENABLED=false` (and `VITE_AI_SUGGESTIONS_ENABLED=false` to hide the button).

### Shared AI allowance

Standalone seed suggestions (including legacy clients) and Gathering → Mapping
use the same personal allowance across projects and organizations. Only the
account initiating a request is charged. Automatic retries keep that account;
an explicit retry by a different facilitator charges that facilitator for new
calls only. Reading or editing a review costs nothing. Signed
`POST /api/v1/conversation/ai/usage` with `{}` returns the caller's percentage
used and when the next portion becomes available. Settings → AI usage shows
this information. Other facilitators can retry a failed generation without
seeing a personal allowance failure reason.

**Before enabling paid generation**, apply V0133 and provision the `bedrock`
row in `ai_budget_policy` on the primary. Choose an operation ceiling, a rolling
30-day personal allowance and a platform ceiling per UTC calendar month. All
three use integer millionths of a US dollar; `1_000_000` represents USD 1.
Missing policy or unpriced model/region blocks paid calls. The separate
`simulated` policy is initialized automatically for local testing.

```sql
-- psql variables supplied by the operator; no default spending authorization
INSERT INTO ai_budget_policy (provider, operation_micros, user_micros, platform_micros)
VALUES ('bedrock', :operation_micros, :user_micros, :platform_micros)
ON CONFLICT (provider) DO UPDATE SET
    operation_micros = excluded.operation_micros,
    user_micros = excluded.user_micros,
    platform_micros = excluded.platform_micros;
```

`src/service/aiPricing.ts` uses standard on-demand prices in
[N. Virginia](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrock/current/us-east-1/index.json)
for Mistral Large 3 and Nova Micro and in
[Ireland](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrock/current/eu-west-1/index.json)
for Qwen3 32B. Review prices before changing models or
regions. `ai_usage` stores amounts and token counts, never prompts or responses.
Reservations cover the next call and a forecast for later turns. Every call,
including continuations and retries, must fit the current personal, operation
and platform limits. If the estimate rises above a limit, generation stops
before the next call. The API and worker reserve each dispatch before
contacting Bedrock and settle from `Converse.usage` before parsing the
answer. A timeout or missing usage retains the dispatch debit. Unspent holds
are released at completion, replacement or terminal failure and expire after
a crash. These are application cost estimates, not an AWS invoice.

### Gathering → Mapping seed suggestions

Saving a linked Mapping draft commits its selected Gathering response versions and enqueues a generation together. Reading the picker or draft does not enqueue work. The worker reads complete responses in field order, checkpoints extraction in PostgreSQL, and attaches unaccepted suggestions to the latest draft. Reordering the same pins preserves the review. A replaced selection fences off the old worker. Read the draft after a lost save reply; `/api/v1/conversation/draft/retry-mapping-generation` takes the draft ID, expected revision, and failed generation ID.

`GATHERING_TO_POLIS_ENABLED` defaults to `true` on the API. Authorized
facilitators can generate suggestions from both **Everyone** and
**Facilitators only** Gatherings. The worker sends selected responses to
the configured provider in either case. Visibility controls participant
browsing. The worker rechecks facilitator access and response eligibility.

Production requires Turnstile when generation is enabled.
Creating a job or manually restarting a failed job returns HTTP 428 before
committing any draft or job changes. Only then obtain a `gathering_to_mapping`
token and sign the same request again with `x-turnstile-token`. Verification
runs outside database locks; the transaction rechecks access and draft state.
Ordinary saves, unchanged or reordered selections, local excerpts, joining
queued work and the worker's own retries need no challenge. An older draft
with only pinned responses gets local excerpts on save, even when AI is
enabled. Disabling asynchronous generation also blocks manual retries of
previously failed jobs.

This is a separate workflow from the interactive `ai_seed_suggestions` action.
Queue admission is limited to five new jobs per requester per minute,
including retired jobs. No separate daily project or account count applies.

Run `make dev-api` and `make dev-gathering-to-polis-worker` after the local database has completed the [coordinated upgrade](database/flyway/COORDINATED_UPGRADE.md). Both targets select the simulated provider; no AWS credentials or model calls are needed with the local PostgreSQL connection string. Select a worker scenario with `make dev-gathering-to-polis-worker SCENARIO=retry-then-success`. Available scenarios: `success`, `empty`, `slow`, `retry-then-success`, `always-retry`, `unknown-outcome` (loses a writer reply after extraction), `invalid-output`, `truncated` (forces a multi-response extraction to split), and `permanent-failure`. Simulated text exercises the workflow; it does not measure model quality.

Production Compose starts the worker by default. It runs as its own process from the API package (`pnpm start:gathering-to-polis-worker` after building). It uses the shared database configuration and only claims jobs for its configured `GATHERING_TO_POLIS_PROVIDER`. For Bedrock, use `bedrock` on both processes. The API snapshots the model IDs when queuing a job; the worker selects the regions at dispatch.

| Stages | API setting and default | Worker setting and default |
| --- | --- | --- |
| Extraction, writing, omissions and repairs | `AI_SUGGESTIONS_BEDROCK_MODEL_ID=mistral.mistral-large-3-675b-instruct` | `AI_SUGGESTIONS_BEDROCK_REGION=us-east-1` |
| Checks and rechecks | `GATHERING_TO_POLIS_CHECK_MODEL=qwen.qwen3-32b-v1:0` | `GATHERING_TO_POLIS_CHECK_REGION=eu-west-1` |

The writer receives selected responses in Virginia. The checker receives the complete responses referenced by each candidate in Ireland. Grant the worker `bedrock:InvokeModel` on both regional models. Drain jobs using previous model IDs before changing regions: an unpriced model/region pair blocks the whole job. A timeout after dispatch may incur a second charge on retry.

Each generation has a 24-hour dispatch window, up to 256 model calls and eight
attempts, subject to the [shared allowance](#shared-ai-allowance). The old
`reserved_tokens` byte counter remains a diagnostic, not a spending limit.
Stop old workers before starting metered workers. Past byte counters are
not converted to money. The model uses the Gathering title, body and fields
with generic Polis instructions, independent of a placeholder Mapping title.
The preferred opening set is 8–15 independently votable statements, with
fewer or more when the evidence warrants it (at most 40).

Before dispatch, the worker sizes outstanding extraction batches and mandatory checks against the originals. It reuses the initial reads, accounts for saved and split batches, and updates its forecast as evidence and suggested statements arrive. Admission does not guarantee completion. The linked draft review reports `mappingGeneration.canRetry` from current server eligibility. Reordering the same response versions retains the job; changing the selection replaces the linked review, including edited or accepted suggestions.

Set `GATHERING_TO_POLIS_ENABLED=false` on the API during upgrade preparation or to stop new jobs and manual retries. New selections then use local excerpts without a model call or challenge. Existing reviews remain readable and the worker can finish queued jobs. Apply the coordinated upgrade (including the provider-specific claim index) and replace old draft writers before accepting new jobs.

For the Gathering → Mapping quality benchmark, run `pnpm exec tsx scripts/benchmark-gathering-to-polis.ts` in `services/api`. It defaults to simulation and needs no database. `--bedrock` uses only the script's fixed synthetic responses and requires all four model and region settings in the table above to be set explicitly. Compare the statements against the fixed rubric. The report separates conservative reservations from Bedrock-reported input/output tokens by model and region. A missing provider reply has no usage report.

Two simulation-only modes use the same command:

- `--library` exercises conflicting conditions, minority choices, an embedded instruction and an existing manual statement across four languages. The rubric stays out of the model input. The canned provider copies excerpts and approves them; score meaning against the original responses, not its verdicts.
- `--matrix` runs 30 deterministic workloads. For each of 10, 100 and 1,000 responses it varies one factor from 250 English code points in one field: total length (50 to 5,000), fields (1, 3, 6), or language (English, French, Japanese, Arabic, mixed). Compare calls, simulated micro-USD, reserved units by stage, reads and checkpoint bytes across runs. The simulated operation ceiling applies independently to each workload. Budget exhaustion records the first blocked stage. Times and peak RSS are local process measurements; reads and checkpoints are in memory. Token counts are synthetic. The simulator does not model network latency, output truncation, retries or quality in this mode. Neither flag can be combined with `--bedrock`.

The read-only `list-linked-conversations` response includes `sourceLanguageCode` when the published source's current content has a known language. For Gathering → Mapping, this previews the default for suggested statements. Saving the selection snapshots the Gathering's then-current detected language. If it is unknown, the worker omits the output-language instruction and lets the model decide. Every selected response is included regardless of language.

The generation worker logs claims, expired lease reclaims, committed retries and terminal outcomes. `queueWaitMs` is time past the attempt's scheduled availability (lease expiry for a reclaim). `ageMs` is total time since enqueue, including offline periods and earlier attempts. `calls` and `reservedTokens` are cumulative diagnostics. No prompt, response, model output or account identifier is needed for these events.

### LLM Integration

LLM Integration cannot be tested locally by design, since it relies on an external cloud service and running a model locally is expensive.

To visualize how it works, checkout the staging environment.

### Conversation exports

Set `EXPORT_CONVOS_AWS_S3_BUCKET_NAME` and `EXPORT_CONVOS_AWS_S3_REGION` on both
the API and the export worker. See [worker deployment](../export-worker/README.md#production-rollout)
for S3 permissions and retention, and the [API configuration schema](src/app.ts)
for `EXPORT_CONVOS_*` defaults.

The API signs download links for five minutes by default, capped by the
export's remaining lifetime. Set `EXPORT_CONVOS_S3_PRESIGNED_URL_EXPIRY_SECONDS`
on the API to override this. Link expiry is separate from S3 file retention.
Signed links instruct S3 to return `Cache-Control: private, no-store` on
the download itself.

### Project Document Storage

Project documents use a dedicated private S3 bucket. Do not reuse the
conversation export bucket: export lifecycle rules delete objects after 30
days, while project documents remain available until an administrator removes
them.

Create one bucket per deployment environment, enable S3 Block Public Access
and default encryption, and leave static website hosting disabled. Do not add
an expiry lifecycle rule for the `projects/` prefix.

Configure the API deployment with:

```bash
PROJECT_DOCUMENTS_AWS_S3_REGION=us-east-1
PROJECT_DOCUMENTS_AWS_S3_BUCKET_NAME=agora-project-documents-production
PROJECT_DOCUMENTS_S3_PRESIGNED_URL_EXPIRY_SECONDS=300
```

The API role needs the following policy, with the bucket name changed for the
deployment environment:

```json
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Effect": "Allow",
            "Action": "s3:ListBucket",
            "Resource": "arn:aws:s3:::agora-project-documents-production"
        },
        {
            "Effect": "Allow",
            "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
            "Resource": "arn:aws:s3:::agora-project-documents-production/projects/*"
        }
    ]
}
```

The API uploads objects under
`projects/<project-id>/documents/<document-id>/participant` and
`projects/<project-id>/documents/<document-id>/owner`. S3 remains private; the
API checks access before issuing a short-lived presigned download URL. The API
also checks bucket access during startup when both project-document S3
variables are configured.

Project and project-conversation responses contain `documents[].versions` with a
required `participant` entry and an optional `owner` entry. Owner metadata is
included only for a verified, eligible requester with `project_update` capability.
Each version carries its literal audience and content type. Owners can access
both versions independently; the owner file never replaces the participant file.
Document access requests must specify `audience: "participant" | "owner"`, and
authorization is checked again before signing that exact file. A missing owner
file returns 404 rather than falling back to the participant version.

HTML uploads are normalized using `parse5` before storage. A CSP at the start of
`<head>` permits only the uploaded inline scripts by SHA-256 hash, blocks inline
event-handler attributes, and restricts external resources and network APIs.
Inline styles and embedded data images/fonts remain available. Declarative
external links and refresh redirects are removed. Interactive reports run with
`sandbox="allow-scripts"`, never `allow-same-origin`, forms, or popups. Email
previews remain script-free. PDF previews use the native browser viewer.

Only trusted reports should be uploaded: an authorized script can still navigate
its own iframe, so these restrictions are not a guarantee of zero network egress.
The database's `html_scripts_enabled` flag defaults to false. Existing HTML stays
script-free until reuploaded through the new normalization path. Uploads support
50 MiB per file (including the normalized policy); owner downloads receive an
`-owner` filename suffix to distinguish them from participant downloads. Uploading
both versions can total 100 MiB plus multipart overhead, so the reverse proxy's
request-body limit must accommodate the combined request.

### Managed public images

Set `MANAGED_MEDIA_S3_BUCKET` and (if not supplied by AWS configuration)
`MANAGED_MEDIA_S3_REGION`. Use a dedicated private bucket per environment with
public access blocked and default encryption. The API role needs `s3:PutObject`
and `s3:GetObject` on `managed-images/*`. Do not expire current objects by age.
Use an unversioned bucket if the cleanup job is expected to fully erase an
object with one delete; versioned buckets retain old versions unless separately
configured. Deploy the media schema before enabling API uploads or cleanup.

For project banners, apply the coordinated upgrade and upgrade the managed-image cleanup job
before deploying the banner API. Older cleanup jobs do not recognize project
banner attachments and can reclaim an image that is still in use.

The browser sends bounded image uploads to Fastify; only decoded and re-encoded
WebP reaches S3. Publishing attaches the uploaded image in PostgreSQL. The
opaque `/api/v1/media/images/…` URL on the configured API origin serves only
images still in use, including to signed-out visitors. Existing URLs are left
in place; no legacy bucket data is migrated or removed. If uploads are not
configured, text editing remains available. Run the separate
[managed image job](../deletion-worker/README.md#managed-images) to reclaim
unused files.

## Test

```bash
# unit tests
pnpm run test
```

## Troubleshooting

### "Backend is stale" / Requests pending in development

If you observe that backend requests are hanging or the UI reports the backend is "stale" while running locally, you likely hit the **browser's connection limit**.

- **Cause:** Browsers limit the number of persistent connections per domain (typically 6 for HTTP/1.1).
- **Context:** The local dev server runs on HTTP/1.1. Since each app tab opens a persistent SSE connection for notifications, opening **6 or more tabs** consumes all available sockets. Subsequent requests from any tab will queue indefinitely.
- **Solution:**
    - Close unused tabs (keep open tabs < 6).
    - Use a different browser (Chrome, Firefox, Safari each have their own pool).
    - Access the app via `127.0.0.1` for a second set of connections (treated as a different origin than `localhost`).
- **Note:** This issue does not affect staging/production environments that use HTTP/2 (which supports multiplexing).

## License

[AGPL-3.0-only](COPYING).
