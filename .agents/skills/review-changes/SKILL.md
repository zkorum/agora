---
name: review-changes
description: Review and improve a task's code, configuration, documentation and translations. Use for change reviews, README reviews, simplification or a final pass on correctness, glossary and naming consistency, type safety, security, performance, dead code, loading, navigation, recovery and missing or outdated instructions.
---

# Review changes

Review, fix, and verify by default. For **findings only**, do not edit.
Use the requested diff, commit, or range; otherwise match this task's edits
to the working tree, including staged changes and new files. A file can contain
work from several tasks. If you can't identify the target, ask for it.
Follow the [repository instructions](../../../AGENTS.md) and the owning
service's README.

## How far to refactor

- **Fix the whole problem.** If a better internal type eliminates guards in
  twelve callers, change the type, migrate all twelve, and delete the old path.
  Preserve supported behavior and unrelated edits. File count alone is no
  reason to keep a workaround or ask for approval.
- **Follow the concept beyond the diff.** During ordinary feature work, fixes
  and reviews, you may aggressively rename related internal variables,
  functions, types, props, files and tests to match the glossary, including
  unchanged callers. No separate refactoring request is needed. Check references
  and verify affected consumers. Respect explicit scope limits and preserve
  persisted names, public contracts and URLs unless their migration is in scope.
- **Get confirmation before changing data architecture.** This includes moving
  the source of truth, redesigning persisted relationships, or changing which
  services communicate, what they exchange, or their consistency and delivery
  guarantees.
  Replacing an API-to-worker queue with database polling is such a change.
  If the user hasn't approved that specific design, explain the current and
  proposed flow, the reason, and the migration or compatibility cost. Ask and
  wait before implementing it; continue independent fixes.

## What to look for

1. **Correctness.** Trace a real entry point to the result the user asked for,
   including for older supported data. Where state changes, what gets committed,
   returned, or repeated after a failure, retry, or concurrent request?
2. **Type safety.** Parse untrusted input at the boundary and carry the parsed
   value forward. If a route already parsed a Zod DTO, let the service consume
   it. Fix types that force casts, invented defaults, or repeated guards. Model
   correlated fields with a discriminated union and durable invariants with
   database constraints where expressible.
