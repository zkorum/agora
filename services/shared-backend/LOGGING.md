# Privacy-minimized TypeScript backend logging

The canonical implementation is `src/logPrivacy.ts`. It is synced into the API,
Conversation Email Updates and deletion workers with `make sync-ts-backend`. Edit the
canonical source, not generated service copies.
See the [production runbook](../../scripts/infra/OBSERVABILITY.md) for examples,
deployment steps, Logs Insights queries and monitoring gaps.

## Rule for new logs

Use the configured privacy-aware logger and typed events (`logApiError`
in the API; structured events in the email-update worker). Supply only approved
structured metadata and reviewed static messages. Add new fields/messages to the
explicit policy rather than embedding runtime text or creating an unrestricted
logger. Preserve the privacy hooks on child loggers and test the emitted output.

## Processing model

1. **Project metadata:** `createLogFieldProjector` compiles a reusable schema projector that reads only explicitly declared data
   properties and parses each field through its Zod schema. Unknown fields,
   invalid values, accessors, and arbitrary nested content are omitted. A malformed
   field does not discard valid neighboring fields.
2. **Project errors:** `toLogError` retains approved error types/codes, status codes,
   and at most four causes. `frames` and a readable `stack` preserve bounded first-party,
   Node runtime, and local dependency locations without absolute installation paths.
   Known error codes receive actionable descriptions (for example, `EADDRINUSE`
   becomes `Address is already in use`). Reviewed `errorMessageTemplates` preserve
   source-controlled exception messages and replace runtime substitutions with
   `[value]`. Unreviewed messages, request/response configuration, SQL, and private
   values remain omitted. Native stack accessors are recognized without calling
   arbitrary custom getters. Stack text is rebuilt from projected fields at the final
   write boundary rather than trusting a previously serialized stack string.
3. **Project messages:** the API admits reviewed messages/templates from
   `services/api/src/logging/messages.ts`. Template substitutions become `[value]`;
   interpolation arguments never reach Pino. Unknown messages become
   `Application event`. Register useful new messages explicitly or use a typed
   event; never add runtime/provider/user text to the template list.
4. **Final output projection:** `sanitizeLogOutput` uses Pino's supported
   `hooks.streamWrite` boundary to project the complete JSON record before any
   destination or transport receives it. This is necessary because Pino resets
   binding formatters on child loggers. Unknown child bindings, `setBindings`
   additions, and message prefixes must not bypass the output policy.
5. **Native redaction:** Pino's `redact` configuration removes known secret fields
   as an additional backstop. It is not a substitute for the schema projections.

Sanitization catches malformed input and emits a fixed failure event without
including the original data. Stack input, cause chains, message length, and final
record size are bounded. The emitted envelope retains level and timestamp.
Objects supplied by callers are not mutated.

## Dependency failures

Use `dependencyCall({dependency, operation, purpose, region, run})` at the
actual SDK boundary, or `identifyFailure` in an existing catch before converting
the error into a domain result. These functions preserve error identity, causes
and SDK retry semantics. A private weak map carries the innermost known operation
on each exception. Project errors **before** crossing a serialization boundary.
`src/dependencyDiagnostics.ts` owns the permitted values and classifications.

- The attempted operation, content mode and purpose come from source code.
  `deniedAction` comes only from a recognized denial code with an explicit,
  allowlisted action in a bounded denial clause. Never emit the underlying
  sentence. `deniedResource` is a kind, not a name. Absence means unknown.
- `awsRequestId` accepts UUIDs and, for S3, 16 uppercase alphanumeric characters.
  No extended IDs, principals, account IDs, ARNs, object keys or headers.
  `sdkAttempts` includes the initial call; `sdkRetryDelayMs` is SDK delay,
  not the application retry decision. gRPC and Twilio codes are operation-scoped.
- `src/processFailure.ts` is an executable-only first import. It emits a synchronous
  privacy-projected fatal record and exits nonzero on uncaught errors, including
  environment validation before the application logger exists. Configuration
  areas are coarse hints from the first issue, never configuration values.
  The deletion worker uses the same projection, reporting at most one example
  exception per managed-image sweep. Do not log deletion journals or identities.

## API integration

`services/api/src/logging/privacy.ts` creates the API policy and registers actual
Fastify route templates through `onRoute`. Request logs contain the HTTP method
and registered route template, not raw URLs, queries, host headers, IPs, user
agents, cookies, or bodies. Unmatched/unresolved routes use `[unmatched]`; the
implementation never falls back to a raw URL. Response logs retain status codes.

The metadata allowlist includes counts/timings and selected pseudonymous user
UUIDs, conversation identifiers, and generated request IDs for correlation.
**These logs are privacy-minimized, not anonymous.** The presence of an allowed
field is not proof that its collection is needed for every event; select the
minimum context required at the call site.

For new error events, use `logApiError` and its typed discriminated-union input:

```typescript
logApiError({
    logger: log,
    level: "warn",
    event: {
        event: "email_deliverability_check_failed",
        provider: "reacher",
    },
    error,
});
```

The raw error is projected by the configured logger. Existing Pino overloads such
as `log.error(error)` and `log.error({ err: error }, message)` are also handled;
the error's message must not leak into the top-level `msg` field.

