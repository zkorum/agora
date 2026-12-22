# Agora web application

`services/app` is the main Agora application. It serves the workspace and
participant pages as well as the public landing page and resources. The
[legacy Vue client](../agora/README.md) is a separate application.

The stack is Svelte 5, SvelteKit, TypeScript, TanStack Query, Tailwind CSS v4,
Bits UI and Paraglide JS v3. [Vite](vite.config.ts) configures SvelteKit,
aliases, browser compatibility, the Netlify adapter and build plugins.

## Development

From the repository root, use the [pinned toolchain](../../README.md#getting-started):

```bash
pnpm --dir services/app install --frozen-lockfile
make dev-app
```

Open the Vite URL (normally `http://localhost:5173`). You can build the site
and browse static content without Docker or a running API. For live data,
complete the [API setup](../api/README.md#installation) and run `make dev-api`
in another terminal. Open `/manage` to try sign-in.

Run service-local `pnpm` commands below from `services/app`. `pnpm dev` starts
Vite directly; `make dev-app` also captures `.local/logs/latest/app.log`.

### Environment

| Setting                        | Purpose                                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_API_ORIGIN`              | Fastify origin. Development defaults to `http://127.0.0.1:8084`.                                                                |
| `VITE_PROJECT_DOCUMENT_ORIGIN` | Dedicated regional HTTPS origin of the [document bucket](../api/STORAGE.md#project-document-storage), without a trailing slash. |
| `VITE_BACK_DID`                | API audience for signed requests. Development defaults to `did:web:localhost%3A8084`.                                           |
| `VITE_TURNSTILE_SITE_KEY`      | Shared Managed key for SMS, new reader translations and facilitator AI generation.                                              |
| `VITE_STAGING`                 | Set to `true` for staging builds to disable production telemetry.                                                               |
| `VITE_SENTRY_ENABLED`          | Opt into production telemetry at build time.                                                                                    |
| `SENTRY_UPLOAD_SOURCEMAPS`     | Set to `false` for local builds.                                                                                                |

Set `VITE_PROJECT_DOCUMENT_ORIGIN` at build time to match the origin of the
API's presigned URLs. It controls the frame CSP and download checks. Leave it
unset to hide the Documents control on deployments without a document bucket.

For deployed sign-in, set the HTTPS API origin and audience and allow the
application origin in Fastify's CORS configuration. Only put public values
in `VITE_` variables. Device identities are origin-specific. Switching host
or port gives the browser a different key store, even with the same API.

For local phone verification use an allowed number from the API's
`SPECIALLY_AUTHORIZED_PHONES` and the configured `TEST_CODE`. Inspect the
device session at `/dev/session`.

## Routes and rendering

| Location                                                                      | Runtime behavior                                                      |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `/`, `/resources`                                                             | Prerendered during the build. Old `/blog` URLs redirect to resources. |
| `/explore`, `/project/[projectAddress]`, `/activity/[conversationSlugId]` | Public reads can run on the server for the first document request.    |
| `/manage`, `/organizations`, `/notifications`, `/history`                     | Workspace layout with browser-side session and account-scoped data.   |
| `/home`, `/projects`                                                          | Locale-preserving redirects to `/manage`.                             |

The [`(agora)` layout](<src/routes/(agora)/+layout.ts>) enables SSR and
client-side navigation without prerendering. SvelteKit's request-scoped
`fetch` handles public server reads. The product layout takes a single
[document snapshot](src/lib/server/read-public-document.ts) for SSR and
hydration. Read route inputs synchronously inside `untrack` before awaiting
Fastify. Page-level server loaders would reintroduce `__data.json` requests
on navigation. After hydration, browser queries own navigation and cache reuse.
The initial document request carries no session credential. The browser uses
its IndexedDB key to sign the session check and subsequent private reads.
Treat identity as pending during SSR and discovery: render public content,
but wait to show login prompts or request a reader’s ballot. A background
refresh can keep using the last confirmed session. See
[Back and Forward](src/routes/README.md#back-and-forward),
[loading and notifications](src/lib/ui/README.md#loading-and-notifications)
and [dialog transitions](src/lib/ui/README.md#moving-between-dialog-views).

Vue serves the legal directory, privacy policy, terms and community guidelines.
Preserve anonymous access to `/legal/`, `/legal/privacy/`, `/legal/terms/` and
`/legal/guidelines/` during domain migration.

### Live data and previews

All environments use Fastify for authentication, project management, exploration
and participation. Across all five methods, facilitators can try staged Setup
and Settings edits in an isolated Preview. Practice actions are discarded when
Preview closes. One save applies the staged changes together. Published edits
require Review; saving a draft and publishing it are separate actions.

Opening **Analysis** in a published Preview triggers
[unsigned participant reads](src/lib/api/published-preview-analysis.ts)
in the editor. The frame receives display data and can request individual
checkpoints by their position in the timeline. Closing Preview cancels
pending reads. Draft Preview uses only draft inputs and seeds.

See the [project API boundary](src/lib/api/agora/README.md) for storage,
session handling and data ownership. [Workspace checks](tests/WORKSPACE.md)
describe specific preview and live scenarios.

## Recovering uncertain writes

Create the reference **before** sending: `newSourceVersion` (`crypto.randomUUID()`)
for new Gathering or Mapping content, submission slug and revision for
moderation, response slug for withdrawal, or one `saveId` per activity batch.
Matching text or an empty list cannot prove success.

Use the [recovery helpers](src/lib/api/write-recovery.ts) to submit once:

- [Draft saves](src/lib/api/draft-save-recovery.ts) use `confirmWrite` when
  acknowledgment suffices. **Check again** calls it without `write`.
  A receipt confirms the original revision even after a later edit.
  `saved: false` can mean the write is still in flight.
- Publish the reviewed `expectedRevision`. On conflict, reload and review
  the draft. If the reply is lost, resolve the bookmark to check publication.
- [Comparison ballots](src/lib/api/comparison-ballot.ts) need fresh authorized
  data even after acknowledgment, so use `sendWrite` followed by `recheckWrite`.

A definite rejection throws. If the reply is lost or unreadable, keep the
input and reference. Retry only the signed, uncached outcome read. Ignore
late results after the viewer or visit changes. Preserve newer edits when
rolling back optimistic updates. If a refresh fails after a confirmed save,
retry only the refresh.

## OpenAPI client

[Hey API configuration](openapi-ts.config.ts) generates a Fetch SDK, TypeScript
wire types and Zod response validators from [the API spec](../api/openapi-zkorum.json)
into `src/lib/api/generated/`. Builds use checked-in output.

1. If a shared DTO changed, edit canonical source and run `make sync` from
   the root. Let the development API emit the updated spec.
2. Run `make generate` for all clients or `make generate-svelte` for this
   app only. `make dev-generate` watches the spec and generator config.
3. Include generated files with the input change. Keep handwritten code
   outside the generated directory.

Import operations from `#lib/api/generated/sdk.gen.js` and types from
`#lib/api/generated/types.gen.js`. Pass an explicit client to each operation.
Use `createApiClient({ apiOrigin, fetch })` for public requests and
`createBrowserSessionClient({ apiOrigin, audience, fetch })` for signed
browser requests. The latter loads the device signer on demand.

Use generated response validation directly. Wire timestamps remain strings.
Distinguish malformed payloads from connection failures. Realtime streams
require per-event validation.

### Sessions and recovery

- Keep the last confirmed `POST /api/v1/auth/session` result in one in-memory
  query across navigation. A fresh browser reads anonymously; a returning
  device signs with its existing key. This read does not create a key, provision
  a guest or renew a login.
- A failed refresh preserves the confirmed account. A `401` on a signed
  request triggers a session check without replaying the request. A `403`
  or network failure does not trigger sign-in.
- Before the browser caches a private page for Back/Forward, hide it until a
  fresh session check succeeds. Use the same protection when another tab
  loses a logout reply. Keep editors mounted so the same account can resume.
  A confirmed logout also cancels a tab's first session read.
- If account deletion is uncertain, cover private screens in every open tab.
  Retry the signed outcome check and verify the session before restoring
  access. Never replay deletion.
- A confirmed project or membership loss retires private drafts, previews,
  setup and reports across languages, including reads still in flight.
  Reconcile stable organization IDs, keeping access through other owners
  and distinguishing moderation from management. Outages do not revoke access.
- Scope private query keys to `userId`. Cancel stale reads and discard
  old-account responses on identity changes. Keep credentials, OTPs and
  challenge tokens out of shared caches.
- Private routes declare `requiredIdentity` in page data. The layout retains
  the requested URL through sign-in. Fastify authorizes protected operations.
- Treat read-only POSTs as queries. Key them by resource, reader, language,
  filters and revision as applicable. Pass the query's abort signal to the SDK.
  [safeReadRetry](src/lib/api/safe-read-retry.ts) respects `Retry-After` and
  retries transient failures at most once. Keep authorized content and drafts
  during outages, offer local Retry and recheck stale active reads on reconnect.

### Translation and live results

Switching between cached languages is local. For new translations the
workspace admits four submissions at a time and shows one verification
widget at a time. [Pending translations](src/lib/components/agora/translation-recovery.ts)
share a bounded read schedule per page query. Individual statements and
responses need their own signed reads, so they use the same four slots and
stagger fallback checks while waiting for live updates. Reads pause while
hidden or offline. A timeout never resubmits work.

Keep the [activity stream](src/lib/components/agora/live-refresh.ts) stable
while translation interest changes. A separate public stream covers up to
32 translation topics. Project addresses and private links are not stream
identifiers; those pages and excess topics use the shared reads. A missed
redaction can affect inactive reports, other languages and checkpoints.
Reset affected queries before displaying results again after a replay gap.

## Coding guidelines

Keep routes thin. Compose features from presentation components and keep pure
calculations independent of the UI.

| Layer                                      | Responsibility                                                    |
| ------------------------------------------ | ----------------------------------------------------------------- |
| [routes](src/routes/README.md)             | Routing, layouts, request loading and composition                 |
| [components](src/lib/components/README.md) | Feature behavior, local interaction and orchestration             |
| [ui](src/lib/ui/README.md)                 | Controlled views and shared design system                         |
| [logic](src/lib/logic/README.md)           | Pure TypeScript and colocated tests                               |
| [state](src/lib/state/README.md)           | Reactive, workspace-scoped state                                  |
| [api](src/lib/api/)                        | Generated client and feature-specific query and recovery behavior |
| [server](src/lib/server/README.md)         | Server-only public reads and resources                            |

Use `agora/` for the application, `landing/` for the public site and
`shared/` for domain-neutral building blocks. The `agora/` feature folders
belong to SvelteKit. Never import implementation code from the Vue service.

- Use kebab-case filenames, TypeScript and Svelte 5 runes. Import directly
  from `$ui`, `$components`, `$logic`, `$state` and `$server`. Use explicit
  extensions with native `#lib/*` imports. Avoid barrel exports.
- Use typed props and derived values. Keep request data in the component
  tree or typed context. Never put user data in module-level `$state()`.
  Reserve effects for external side effects and clean up listeners.
- Use Tailwind utilities and [design tokens](src/app.css). Wrap Bits UI in
  `$ui/`. Bind runtime sizes through CSS custom properties consumed by utilities.
  Use Iconify classes for standard icons.
- Keep shared-source imports within the [lint boundaries](eslint/app-policy.js):
  canonical `shared/src`, approved UCAN contracts and phone policy. The UI
  must not import API implementations, state, server code or feature components.

### Localization and assets

Follow the [localization guide](LOCALIZATION.md) when writing or reviewing
interface copy and translated resources.

[Inlang settings](project.inlang/settings.json) define display locales.
Edit `messages/*.json`; Paraglide generates the runtime. Localized URLs take
precedence over preferences. Arabic, Persian and Hebrew pages render RTL on
the server. URL codes such as `zh-hans` differ from API codes such as `zh-Hans`.

Use `src/lib/assets/` for fingerprinted imports and responsive images.
Use `static/images/` for stable URLs in metadata and Markdown. The app and
Storybook share [local Albert Sans fonts](src/lib/assets/fonts/albert-sans/README.md).

## Testing

Run checks, tests and builds sequentially because they regenerate the same
Paraglide output.

| Command                       | Scope                                                    |
| ----------------------------- | -------------------------------------------------------- |
| `pnpm check`                  | SvelteKit sync and type checking                         |
| `pnpm check:architecture`     | App rules and [review prompts](eslint/architecture.js)   |
| `pnpm lint` / `pnpm lint:fix` | ESLint and Prettier                                      |
| `pnpm test:unit --run`        | Vitest logic, state and lint-policy tests                |
| `pnpm test:e2e`               | Playwright application and participant project flows     |
| `pnpm test:api-recovery`      | Separate HTTP recovery suite, excluded from `test:e2e`   |
| `pnpm test:storybook`         | Browser checks against a separate static Storybook build |

To check a single file, run `pnpm exec eslint src/lib/api/feed-head-query.ts`
with your file's path. The [app rules](eslint/app-policy.js) check layer imports,
shared controls and direct `fetch` calls. The [query rule](eslint/query-options.js)
checks retry settings and signal use in locally defined query options.
It cannot resolve arbitrary spreads or follow signals through helpers. Run
`pnpm test:unit --run eslint/app-policy.test.ts` when changing these rules.
Verify that keys isolate viewers and cancellation reaches the network in tests.

The [architecture check](../README.md#architecture-checks) also flags calls
awaited in collection loops, polling that may continue for unavailable data,
timer delays and conditional participant reads that can delay HTML. Trace the
caller and check request counts before changing behavior.

Use `.test.ts` for tests. Keep logic tests next to their source and routed
browser tests in `tests/`. Exercise keyboard, focus, layout, RTL and lifecycle
behavior in Playwright. Test transport failures at the HTTP boundary so the
real client handles delays and disconnections. For lost replies, forward the
request to Fastify, drop the response after commit and verify the persisted
result and exactly one write.

For manual recovery checks, run `pnpm dev:api-scenario unavailable unavailable ok`
and, in a second terminal, `VITE_API_ORIGIN=http://127.0.0.1:4184 pnpm dev`.
Open `/dev/feed-head` to exercise the retry path.

### Storybook

`pnpm storybook` serves `http://127.0.0.1:6006`. Stories import the actual
components with deterministic fixture state. Keep page-level flows in
Playwright. `pnpm storybook:build` creates `storybook-static/` separately
from the application build. Storybook dependencies and fixtures stay out of
production source.

### OpenCode MCP integration

For story-authoring instructions and previews, start `pnpm storybook`. In
[`opencode.json`](../../opencode.json), temporarily set `disabled` to `false`
for `agora-storybook` and check `opencode mcp list` or `/mcps`. The endpoint
is `http://127.0.0.1:6006/mcp`. Restore `disabled: true` afterward and stop
Storybook only if you started it. Component-manifest lookup and the test tool
are unavailable in this configuration.

## Build and deployment

```bash
SENTRY_UPLOAD_SOURCEMAPS=false VITE_STAGING=true pnpm build
pnpm preview
```

[netlify.toml](netlify.toml) sets public production defaults.
[production-config.ts](production-config.ts) validates the API origin, signing
audience and Turnstile site key.
Set `SENTRY_AUTH_TOKEN` in Netlify for source map uploads.

The adapter writes server output to `.netlify/v1/` and prerendered pages and
client assets to `build/`. Before publishing, Netlify runs the generated SSR
function for `/manage` with network access and `require(ESM)` disabled. To
repeat the check after building locally:

```bash
node --no-require-module --permission --allow-fs-read='*' tests/netlify-ssr.ts
```

SvelteKit's script policy uses hashes for static
pages and nonces for SSR. The early language redirect has its own build-time
hash. Netlify sets framing restrictions on static files; the server hook adds
them to HTML responses except on conversation embeds.

The prerendered sitemap lists localized marketing, resources and Explore
entry points. The live directories and public project cards link to individual
profiles, projects and activities. Only confirmed public documents advertise
canonical and language URLs. Active organizations use the current handle.
Listed projects use their custom address when configured and their permanent
address otherwise. Activity pages require Fastify's affirmative indexing
decision and prefer the branded canonical URL. Opening a permanent link
does not redirect the visitor.
Search, workspace, preview and embed pages stay out of the index. Missing
profiles/projects return 404; transient document failures preserve the
interactive retry UI with HTTP 503.

Plausible receives only successful landing and resource pageviews on the
production site. After navigation, the app constructs the public path from
the route, locale and published resource metadata. It sends no query,
fragment, referrer or outbound link. `plausible_ignore=true` in local storage
opts out.

Production builds upload source maps and remove them after upload. Keep
browser and server error reporting on the [shared Sentry settings](src/lib/sentry-options.ts).
Reports retain route templates and build stack locations. Automatic traces,
breadcrumbs, request data and free-form error messages can include private
links and are excluded.

[Browser targets](browser-targets.ts) are shared with Storybook: ES2020,
Chrome 86, Firefox 91 and Safari/iOS Safari 15. Keep JS and CSS targets,
dependency compatibility and production build checks aligned.

## License

[GPL-3.0-only](COPYING). See the [repository license guide](../../COPYING-README.md).