3. **Clean code.** Give each decision one owner. Reuse an existing function
   when its semantics fit. Remove pass-through helpers, parallel types, mirrored
   state, and speculative options when callers are clearer without them.
   Apply the [no-comments rule](../../../AGENTS.md#no-code-comments): fix
   what made the changed logic need an explanation, then remove the comment.
4. **Security and privacy.** Follow the requesting identity to the resource
   being read or mutated. Parsing proves shape, not permission. Check what the
   changed path exposes in responses, logs, and account-scoped caches.
5. **Performance.** Use call frequency, fan-out, and realistic input sizes to
   identify hot paths. Tune only where a representative baseline shows a cost
   worth fixing. Compare the same workload before and after; don't claim a
   speedup you couldn't measure.
6. **Dead code.** Remove what the change made obsolete, including tests for
   retired behavior. Zero text references don't prove a route, export, or
   queue handler is dead. Check registrations and supported consumers.
7. **Domain names.** Read the [glossary](../../../GLOSSARY.md) and check
   identifiers, fixtures, stories and flow-specific i18n keys against its
   headings. Check translated values against the UI wording. For example,
   use `polis` in code and “Mapping” in English copy. Trace definitions,
   callers, schema, DTOs and UI usage before renaming: a historical alias
   in nearby code can be misleading, and a generic data mapping is unrelated.

## Architecture warnings

Run the [architecture checks](../../../services/README.md#architecture-checks)
for the affected services. Warnings are advisory and can be false positives.
Trace the caller and check the actual cost or risk before deciding:

- Fix verified problems and repeat the probe. For example, count requests
  per item versus per batch and distinguish denied access from results that
  are still being computed.
- Suppress a confirmed false positive at the narrowest reliable scope in the
  checker or its configuration. Explain why the case is safe and test that
  a similar real violation still reports. Avoid line numbers, blanket file
  exclusions and inline lint disables.
- If the same pattern can be safe or risky depending on runtime conditions,
  keep the warning and explain the tradeoff. An import cycle alone does not
  justify a refactor. Do not aim for zero warnings.

## Documentation and configuration

Even when no Markdown changed, ask what someone using a fresh checkout or
upgrading an existing deployment must do differently. Check only affected paths.

- Apply the [documentation rules](../../../AGENTS.md#documentation) to every
  changed Markdown file. What task would become harder if the new text were
  removed? Compare it with existing guides, scripts, code and environment
  examples. Remove redundant material, including unnecessary standalone files.
  Preserve unique prerequisites, safety warnings and recovery steps.
- Search for stale commands, settings, paths and incoming links. Check that
  build and push examples use the right working directory and Docker context
  without assuming access to the project's production infrastructure.
- For changes to settings, defaults or validation, check that affected examples
  are tracked and still valid. Trace values from the launcher or deployment
  manifest to the consuming code.
  Check precedence, unset versus empty values, build versus runtime, and
  compatibility with existing deployments. Keep secrets out of examples,
  client bundles and verification output.
- Verify changed instructions against scripts, schemas and entry points, even
  for text-only edits. Check relative links and anchors. Run safe examples with
  synthetic inputs where practical; inspect production or destructive commands
  without executing them.

## When the change touches these areas

- **Svelte app translations:** If user-facing text or its use changes, follow
  the [locale review rule](../../../AGENTS.md#localization) and
  [review only the affected copy](../../../services/app/LOCALIZATION.md#reviewing-changes).
  Trace changed behavior to labels, help and accessible names even when no
  catalog changed. Skip translation review if the copy and its use are unchanged.
- **SvelteKit / Tailwind:** Follow the Svelte skills and the
  [app's design-system guidance](../../../services/app/README.md#coding-guidelines).
  Look for state that could be `$derived` instead of synchronized by an effect.
  Compose existing `$ui/` controls; style with Tailwind v4 utilities and shared
  tokens. If features duplicate an interaction, put it in the shared control
  and check its keyboard and focus behavior. Keep Bits UI inside its wrappers.
- **Shared and generated code:** Trace generated files to their canonical
  sources. For shared code, start in `services/shared*/src/`.
  Follow the [generation workflow](../../../AGENTS.md#shared-code-and-schema-generation)
  and verify that regenerating the affected outputs reproduces the diff.
  Fix discrepancies in the canonical source or generator.
- **PostgreSQL:** Check that application queries use Drizzle in TypeScript and
  SQLAlchemy in Python workers. For raw SQL, verify why the ORM cannot express
  the operation, how parameters are bound and how results are typed.
  Check [database routing](../../../AGENTS.md#database-queries-and-routing)
  even on infrequent paths. Use the primary or current transaction for
  authorization and freshness; use replicas for lag-tolerant display reads.
  Prefer `.returning()` or known values to a read after a write. On a hot path,
  count round trips and rows/columns fetched versus consumed. Compare per-row
  writes with a set-based update or bounded batches, preserving atomicity and
  accounting for lock duration and replica lag. Before adding a performance
  index, check existing ones, compare plans and timings with and without it,
  and weigh its write cost. `EXPLAIN (ANALYZE, BUFFERS)` executes the statement;
  profile writes on disposable local data.

### Loading, navigation and recovery

Trace the affected journey from the user's action through the API and any
worker back to what the user sees. Check only the cases the change can affect:

- **[Decision ownership](../../../AGENTS.md#decision-ownership):** Does the
  client infer eligibility or required steps from flags or counts? Could an
  existing response carry that decision? Check for unnecessary round trips
  before local interactions. For role checks, distinguish retiring cached
  access after a downgrade from granting a new action. Check the latter
  against the backend's capabilities. For protected actions, try a stale
  decision or skip the preliminary read. Verify the backend enforces current rules
  and the UI handles a changed outcome.
- **Loading and refresh:** Compare a fast visit, a slow first load and a
  cached refresh. Delay one section. Does it keep showing authorized cached
  results while other sections remain usable? Watch for flashes, layout
  shifts, premature empty or sign-in states and lost input.
  Check [local feedback](../../../services/app/src/lib/ui/README.md#loading-and-notifications),
  including paging, accessible announcements and reduced motion.
- **SvelteKit responsiveness:** Compare a click after hover, a quick tap and
  Enter without hovering, each from a cold cache. Delay the API
  response. Does the UI respond immediately and stay usable? If feedback
  lags, check for main-thread work blocking the next paint. Inspect the
  network trace for full reloads, duplicate reads and independent requests
  running in series. Verify that preloading triggers no writes. Revisit the
  destination with a warm cache to check TanStack Query reuse separately
  from route preloading.
- **Navigation:** Try [Back and Forward](../../../services/app/src/routes/README.md#back-and-forward)
  from an in-app visit and a direct link. Check focus, scroll, filters and
  unsaved edits when leaving or dismissing a dialog mid-request.
- **Reads:** Fail the first read and a refresh. Can keyboard users retry
  locally without losing focus? Check offline recovery and reconnect. Preserve
  authorized content during an outage. After access loss or an account switch,
  verify that late replies and Back cannot restore private data.
- **Submissions:** Try repeat activation, rejection, conflict and a lost reply
  after commit. Check optimistic updates against concurrent edits. Once saved,
  fail the refresh: Retry must repeat only the read. Verify the resulting
  state and number of writes.
- **API and workers:** Can a fresh, authorized read confirm the
  [exact operation](../../../services/app/README.md#recovering-uncertain-writes)
  after a concurrent edit? Can the client distinguish denial, throttling and
  outages, respect `Retry-After` and read job status after a missed event?
  Check duplicate delivery and a worker restart after a side effect but
  before recording success.

Use [targeted Playwright checks](../../../services/app/README.md#testing) for
browser behavior. When persistence or delivery changes, verify the stored
outcome or worker effect independently of simulated HTTP responses.

## Verify and report

Re-read the final diff. Run the smallest check that can expose the failure;
use [test-lifecycle](../test-lifecycle/SKILL.md) when adding, changing, or
removing tests. Lead with any remaining finding or decision: `file:line`,
the scenario, and its consequence.
Then say what you fixed, what you verified, and any material gap. If there's
nothing actionable, say so. There's no quota of findings per category.