Register useful first-party exception messages in `errorMessageTemplates` in
`services/api/src/logging/messages.ts`. Use separate template parts around runtime
values; do not register provider bodies, SQL, or user text. API startup failures use
`server_start_failed`, and a successful listener emits `server_ready`, so failed
startup is distinguishable from an idle server.

Ranking `AGORA_LOAD_EVENT` records have a dedicated schema. Approved event names,
outcomes, correlation IDs, and numeric performance metadata are retained; extra
metadata is removed. Malformed markers are replaced with a generic event rather
than being forwarded as raw JSON.

Drizzle debug logs emit a database-query event and parameter count. Neither the
SQL statement nor parameter values are logged, including statements containing
inline literals. Existing SQL logging flags still gate the diagnostic event.

Fastify response serialization failures include the first Zod issue in the
error summary and stack, for example `projects[].projectSlugId invalid_format
(expected 7-character identifier)`. Only reviewed field names, issue codes and
expectations are retained. Array indices become `[]` and unknown keys become
`[field]`. Raw values, patterns and validation messages are omitted.

## Conversation Email Updates worker

The worker retains its existing schema-derived structured-event model and error
categories. It reuses the shared field/output projection for persistent context
and final output. Its service/environment/worker identity and approved delivery
event fields remain available. The development exercise uses this same logger.

Exception diagnostics are produced and re-projected by the same shared
`createLogErrorProjector` used by the API. The worker's `diagnostics.kind`
distinguishes an actual `exception` (with required shared diagnostics) from a
`provider_result` that has no exception stack. Its retry/category classification
remains service-specific; stack parsing and message redaction are not duplicated.

Never place recipient information, tokens, bodies, or raw provider responses in
logger bindings. Do not override the privacy hooks/serializers in a child logger
or introduce a separate unrestricted logger.

## Boundaries

This component applies to configured TypeScript backend Pino loggers. Python
logging, direct console/stdout output, frontend/Sentry events, reverse-proxy logs,
and provider logs have separate emission paths and policies. Sanitizing at the
Pino boundary does not modify those paths or retroactively erase existing logs.

The frontend already has dedicated Sentry event/replay projections. Infrastructure
and Python logging must be reviewed through their own integrations before making
an all-services privacy guarantee. No prototype/global monkey patches or logging
message code-generation step are used by this component.

The Python workers use `services/shared-analysis-worker/src/agora_analysis_worker_shared/diagnostics.py`.
Run `make sync-python-logging` for the four standalone workers. The handler
filters out SDK logger namespaces and emits single-line records, replacing
exception traces with reviewed types, provider facts and bounded local file/line
locations. Use `error_summary` at catches, including when a provider failure
becomes a fallback result. Never interpolate exception strings or untrusted
values: the formatter cannot undo an already formatted string. Python's existing
database helper additionally permits constrained schema identifiers. Check
`services/shared-analysis-worker/tests/test_logging_utils.py` with pytest.

## Verification

Regression tests inspect actual emitted JSON using synthetic private values in
Axios and Drizzle errors, nested causes, unknown metadata, formatted/interpolated
messages, logger bindings, and token-bearing URLs. They also check useful route,
status, count, and performance fields, non-mutating behavior, malformed inputs,
and bounded stack/cause handling.

```bash
# From services/shared-backend
pnpm test src/logPrivacy.test.ts src/logger.test.ts

# From services/api
pnpm typecheck
pnpm exec vitest run src/logging/privacy.test.ts src/shared-backend/logPrivacy.test.ts

# From services/conversation-email-update-worker
pnpm typecheck
pnpm exec vitest run src/logger.test.ts src/observability.test.ts
```

## Performance

Schema projectors and message templates are compiled once, absent fields are
skipped, and worker events are selected by discriminator. Unused exports,
redundant error/message processing, and the obsolete SQL-format branch were
removed. The final output privacy guard remains enabled.

Local measurements against `cfa48e4e` on Node 24.14.1 / Apple M3 Max:

| Path                       | p50 µs/log before → after | Sampled allocated B/log before → after |
| -------------------------- | ------------------------: | -------------------------------------: |
| API metadata               |              17.60 → 3.37 |                         27,541 → 5,089 |
| API request                |             121.72 → 6.77 |                       313,184 → 13,353 |
| API error                  |             76.30 → 11.34 |                       177,338 → 22,840 |
| Worker late-position event |             903.05 → 4.21 |                        567,938 → 9,628 |

The counting-sink benchmark uses 2,000 warm-up operations and 10,000 timed
operations in 250-operation batches. Percentiles describe batch-mean time per
log, not HTTP or individual-log tail latency. Allocations are separately sampled
over 5,000 operations with Node's heap profiler, including objects collected by
GC; they are statistical estimates. Disk/network/pretty-output costs are excluded.
The final parse/project/stringify guard costs about 2.24 µs per sparse metadata
log; the harness's no-write-hook variant is an unsafe diagnostic, not a deployment
option.

```bash
# From services/api
NODE_ENV=test node --expose-gc --import tsx ../shared-backend/benchmarks/logPrivacy.ts
```

References: [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html),
[Fastify logging](https://fastify.dev/docs/latest/Reference/Logging/), and
[Pino logger options](https://github.com/pinojs/pino/blob/main/docs/api.md).
