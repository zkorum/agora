# Back API (@zkorum/agora-api)

## Installation

We need `jq` for the custom renaming `scripts/`.

```bash
sudo apt install jq
pnpm install
```

## Starting or creating the database

We use drizzle as ORM, drizzle-kit to generate migration files from drizzle schema, and flyway for actually migrating the PostgreSQL database. You can also use `pnpm drizzle-kit --help` for more commands.

Start by using `env.example` and `database/flyway/flyway.conf.example` to configure conf files `.env` and `flyway.conf`.

Note that the `CONNECTION_STRING` and `flyway.password` variables should be determined by the values you have in the docker-compose.yml file.

Run a local PostgreSQL instance:

```bash
docker compose up -d
```

Acces pgadmin on `http://localhost:5050`. Note that Email/Username and password are defined in the docker-compose.yml file

Prepare the databse migration:

```bash
pnpm run db:generate
```

Warning: do not use `pnpm drizzle-it generate:pg` directly! We use Flyway to migrate the DB, but Flyway requires special naming convention for the `.sql` migration files, so this generate step rename the files that drizzle generates. There is an [opened issue](https://github.com/drizzle-team/drizzle-orm/issues/852#issuecomment-1646238813) in Drizzle repo to enable customizing filenames directly in drizzle-kit config.

Potentially modify generated `.sql` files before actually migrating.

Migrate the PostgreSQL schema according to `flyway.conf` config:

```bash
pnpm run db:migrate
```

At this stage, you should have a docker container running, have access to the the pgadmin home page and have a with correct schema's.

## Running the api

```bash
# Development with fail-closed Email Updates defaults
pnpm start:dev

# Normal repository development with Email Updates and its SNS simulator enabled
make dev-api

# production mode
pnpm build && pnpm start
```

`make dev-api` explicitly sets `NODE_ENV=development`, enables Conversation
Email Updates, disables its kill switch, and enables the development-only SNS
simulator. Direct API startup keeps the application defaults: Email Updates
disabled, kill switch active, and simulator disabled. The API rejects simulator
startup outside development, so production and staging must configure their
delivery gates explicitly and cannot inherit the local simulator behavior.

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

To grant a user moderator status, set the `is_moderator` column to true in the `user` table for the selected user.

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

### AI Suggestions for Seed Statements

On the Add Seed Statements page, authors can ask a model for statements drawn from the conversation's title and description (`POST /api/v1/conversation/seed/generate`). The request also carries the statements already on the page, both those the author wrote and the suggestions shown before, so that new suggestions differ from them; suggestions repeating one of them are dropped. A description over the limits that apply when publishing (5,000 characters) is refused before any model call. Code: `src/service/seedSuggestion*.ts`. How the prompt was chosen and evaluated: `experiments/initiatives/seed-opinions/seed-opinions-description.md`.

- **Model**: Mistral Large 3 on AWS Bedrock (Converse API). The API reuses the existing AWS credentials/profile or workload IAM role and checks credential resolution at startup when enabled. The role needs `bedrock:InvokeModel` for `AI_SUGGESTIONS_BEDROCK_MODEL_ID` in `AI_SUGGESTIONS_BEDROCK_REGION` (default `us-east-1`). Credential resolution does not verify model permissions; verify those in the deployment's IAM policy.
- **Source**: `AI_SUGGESTIONS_SOURCE=bedrock`, or `simulated` for canned answers with no model call. Production refuses `simulated`. With `simulated`, the keywords `simulate:not-confident`, `simulate:failure` and `simulate:slow` in the conversation title select the other cases.
- **Access**: `AI_SUGGESTIONS_ENABLED` (off by default), `IS_AI_SUGGESTIONS_ORG_ONLY`, `AI_SUGGESTIONS_ALLOWED_ORGS` and `AI_SUGGESTIONS_ALLOWED_USERS`, checked with `checkFeatureAccess`. The frontend's `VITE_AI_SUGGESTIONS_ENABLED` only shows the button; keep both in step.
- **Abuse protection**: generation uses the shared `TURNSTILE_ENABLED`, `TURNSTILE_SECRET_KEY`, `TURNSTILE_ALLOWED_HOSTNAMES` and frontend `VITE_TURNSTILE_SITE_KEY`. Its action is `ai_seed_suggestions`; phone tokens cannot authorize generation. Production requires Turnstile and an available `QUEUE_VALKEY_URL`. Organization access checks current membership on the writer.
- **Tuning**: `AI_SUGGESTIONS_TEMPERATURE` (0.3), `AI_SUGGESTIONS_TIMEOUT_MS` (30000, maximum 60000) and `AI_SUGGESTIONS_PROMPT` (replaces the base system prompt; prioritization-specific instructions are appended for ranking conversations). Generations are limited to 5 per minute per user across API instances using Valkey; only non-production can use the in-process fallback. The usage endpoint is limited to 30 per minute per user. A stalled Bedrock attempt is retried once after 12 seconds within the overall deadline; SDK retries are disabled. Disconnects cancel model requests. The frontend uses a 90-second long-running request timeout.
- **Usage**: privacy-filtered structured logs use the static `AGORA_AI_SUGGESTION_EVENT` message and a `seedSuggestion` object containing approved identifiers, source, duration, outcome and confidence. No title, description, provider error text or suggestion text is logged. Added events require an issued suggestion matching the user, draft and generation, and are counted once. Issuance identifiers expire after 24 hours and are ephemeral; this metric records acceptance into the draft, not publication. Locally: `rg AGORA_AI_SUGGESTION_EVENT .local/logs/latest/api.log`.
- **Configuration rename**: migrate `PHONE_TURNSTILE_*` to `TURNSTILE_*` and `VITE_PHONE_TURNSTILE_SITE_KEY` to `VITE_TURNSTILE_SITE_KEY` when deploying both services. Obsolete names fail validation to prevent silently disabling protection.
- **Switching off**: set `AI_SUGGESTIONS_ENABLED=false` (and `VITE_AI_SUGGESTIONS_ENABLED=false` to hide the button).

### Gathering → Mapping seed suggestions

Saving a linked Mapping draft commits its selected Gathering response versions and enqueues a generation together. Reading the picker or draft does not enqueue work. The worker reads complete responses in field order, checkpoints extraction in PostgreSQL, and attaches unaccepted suggestions to the latest draft. Reordering the same pins preserves the review. A replaced selection fences off the old worker. Read the draft after a lost save reply; `/api/v1/conversation/draft/retry-mapping-generation` takes the draft ID, expected revision, and failed generation ID.

Run `make dev-api` and `make dev-gathering-to-polis-worker` after the local database has completed the [V0120 upgrade](database/flyway/COORDINATED_UPGRADE.md). Both targets select the simulated provider; no AWS credentials or model calls are needed with the local PostgreSQL connection string. Select a worker scenario with `make dev-gathering-to-polis-worker SCENARIO=retry-then-success`. Available scenarios: `success`, `empty`, `slow`, `retry-then-success`, `always-retry`, `unknown-outcome` (loses a writer reply after extraction), `invalid-output`, `truncated` (forces a multi-response extraction to split), and `permanent-failure`. Simulated text exercises the workflow; it does not measure model quality.

The worker runs as its own process from the API package (`pnpm start:gathering-to-polis-worker` after building). It uses the shared database configuration and only claims jobs for its configured `GATHERING_TO_POLIS_PROVIDER`. For Bedrock, use `bedrock` on both processes. The API snapshots `AI_SUGGESTIONS_BEDROCK_MODEL_ID` and `GATHERING_TO_POLIS_CHECK_MODEL`; the worker uses `AI_SUGGESTIONS_BEDROCK_REGION`. Facilitator-only sources are blocked unless the worker explicitly sets `GATHERING_TO_POLIS_ALLOW_PRIVATE=true` under an approved provider/region/retention policy. A timeout after dispatch may incur a second charge on retry.

Each generation has a 24-hour dispatch window, up to 256 model calls, and a cumulative allowance of 2,000,000 estimated tokens. PostgreSQL reserves each request before dispatch, including tool continuations: one unit per serialized UTF-8 input byte, 256 for framing and 4,096 for the output allowance. These are conservative admission units, not provider-reported usage. Retries reuse the same allowance even after a lost reply. When upgrading, stop old workers before starting metered workers; calls already made without token accounting are charged at 102,400 units each. Exhaustion leaves an explicit failure with no partial review.

Outside `make dev-api`, asynchronous enqueue defaults off (`GATHERING_TO_POLIS_ENABLED=false`). Apply the V0120 upgrade (including the provider-specific claim index) and replace old draft writers before enabling it. Existing reviews remain readable. To roll back, disable new enqueue and drain active jobs with compatible readers and the worker in place.

For the Gathering → Mapping quality benchmark, run `pnpm exec tsx scripts/benchmark-gathering-to-polis.ts` in `services/api`. It defaults to simulation and needs no database. `--bedrock` uses only the script's fixed synthetic responses and requires explicit `AI_SUGGESTIONS_BEDROCK_REGION`, `AI_SUGGESTIONS_BEDROCK_MODEL_ID` and `GATHERING_TO_POLIS_CHECK_MODEL` values. Compare the statements against the fixed rubric. The report separates conservative reservations from Bedrock-reported input/output tokens by model; use the selected region's prices for cost estimates. A missing provider reply has no usage report.

The read-only `list-linked-conversations` response includes `sourceLanguageCode` when the published source's current content has a known language. For Gathering → Mapping, this previews the default for suggested statements. Saving the selection snapshots the Gathering's then-current detected language. If it is unknown, the worker omits the output-language instruction and lets the model decide. Every selected response is included regardless of language.

The generation worker logs claims, expired lease reclaims, committed retries and terminal outcomes. `queueWaitMs` is time past the attempt's scheduled availability (lease expiry for a reclaim). `ageMs` is total time since enqueue, including offline periods and earlier attempts. `calls` and `reservedTokens` are cumulative admission counters. No prompt, response, model output or account identifier is needed for these events.

### LLM Integration

LLM Integration cannot be tested locally by design, since it relies on an external cloud service and running a model locally is expensive.

To visualize how it works, checkout the staging environment.

### Conversation exports

Set `EXPORT_CONVOS_AWS_S3_BUCKET_NAME` and `EXPORT_CONVOS_AWS_S3_REGION` on both
the API and the export worker. See [worker deployment](../export-worker/README.md#production-rollout)
for S3 permissions and retention, and the [API configuration schema](src/app.ts)
for `EXPORT_CONVOS_*` defaults.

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
PROJECT_DOCUMENTS_S3_PRESIGNED_URL_EXPIRY_SECONDS=600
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

See [COPYING](COPYING)
