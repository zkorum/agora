# AGENTS.md

This file provides guidance to AI coding agents when working with code in this repository.

## Project overview

Agora Citizen Network is a platform for collective deliberation and decision-making.

| Service | Responsibility |
| --- | --- |
| `services/app` | Main SvelteKit application, including the public website |
| `services/agora` | Legacy Vue/Quasar frontend |
| `services/api` | Fastify API for auth, conversations, and voting |
| `services/conversation-email-update-worker` | Conversation Email Updates delivery and SES events |
| `services/import-worker` | Polis URL and CSV imports |
| `services/math-updater` | Opinion-group analysis and AI descriptions |
| `services/scoring-worker` | Solidago best-worst and pairwise rankings |

SvelteKit uses the generated Fetch SDK; legacy Vue uses the generated Axios client.
The [service directory](services/README.md) lists all workers, shared packages and development commands.

For external library or repository research, check the gitignored `external/<repo>/` under the repository root before fetching from GitHub or searching the web.

## Documentation

- Before adding README content, identify what a developer could not do or
  understand without it. Keep coding expectations in `AGENTS.md` and review
  checks in the relevant skill. Explain framework practices only when a
  project-specific constraint or convention makes them necessary.
- Keep READMEs short and technical. State the purpose, then give the prerequisites
  and commands to run, test, build and deploy as applicable. Specify where to run
  them. Skip product walkthroughs, directory listings and implementation history.
- Document each procedure once in the owning service or shared guide. Link to
  it elsewhere. Add a page only for a distinct, recurring need. Use
  [doc/](doc/README.md) for published user guides. Keep internal plans separate;
  a fresh checkout must suffice to find build and deployment instructions.
- Keep defaults and validation in code. Use tracked environment examples for
  safe sample values. Explain only non-obvious setup constraints in prose, such
  as settings that must agree across services. Keep warnings about costs,
  irreversible actions and recovery next to the relevant steps.
