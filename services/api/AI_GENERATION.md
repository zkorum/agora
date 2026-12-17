# AI generation

## AI Suggestions for Seed Statements

On the Add Seed Statements page, authors can ask a model for statements drawn from the conversation's title and description (`POST /api/v1/conversation/seed/generate`). The request also carries the statements already on the page, both those the author wrote and the suggestions shown before, so that new suggestions differ from them; suggestions repeating one of them are dropped. A description over the limits that apply when publishing (5,000 characters) is refused before any model call. Code: `src/service/seedSuggestion*.ts`. How the prompt was chosen and evaluated: `experiments/initiatives/seed-opinions/seed-opinions-description.md`.

- **Model**: Mistral Large 3 on AWS Bedrock (Converse API). The API reuses the existing AWS credentials/profile or workload IAM role and checks credential resolution at startup when enabled. The role needs `bedrock:InvokeModel` for `AI_SUGGESTIONS_BEDROCK_MODEL_ID` in `AI_SUGGESTIONS_BEDROCK_REGION` (default `us-east-1`). Credential resolution does not verify model permissions; verify those in the deployment's IAM policy.
- **Source**: Development and tests use `simulated`; staging and production use `bedrock`. Omit `AI_SUGGESTIONS_SOURCE` to use the environment's provider. A conflicting setting fails startup. With `simulated`, the keywords `simulate:not-confident`, `simulate:failure` and `simulate:slow` in the conversation title select the other cases.
- **Access**: `AI_SUGGESTIONS_ENABLED` is off by default. Svelte requests require access to edit the Mapping draft; the Vue endpoint retains its signed account and organization membership checks. The Vue frontend's `VITE_AI_SUGGESTIONS_ENABLED` controls whether its button is shown.
- **Abuse protection**: all three generation endpoints use the [Managed widget](AUTHENTICATION.md#cloudflare-turnstile) with action `ai_seed_suggestions`; phone and translation tokens cannot authorize generation. Production requires Turnstile and an available `QUEUE_VALKEY_URL`. Organization access checks current membership on the writer.
- **Tuning**: `AI_SUGGESTIONS_TEMPERATURE` (0.3), `AI_SUGGESTIONS_TIMEOUT_MS` (30000, maximum 60000) and `AI_SUGGESTIONS_PROMPT` (replaces the base system prompt; prioritization-specific instructions are appended for ranking conversations). Generations are limited to 5 per minute per user across API instances using Valkey; only simulated generation can use the in-process fallback. The usage endpoint is limited to 30 per minute per user. A stalled Bedrock attempt is retried once after 12 seconds within the overall deadline; SDK retries are disabled. Disconnects cancel model requests. The frontend uses a 90-second long-running request timeout.
- **Usage**: privacy-filtered structured logs use the static `AGORA_AI_SUGGESTION_EVENT` message and a `seedSuggestion` object containing approved identifiers, source, duration, outcome and confidence. No title, description, provider error text or suggestion text is logged. Added events require an issued suggestion matching the user, draft and generation, and are counted once. Issuance identifiers expire after 24 hours and are ephemeral; this metric records acceptance into the draft, not publication. Locally: `rg AGORA_AI_SUGGESTION_EVENT .local/logs/latest/api.log`.
- **Switching off**: set `AI_SUGGESTIONS_ENABLED=false` (and `VITE_AI_SUGGESTIONS_ENABLED=false` to hide the button).

## Shared AI allowance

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

## Gathering → Mapping seed suggestions

Saving a linked Mapping draft commits its selected Gathering response versions and enqueues a generation together. Reading the picker or draft does not enqueue work. The worker reads complete responses in field order, checkpoints extraction in PostgreSQL, and attaches unaccepted suggestions to the latest draft. Reordering the same pins preserves the review. A replaced selection fences off the old worker. Read the draft after a lost save reply; `/api/v1/conversation/draft/retry-mapping-generation` takes the draft ID, expected revision, and failed generation ID.

`GATHERING_TO_POLIS_ENABLED` defaults to `true` in development and production and `false` in staging. Authorized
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

After [migrating the local database](database/flyway/README.md), run `make dev-api` and `make dev-gathering-to-polis-worker`. Both targets select the simulated provider; no AWS credentials or model calls are needed with the local PostgreSQL connection string. Select a worker scenario with `make dev-gathering-to-polis-worker SCENARIO=retry-then-success`. Available scenarios: `success`, `empty`, `slow`, `retry-then-success`, `always-retry`, `unknown-outcome` (loses a writer reply after extraction), `invalid-output`, `truncated` (forces a multi-response extraction to split), and `permanent-failure`. Simulated text exercises the workflow; it does not measure model quality.

Production Compose starts the worker by default. It runs as its own process from the API package (`pnpm start:gathering-to-polis-worker` after building). It uses the shared database configuration and only claims jobs for its configured `GATHERING_TO_POLIS_PROVIDER`. The API selects `bedrock` in production and staging. The worker requires an explicit `bedrock` setting and resolves AWS credentials before claiming jobs. Staging requires `GATHERING_TO_POLIS_ENABLED=true` to opt in; both environments require Turnstile for generation. The API snapshots the model IDs when queuing a job; the worker selects the regions at dispatch.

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
