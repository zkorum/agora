# Legacy Vue/Quasar application (`@zkorum/agora-app`)

Use the [SvelteKit application](../app/README.md) for new frontend development.
This service maintains the legacy client. For legal pages, run `make dev-app`
alongside `make dev-legacy` from the repository root. The Vue routes open
SvelteKit at `VITE_MANAGEMENT_ORIGIN` (default `http://localhost:5173`) locally.
Deploy the [SvelteKit site](../app/README.md) before the Vue image. The image's
Nginx serves legal documents and their Svelte assets from `www.agoracitizen.network`
on the existing `.app` URLs. It needs outbound HTTPS to that host.

## Prepare the dependencies

### NPM

Install [nvm](https://github.com/nvm-sh/nvm), then run `nvm install` and `nvm use`
from the repository root to select the Node.js version pinned in `.nvmrc`.
Use `nvm alias default "$(cat .nvmrc)"` for new shells and restart running dev services.

Or follow [npm documentation](https://docs.npmjs.com/downloading-and-installing-node-js-and-npm/)

### Install dependencies

Then cd to this root directy and install the dependencies:

```bash
pnpm install
```

### Prepare for IDE work

Run:

```bash
pnpm prepare
```

## Project banner images

Project, conversation, and report pages share `ProjectBannerImage.vue` for banner
rendering. Images fill the available width and use their **natural aspect ratio**
without a height limit at viewport widths up to **860 px**. At **861 px and above**,
matching the project page's large-width layout, banners use at most **30% of the
available viewport height** (`30svh`). For example, the limit is 240 px in an
800 px-tall viewport and 300 px in a 1000 px-tall viewport. This is an Agora design
choice to keep project content visible, not an X sizing requirement. For X-style
banner proportions, use artwork around **1500 × 500 px** (or another 3:1
resolution).

Images use `height: auto` and `aspect-ratio: auto 3 / 1`: the 3:1 ratio is only a
loading placeholder, replaced by the image's natural proportions once loaded.
Artwork with a different ratio can change the placeholder height on load.
At large widths, `object-fit: cover` crops the image centrally if its natural
height exceeds the limit, retaining a full-width banner without side gaps or
stretching. At smaller widths, the complete artwork remains visible. Keep text
and logos within the crop-safe area for large screens, or use wider banner artwork
when the entire design must remain visible at those widths.
Language and consultation-status controls sit below uploaded banners rather than
covering the artwork.

References: [web.dev responsive images](https://web.dev/learn/design/responsive-images),
[MDN aspect-ratio](https://developer.mozilla.org/en-US/docs/Web/CSS/aspect-ratio),
and [MDN object-fit](https://developer.mozilla.org/en-US/docs/Web/CSS/object-fit).

## Conversation indexing and browser translation

Conversations with effective `isIndexed: false` tell crawlers not to index their
HTML responses via `X-Robots-Tag: noindex, nofollow`. The application nginx
uses an internal POST subrequest to the API's `/api/v1/conversation/indexing`
endpoint. Only a successful HTTP 200 response with an explicit
`X-Conversation-Indexing: index` header permits indexing. The value must be exactly
lowercase `index`; mixed-case, duplicate or conflicting policy headers fail closed.
Missing/deleted conversations, incomplete imports, and lookup failures are excluded.
If the API returns an error, redirects, times out, or cannot be resolved/reached,
nginx serves the SPA HTML with HTTP 200 and `noindex, nofollow` rather than blocking
the page.
DNS, connection, request-send and response-read waits each have a one-second
timeout, with no upstream retries. These are per-phase/idle timeouts rather than
a single end-to-end deadline. Successful and fallback HTML responses remain
non-cacheable. Lookup authentication challenges and redirects do not leak onto
the HTML response.

The lookup reads the database writer so visibility changes are not delayed by
replica lag. The frontend container must share the Docker network with the `api`
service on port 8080 for successful policy lookups, but it can start and serve HTML
independently. Until the API endpoint is available, conversation HTML defaults to
noindex. Actual content authorization remains enforced by the API. This covers
conversation subroutes and project-scoped URLs, including alternate-case paths.
Conversation slug IDs retain their original case.

An activity is eligible for indexing only when its project is listed and the
activity has not opted out. Project HTML uses the same fail-closed lookup via
`/api/v1/project/indexing` and `X-Project-Indexing`. Neither lookup gates direct
links or grants participant access.

`ConversationPageMetadata.vue`, mounted at the application root, passively
observes the active conversation's shared query without initiating requests and
applies a robots meta tag during SPA navigation. Its reusable `PageMetadata.vue`
component restores the previous head
and HTML attributes when leaving conversation pages, including KeepAlive
deactivation. Only changes to the indexing or translation policy update the DOM.

Browser page translation remains blocked by default. When the active
conversation's effective `multilingualSetting.dynamicTranslationEnabled` is
`false`, the metadata component removes the Google `notranslate` meta tag,
the HTML `notranslate` class, and `translate="no"`. All three signals are restored
when dynamic translation is enabled or the user leaves the conversation.

Run `pnpm test:nginx` to typecheck the JavaScript test/fixture code and verify HTML
response headers and failure handling in an isolated nginx container with a mock
API (requires Docker or Podman). This also checks the deployment helper's working
directory and failure propagation using a mocked Docker command.

## Environment Variables

### Setup

The project uses separate environment files for different build modes:

- `.env.dev` - Development configuration (automatically loaded by `pnpm dev`)
- `.env.staging` - Staging configuration (must include `VITE_STAGING=true`)
- `.env.production` - Production configuration (must include `VITE_STAGING=false`)
- `.env.sentry-build-plugin` - Build-only Sentry source-map upload credentials

Copy `env.example` to create your local environment files:

```bash
cp env.example .env.dev
```

Edit the files with your configuration values. The typed `processEnv` export reads the values injected by Quasar at build time.

Project, organization and conversation deletion reviews open in SvelteKit in a
new tab. Set `VITE_MANAGEMENT_ORIGIN` to the SvelteKit origin serving the **same
API** for custom deployments. Use a bare HTTPS origin without a trailing slash;
local development also accepts HTTP on loopback. The defaults are
`http://localhost:5173` in development or with a loopback API,
`https://staging.agoracitizen.network` on staging, and
`https://www.agoracitizen.network` in production. Run `make dev-app` alongside
`make dev-legacy` locally. Users may need to sign in again on the other origin.

**Build Process**:

- Development: `pnpm dev` loads `.env.dev` with `env-cmd` before starting Quasar
- Production builds: `pnpm build:staging` and `pnpm build:production` use `env-cmd` to load the appropriate env file before building

Production source-map uploads use an ignored `.env.sentry-build-plugin` file:

```bash
SENTRY_AUTH_TOKEN=your-token
```

The production image scripts pass this file to Docker as a BuildKit secret. It is excluded from the build context, mounted only for the build command, and never added to the frontend bundle or final image. With the file present, build the production image normally:

```bash
pnpm image:buildx:production <tag>
```

We use `env-cmd` because:

- Quasar has no built-in support for staging environments (only dev/production)
- It's consistent with Docker environments
- It ensures all variables (including `VITE_STAGING`) are available when `quasar.config.ts` evaluates

### Validation System

Environment variables are validated using a multi-layer approach:

1. **Schema Definition** ([src/utils/processEnv.ts](src/utils/processEnv.ts)):
   - Single source of truth using zod schema
   - Defines required vs optional variables with types and descriptions
   - Includes production safety checks (e.g., dev-only variables must not be set in production)

2. **TypeScript Types** ([src/env.d.ts](src/env.d.ts)):
   - Types automatically derived from zod schema using `z.infer<typeof envSchema>`
   - Provides IDE autocomplete and compile-time type checking

3. **Build-Time Validation** (custom Vite plugin in [quasar.config.ts](quasar.config.ts)):
   - Runs during `pnpm dev` / `pnpm build` before app starts
   - Calls `validateEnv()` function during Vite's config phase
   - **Build fails immediately** if validation fails (missing/invalid variables)
   - Env object generated dynamically from schema keys (line 247-249)

4. **Runtime Access** ([src/utils/processEnv.ts](src/utils/processEnv.ts)):
   - Explicit `process.env.KEY` reads keep staging and production values separate
   - Provides typed access to environment variables in browser runtime
   - No validation at import time (validation already completed at build time)

For full documentation including variable descriptions and validation rules, see [src/utils/processEnv.ts](src/utils/processEnv.ts).

## Start the app in development mode (hot-code reloading, error reporting, etc.)

Start the app with:
`pnpm dev` in `services/agora` or `make dev-legacy` at the repository root.

`make dev-legacy` captures Quasar dev-server output in `.local/logs/latest/agora.log`. In dev mode, the frontend also forwards browser console calls, runtime errors, unhandled promise rejections, and route changes to `.local/logs/latest/agora-browser.jsonl` through the `devBrowserLogger` boot file. Use `logBrowserEvent` from `src/utils/devLogger.ts` for additional structured browser events while debugging.

Direct `pnpm dev` still works, but it does not create durable log files unless you wrap it with `scripts/dev-log-runner.mjs` from the repository root.

### Project document previews

From `/dev/component-testing`, open **Project page** or **Project conversation
layout**. Use **Participant / Project owner** to compare document versions;
owners see both participant and owner-only versions with separate actions.
**Document requests (dev simulation)** controls normal, slow, access-denied,
failed/retry, and empty scenarios. Click **Jump to documents** to hide the controls
and scroll to the real document section:
below Contact in the desktop sidebar, or below the feed on mobile. The
report-layout preview also includes the sample documents.

The previews use the production components; only the document-access function is
replaced with local fixture URLs. Viewing and downloads do not require an account
or S3; error notifications follow the app's normal online/offline behavior.

HTML documents and Email Updates share `SandboxedHtmlFrame.vue` with explicit
policies. Email previews and legacy documents are script-free. Newly uploaded
HTML reports may run their own hash-authorized inline scripts in an isolated
iframe, without same-origin privileges, forms, or popups. PDFs use the browser's
native viewer. Document uploads are limited to 50 MiB per file; owner download
filenames include an `-owner` suffix.

## Browser Support

The browser compilation targets are defined once in [`.browserslistrc`](./.browserslistrc). They are consumed by Autoprefixer and by `@vitejs/plugin-legacy` during production builds. Vite's CSS output target is aligned with the same version floors in [`quasar.config.ts`](./quasar.config.ts).

Production builds use differential delivery:

- Modern browsers receive the native ESM build.
- Older browsers receive a SystemJS build transpiled by Babel.
- Both builds receive ECMAScript polyfills selected from core-js based on actual usage across application and bundled third-party chunks.

These targets describe compilation, not an unconditional support guarantee. Autoprefixer and Vite do not transform every modern CSS feature, and Vue 3 requires native ES2016 capabilities. The legacy build cannot supply fundamental platform behavior such as `Proxy`, functional IndexedDB, WebCrypto, or reliable browser storage. Browsers missing capabilities required by a particular flow must receive a degraded or unsupported-browser experience rather than a hand-written global polyfill.

The legacy path is generated only by production builds. Browser compatibility must therefore be tested against `pnpm build:dev`, `pnpm build:staging`, or `pnpm build:production`, not only the development server. In-app browsers such as WeChat can use device-specific kernels, so support claims require testing the built application on representative physical devices.

Keystore operations prefer the native Web Locks API for cross-tab coordination. Supported browsers without Web Locks use the maintained `browser-tabs-lock` fallback without modifying browser globals.

First-party frontend UUID generation uses Quasar's `uid()` helper with native WebCrypto, so these flows do not require the newer `crypto.randomUUID()` API. This covers draft correlation and client-generated idempotency keys. UUID validation still uses the shared Zod schemas.

Startup loads FormatJS only when Segmenter is missing, preserving native locale prerequisites. Vite transpiles these lazy chunks; build scripts check all legacy bundles for ES2016 syntax. ESLint blocks direct UUID/Segmenter access outside approved boundaries; `pnpm lint:compat` audits frontend and canonical shared code for other compatibility gaps as warnings.

## Logos

Currently we are not bundling company logos in the source code due to copyright.
Please add them manually to the following folder:

`public/development/logos`

## Capacitor Build

New builds have the following requirements:

- Version number to be updated in the `build.gradle` file for the app module
- The signed bundle needs to be a release build instead of a debug build

```
quasar dev -m capacitor -T android
quasar dev -m capacitor -T ios
```

## Lint the files

```bash
pnpm lint
```

## Format the files

```bash
pnpm format:write
```

## Build the app for production

```bash
pnpm build:production
```

## Customize the configuration

See [Configuring quasar.config.js](https://v2.quasar.dev/quasar-cli-vite/quasar-config-js).

## Icon Genie Bootstrap Commands

Generate the json configuration file:

`icongenie profile  --output icongenie-profile-png.json --assets spa,capacitor --icon ./icongenie/appIcon.png --theme-color 090f53 --filter png --background ./icongenie/splash-background.png`

`icongenie profile  --output icongenie-profile-splashscreen.json --assets spa,capacitor --icon ./icongenie/splash-set.png --theme-color 090f53 --filter splashscreen --background ./icongenie/splash-background.png`

Generate the actual icons:

`icongenie generate -p ./icongenie-profile-png.json`

`icongenie generate -p ./icongenie-profile-splashscreen.json`

## License

[GPL-3.0-only](COPYING). See the [repository license guide](../../COPYING-README.md).

## Country Flags

MIT - [https://gitlab.com/catamphetamine/country-flag-icons/](https://gitlab.com/catamphetamine/country-flag-icons/)