- Before finishing, [check documentation and configuration](.agents/skills/review-changes/SKILL.md#documentation-and-configuration).
  Update affected instructions alongside the change. Leave accurate docs alone.

## Domain language and glossary

Read [`GLOSSARY.md`](GLOSSARY.md) before introducing or changing domain terminology.
Its entries distinguish canonical code names, existing/historical names and
product/i18n wording. It is the source of truth for agreed meanings and naming,
not an implementation plan. Use the project-local `domain-modeling` skill in
`.agents/skills/domain-modeling/` when resolving terminology with the user.

- Before proposing terminology or a naming refactor, inspect actual definitions,
  callers, schema/DTO relationships and UI usage. Explain current and historical
  meanings; do not ask the user to choose names based only on intuition.
- Use canonical code names for new domain identifiers, types, components, props,
  filenames, mock data, stories and flow-specific i18n keys across both frontends
  and backend. Translated message values use the agreed product wording, with
  idiomatic equivalents in other languages.
- Interpret names by their documented concept and flow, not by word matching.
  Different labels can designate one entity; the same UI label can designate
  different entities. Unrelated uses, such as code/feedback comments or an
  activity log, are not domain aliases.
- Name identifiers for the entity and scope they actually identify: a global
  user ID is `userId`, not a conversation-participant ID. Qualify local participant
  identifiers at mixed-scope boundaries; product roles such as participant or
  facilitator do not change the underlying global identity.
- Base renames on source evidence and the scope of the affected flow. Do not
  treat every historical spelling as a defect or replace accurate mathematical
  or upstream terminology. Keep temporary cleanup priorities in the local
  refactor inventory, not in glossary definitions.
- Whenever you work on a feature, fix or review, you may aggressively rename
  related internal identifiers to use the glossary's canonical terms. Follow
  the concept beyond the original diff and update definitions, callers and
  tests together, even across services. This needs no separate refactoring
  request or approval. Respect explicit scope limits and leave unrelated
  cleanup for a separate task.
- Update the glossary when an agreed decision changes a term's meaning or
  distinguishes it from another concept. Keep definitions short. Put detailed
  behavior, eligibility and retention rules, and edge cases in the owning
  policy or design document—not in the glossary. Keep source inventories,
  proposed renames and implementation sequencing out of it. No
  terminology-specific lint rule is required.
- A glossary update does not authorize bulk renaming of existing code, database
  structures, API contracts, generated code or published URLs. Do not introduce
  parallel domain models merely to match UI wording.

## Privacy and compliance

- Before the final response, check whether the work changed personal data flows,
  providers, retention, safeguards or user rights. Skip routine reminders.
- If relevant, check the [Privacy Policy](services/agora/src/pages/legal/privacy/index.i18n.ts),
  Terms and in-product notices. Independently check the relevant records in
  ZKorum's private compliance repository, even if public wording stays valid:
  processing register, retention, providers and transfers, assessments or procedures.
- Update affected documents within scope and authorized access. Otherwise
  name the records that need review, including any notification or consent issues.
  Ask only when a decision is needed. Keep internal records and legal advice private.
- Verify deletion deadlines and exceptions against the API and workers. After
  policy edits, align translations and run `pnpm test src/pages/legal/participationRetention.test.ts`
  in `services/agora`.

## Development

Use the root `make dev-*` targets: `dev-app` for SvelteKit, `dev-legacy` for Quasar and `dev-api` for Fastify. `make dev` defaults to SvelteKit. Use `FRONTEND=vue` for legacy development and [simulators](services/README.md#local-simulators). See [worker commands](services/README.md#background-workers).

Read the relevant service README before making changes. Follow its setup
instructions and use the Node.js version in [`.nvmrc`](.nvmrc). In Quasar, use the [typed environment
configuration](services/agora/README.md#environment-variables).

### Development logs

Inspect logs before requesting terminal output. Use `make logs`,
`make logs-tail service=api`, or search `.local/logs/latest/<service>.log`.

### Testing and linting

Run these from the applicable service directory. See the README or package scripts for targeted commands.

| Service | Commands |
| --- | --- |
| `agora` | `pnpm lint:fix`, `pnpm test` (see test lifecycle below) |
| `app` | `pnpm lint:fix`, `pnpm check`, `pnpm test:unit`, `pnpm test:e2e`, `pnpm test:api-recovery` |
| `api` | `pnpm lint`, `pnpm test` |
| `conversation-email-update-worker` | `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test` |
| `math-updater`, `scoring-worker` | `make test`, `make lint`, `make typecheck` |

When explicitly asked for `lint:fix`, run only that service's `lint:fix` unless the user requests broader verification.

For changes to app reads, loading, permissions or module boundaries, or API
controllers and service dependencies, run `pnpm check:architecture` in the
affected service. For database reads in the API, workers or shared code, run
`make check-database-loops` from the root. [make check-architecture](services/README.md#architecture-checks)
runs all three checks. Errors fail the check. **Warnings are prompts for
judgment and can be false positives.** Narrow or suppress confirmed false
positives in the checker when the safe case can be identified reliably.
Follow the [review guidance](.agents/skills/review-changes/SKILL.md#architecture-warnings)
on affected paths. Verify suspected delays, duplicate reads and authorization
issues with a focused probe or test. Never change correct behavior just to
clear a warning.

### Loading, navigation and recovery

Before finishing changes to navigation, asynchronous UI, caching, sessions
or user-visible API or worker behavior, [review the affected journey](.agents/skills/review-changes/SKILL.md#loading-navigation-and-recovery).
Include backend-only changes. Verify the relevant slow, interrupted and
failed paths with targeted checks and report material gaps.

### Test lifecycle

**Verify locally; retain tests deliberately.** Use existing checks or write
temporary tests and probes with synthetic data. Prefer `.local/` or a session
temporary directory, and leave scratch files out of the final diff.

Kept tests, fixtures, and helpers are maintained source code. Keep them only
when they protect important behavior not already covered. Test outcomes, not
implementation details, and don't copy production logic into expectations.
Prefer pure functions for domain decisions when the separation also makes the
production code clearer. Don't remove an existing test without understanding
what it protects. Use the [test-lifecycle skill](.agents/skills/test-lifecycle/SKILL.md)
when adding or auditing tests, or refactoring for testability.

**For now:** The legacy Vue/Quasar suite in `services/agora` has known test debt.
Skip it in general test audits and cleanup unless explicitly requested. Still
verify relevant changes to the Vue app.

### Git commits

- Follow [Conventional Commits](https://www.conventionalcommits.org/). Aim for under 50 characters in the subject, with a hard limit of 72. Use a lowercase imperative description and omit the final period.
- Explain the changes, motivation, important implementation details, and relevant issue or PR references in the body. Always include `Deploy: <service1>, <service2>, ...` or `Deploy: none` as applicable. Keep references to AI assistants and tools out of commit messages.
- Before committing, review `git status` and `git diff --staged`. Check for unrelated changes, secrets, and debug code. Remove redundant or stale comments and unnecessary commented-out code. Report suspicious staged files and abort the commit. Wait for user confirmation before committing.

## Database and generated code

Use soft deletion (`deletedAt`) or non-destructive updates and upserts in the
API and workers. Only the [deletion worker](services/deletion-worker/README.md)
may permanently delete rows at runtime in production. Other exceptions are
limited to tests, guarded development-only cleanup and individually approved,
hash-pinned migrations. Run `make check-soft-deletes` to verify compliance.

### Shared code and schema generation

- Edit canonical source under `services/shared*/src/`. `make sync` copies shared TypeScript via rsync, and `make dev-sync` watches it. Generated copies have warning comments and must never be edited directly. `shared-app-api` is shared by the API and frontend for UCAN and auth. `shared-backend` goes to the API and selected TypeScript workers.
- Edit the canonical schema at `services/shared-backend/src/schema.ts`, run `make sync-ts-backend`, then run `pnpm db:generate` in `services/api` and review the generated SQL in `services/api/drizzle/`. Versioned Flyway migrations live in `services/api/database/flyway/`. API commands `pnpm db:migrate` and `pnpm db:undo` use Flyway and Docker.
- Python models and constants are generated from shared sources. For a table used by the scoring worker, add `/** @service scoring-worker */` on the canonical schema table and run `make sync-python-artifacts`. Import the SQLAlchemy model from `scoring_worker.generated_models`. Never hand-write scoring-worker table definitions.

### Migration authoring

- For normal schema changes, follow the [generation workflow](#shared-code-and-schema-generation). Do not hand-edit generated Drizzle or Flyway SQL.
- If a migration command is interactive or destructive, such as dropping/regenerating migrations, ask the user to run it or explicitly approve it first.
- Hand-written Flyway SQL is allowed for data backfills that change existing rows, and for database features that `schema.ts` cannot represent, such as PostgreSQL functions, triggers, and `NOTIFY`. Use schema generation for representable schema changes.
- If generated SQL fails because of ordering or tool limitations, prefer adding or moving generated migration files before editing SQL contents. Edit generated SQL only when necessary to make the migration valid.

### Database queries and routing

The database supports direct connection strings and AWS Secrets Manager. Check the service's configuration schema for database and Valkey settings.

- Use the ORM for application-table reads and writes: schema-backed Drizzle queries in TypeScript and SQLAlchemy expressions over generated models in Python workers. Prefer ORM operators and functions wherever possible. When the ORM cannot express an operation, isolate the raw SQL, bind parameters, type the result and explain why it is needed.
- Use Drizzle helpers for schema predicates too, including partial-index predicates and check constraints. When no helper exists for a PostgreSQL expression such as `clock_timestamp()` or a filtered aggregate, keep the `sql` fragment small, use it inside a typed Drizzle query over a real schema table and map the result to its runtime type. Do not fabricate a `VALUES` or `SELECT 1` source. Model missing rows explicitly without inventing a fallback value such as an application clock for a missing policy row.
- Choose routing at service boundaries with the central accessors in `services/shared-backend/src/db.ts`. Drizzle v1's default handle uses the primary. Opt in to `getReplicaDatabase(db)` for ordinary display reads and accept `ReplicaDatabase` in query-only helpers that preserve the caller's reader. The accessor preserves an explicit primary or transaction. Do not recreate automatic SELECT routing.
- Keep writes, transactions, row-locking SELECTs, all CTEs, raw execution, freshness-sensitive reads, and authorization/admission decisions requiring current state on `getPrimaryDatabase(db)` or the current transaction. An outer SELECT can contain a writable CTE. `ReplicaDatabase` omits CTE builders, writes, transactions, and raw execution. Lint guards against replica row locks and direct `$replica` access. SQL fragments can still call functions with side effects, so review their behavior before routing to a replica.
- For read-after-write, prefer `.returning()` and build DTOs, queue payloads, notifications, or cache data from known values. If a follow-up read is necessary, use the same transaction or a fresh primary-side view. Reserve primary fallbacks for data that cannot be carried forward or rebuilt.

### API Controller and Service Layers

Use a Spring-inspired layered boundary. [`API controllers`](GLOSSARY.md#api-controller)
handle HTTP input, request authentication, service calls, and HTTP output.
`services/api/src/index.ts` wires dependencies and registers routes; it is not
the place for application logic. Controllers and route handlers must not query
the database directly, whether through Drizzle or raw SQL. Put application
rules, data-backed authorization, reads, writes, transactions, and side-effect
coordination in the [`API service` layer](GLOSSARY.md#api-service). Wiring a
database handle into a service at startup is not a database query.

Use [native Fastify route plugins](services/api/README.md#route-plugins)
for new API controllers in `services/api/src/controller/`. Group related
operations by feature, type the plugin with `FastifyPluginCallbackZod<Options>`
and pass dependencies explicitly through `server.register()` in `src/index.ts`.
Keep hooks local to the routes they apply to. Migrate existing handlers when
working on the feature.

Design [`API DTOs`](GLOSSARY.md#api-dto) for the endpoint and its callers, not
as copies of the database schema. A service may accept a parsed request DTO and
return a route-specific response DTO directly. Do not add a parallel service
type or a controller mapping solely to keep DTOs out of the service.

Services may use typed Drizzle queries directly. Do not add a DAO or repository
layer by default; extract a storage helper when it removes meaningful
duplication or owns a substantial persistence concern.

### HTTP and OpenAPI

Use POST for API endpoints and put request data in the body. Do not use URL path parameters or query strings for request data. SSE requires GET, for example `/api/v1/notification/stream`. Deletion endpoints follow the soft-deletion policy above.

Define Zod request/response schemas, register the route with its Swagger metadata in its controller, and have its handler call the service layer. Fastify emits `services/api/openapi-zkorum.json`. Run `make generate` (or `make dev-generate` to watch) for the Vue and load-testing Axios clients and the [Svelte Fetch SDK](services/app/README.md#openapi-client). Use `make generate-svelte` for Svelte alone. Keep generated output with the spec change; never edit it by hand. Vue's typed wrappers live in `services/agora/src/utils/api/`.

### Background Jobs and Queues

For durable jobs, keep status, progress, results, retries and leases in Postgres.
Use Valkey for wakeups, rate limits and temporary buffers. Jobs must remain
recoverable if a queue message is lost. Do not use pg-boss.

## Code quality

Explain any intentional exception to this guidance.

### Decision ownership

- Prefer the backend for eligibility, required steps and other rules that
  must agree across clients. Return the decision with an existing read or
  write when practical. Always enforce permissions and prerequisites on the
  backend when the action runs, even if a previous response allowed it.
- Keep presentation, navigation, draft editing and immediate feedback in the
  frontend. For example, the [participation service](services/api/src/service/participationGate.ts)
  decides whether onboarding is required and returns `nextStep` when it is.
  The client chooses how to present that step and what Back should reopen.
- Show public and authorized private content from cache immediately. Follow
  the [app's session checks](services/app/README.md#sessions-and-recovery)
  when restoring private pages. Refresh stale data in the background and load
  missing sections independently where possible. Block only the action or
  section that needs a fresh decision.

### Inline comments and design

Before adding a comment to explain how a block works, step back. Does the
code mix responsibilities, hide a rule, or make the reader track too much
state? Refactor at the level where the complexity originates. That may mean
naming a decision, simplifying branches, moving responsibilities between
modules, or redesigning a contract across its callers. Avoid narrating the
steps or adding abstractions just to eliminate a comment.

If the comment says a case is impossible or a caller must check something,
ask whether the design can make invalid states unrepresentable. **Parse, don't
validate:** at the boundary where a fact becomes known, return a value whose
type preserves it and require that type downstream. For example, a successful
result should carry its required data instead of pairing a boolean with an
optional field. Recheck facts that can change, such as current permissions.

Keep concise explanations of what the code alone cannot convey, such as why
an operation must happen first, an external constraint, or the reasoning
behind a non-obvious algorithm. Preserve useful API documentation and required
tooling directives.

### TypeScript

- Prefer types and constraints that make invalid states unrepresentable. Enforce expressible data invariants in the database, use API/schema validation for constraints awkward in SQL, and use TypeScript for in-process guarantees. Prefer discriminated unions and readonly data where practical. Reserve runtime guards for external boundaries, untyped or legacy integrations, and exceptional failures.
- Avoid type assertions (`as`), non-null assertions (`!`), `@ts-ignore`, `@ts-expect-error`, and inline ESLint suppression. Use narrowing, the right data structures, and `satisfies`. A confirmed compiler bug may need a documented workaround with an issue link. Fix inappropriate lint rules in configuration.
- Parse untyped input with Zod and use the typed result. For DTOs with correlated fields, use schemas such as `z.discriminatedUnion()` and pass parsed values downstream instead of recreating parallel interfaces or runtime checks. Plain parameter objects are fine for flat DTOs. Check both the source schema and regenerated shared/client copies, since OpenAPI may lose some Zod semantics.
- Use `async`/`await` instead of `.then()` or `.catch()` chains. Use an object parameter for functions with two or more inputs.
- Use pure functions for stateless work. Encapsulate stateful services (buffers, caches, managers) in closures that mutate only private state and expose an immutable API. Use classes only when interface compatibility requires them.
- Prefer `undefined` for absence in application code. Normalize database `null` through `toUnionUndefined()` in service mappers when the consuming shape represents absence. Omit absent optional fields or use `undefined` in frontend-facing DTOs. Preserve `null` where database, external, or DTO contracts require it and convert explicitly at boundaries.

### Browser compatibility

Use APIs supported by the declared browser contract or by maintained, centralized compatibility tooling. Keep third-party syntax, module-format, and runtime compatibility in the build pipeline. Avoid handwritten polyfills and patching globals or prototypes. For a confirmed platform bug, scope the workaround narrowly and explain why centralized tooling is insufficient.

When changing the support floor or tooling, update the shared browser targets, JS and CSS processing, production-build verification, and support matrix together. Prefer idiomatic APIs already supported by the centralized build. Inspect the bundle before changing modern syntax or APIs for compatibility or size.

### Logging

Prefer `log.info()`, `log.warn()`, or `log.error()` for production-relevant events.

Reserve Python `log.debug()` for development or high-frequency diagnostics.
Keep [performance tracing](services/load-testing/README.md#profiling) and database
diagnostics opt-in. Log only parameter counts for SQL queries, never values.

**Required pattern for new TypeScript backend logs:**

- Use the configured privacy-aware logger; do not create unrestricted Pino instances or bypass it with `console`/stdout.
- In the API, use `logApiError` for new error events. Use schema-derived structured events in the Conversation Email Updates worker.
- Put approved counts, timings, and necessary pseudonymous IDs in structured fields. Keep messages source-controlled and registered in `services/api/src/logging/messages.ts`; never interpolate user/provider data into messages.
- Extend the event/metadata schemas deliberately when adding useful context. Unknown fields are omitted and unapproved messages become generic; do not rely on them reaching the logs.
- Never log credentials, OTPs, bodies, raw URLs, SQL, or raw provider response/configuration data, including through child bindings. Preserve the privacy hooks on child loggers and verify changes against emitted-log tests. See [the shared logging guide](services/shared-backend/LOGGING.md).

## Frontend

Avoid `!important` in CSS/SCSS. Adjust selectors or structure to get the needed specificity.

### Vue/Quasar (`services/agora`)

- Use `buildAuthorizationHeader(encodedUcan)` for signed requests in API wrappers.
- Keep navigation instant with TanStack Query caching, optimistic updates, and preloading. Show cached data immediately and refresh in the background. Use skeletons or `PageLoadingSpinner` when data is unavailable. Preserve scroll and component state across `KeepAlive` activation.
- Always use [SpaLink](services/agora/src/components/ui-library/SpaLink.vue) for internal navigation in place of plain anchors, `RouterLink`, or buttons. It renders a native link and uses a [capture-phase interceptor](services/agora/src/boot/spaLinkInterceptor.ts) to avoid full reloads. By default the interceptor prevents native navigation and calls `router.push()`. With `deferred`, the interceptor only prevents native navigation and the component handles routing, such as using `router.back()` for analysis/comment tab history.
- Pass data through explicit, required, typed props instead of `provide`/`inject`. Normalize nullable upstream data at the source when a concrete value is required. For props where absence is part of the contract, use required `prop: T | undefined` and wire it explicitly at every call site.
- Use CSS logical properties, `text-align: start/end`, and flex alignment values such as `flex-start/end`. `postcss-rtlcss` flips stylesheet directions. Use Quasar's `$q.lang.rtl` for directional icons and inline positioning; locale packs are configured in `src/boot/i18n.ts`. Verify with Arabic, Persian, or Hebrew in Settings → Language.
- For manual component checks, use `/dev/component-testing`. Add a component and its `.i18n.ts` in `services/agora/src/pages/dev/test-components/` and register it in `component-testing.vue`. Follow `PreferencesDialogTest.vue` for opening globally mounted dialogs via a store action.

### SvelteKit (`services/app`)

Read the [Svelte app README](services/app/README.md) before changes. It covers routes, SSR, design system, testing, and scripts. For optional Storybook previews or story-authoring guidance, follow the [OpenCode MCP workflow](services/app/README.md#opencode-mcp-integration). Restore the server's disabled state afterward and stop Storybook only if you started it.

- Use Svelte 5 runes and keep routes thin with the Routes → Components → UI hierarchy. Use `$ui`, `$components`, `$logic`, and `$state` aliases. Use explicit module extensions with native `#lib/*` package imports. Avoid barrel re-exports and keep imports within the app or its approved shared code. Never keep user data in module-level `$state()`.
- Use generated Fetch SDK operations and response validators directly. Fix contract mismatches at the source; add a wrapper only when it owns behavior such as caching or recovery.
- Keep the last confirmed session in one TanStack query and sign-in inputs in the dialog. A failed refresh is not a logout. Scope private data to `userId` and discard stale responses when the active account changes.
- Aim for native-app responsiveness. Give immediate feedback on clicks, taps and keyboard actions. Prefer `<a href>` for internal navigation to use [SvelteKit’s built-in preloading](services/app/src/app.html). Show authorized cached data while refreshing in the background.
- Follow the [loading and feedback conventions](services/app/src/lib/ui/README.md#loading-and-notifications) and [Back and Forward rules](services/app/src/routes/README.md#back-and-forward). Preserve authorized content and drafts during refresh.
- Before adding a browser read, search `src/lib/api/` and callers for the SDK operation and reuse its TanStack Query options and key. Treat read-only POSTs as queries. Share options across observers, prefetch and invalidation; keep query state out of `$ui` and `$logic`.
- Follow [feedHeadQueryOptions](services/app/src/lib/api/feed-head-query.ts): forward `signal` and spread [safeReadRetry](services/app/src/lib/api/safe-read-retry.ts) for at most one transient retry, then offer Retry in the affected section. Use `retry: false` when an underlying read handles retries.
- [Recovering uncertain writes](services/app/README.md#recovering-uncertain-writes): never automatically replay a submission. Keep a reference known before sending and check the exact outcome with an authorized primary read. For immutable content, generate `newSourceVersion` and confirm that UUID.
- Check [shared controls](services/app/src/lib/ui/shared/) and their stories before adding a widget. Compose or extend the existing `$ui/` wrapper. Keep Bits UI imports inside wrappers and let the primitive handle keyboard interaction, focus and dismissal.
- Style new components and stories with Tailwind v4 utilities and shared design tokens. Do not add scoped `<style>`, inline style strings, or static style directives. Bind runtime sizes or percentages to CSS custom properties consumed by utilities.
- Use Iconify's `icon-[collection--name]` classes for standard icons and reserve inline SVGs for other artwork. Use `lucide` for UI and `simple-icons` for brands. Apply `gradient-primary` for the brand gradient and use existing wrappers in `$ui/shared/icons/` for social/external links.
- Use Vitest for logic and state, Storybook for the actual shared components, and Playwright for keyboard, focus, layout, and routed flows. Avoid a separate DOM/component test stack.
- Test API recovery at the HTTP boundary so the real client handles delays, disconnects, and lost responses after writes.

#### Localization

- Follow the [localization guide](services/app/LOCALIZATION.md) for terminology,
  tone, forms of address, typography and native-speaker decisions.
- When a task changes user-facing copy or how it is used, run one final review
  with an independent subagent per affected locale, in parallel where possible.
  Include all locales for new source copy or changes in meaning. Review only
  the affected messages in context, including unchanged translations.
- Resolve confirmed issues, run the relevant localization checks and flag
  uncertain editorial decisions. Avoid unrelated stylistic rewrites.
