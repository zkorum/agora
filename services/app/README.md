# Agora Svelte app (`services/app`)

SvelteKit frontend for Agora's public site and project workspace. Public content
is prerendered; workspace routes use SSR and client-side navigation.

## Tech Stack

- **Framework**: [SvelteKit](https://svelte.dev/docs/kit) with [Svelte 5](https://svelte.dev/docs/svelte) (runes)
- **Styling**: [Tailwind CSS v4](https://tailwindcss.com/) (CSS-first config)
- **Components**: [Bits UI](https://bits-ui.com/) (headless, unstyled)
- **i18n**: [Paraglide.js v3](https://inlang.com/m/gerre34r/library-inlang-paraglideJs) (compile-time, type-safe)
- **Adapter**: `@sveltejs/adapter-netlify` (Netlify Frameworks API)

## Development

```bash
# Install dependencies
pnpm install

# Start dev server
pnpm dev

# Or from repo root:
make dev-landing
```

## Scripts

```bash
pnpm dev          # Start development server
pnpm build        # Production build
pnpm preview      # Preview production build locally

pnpm check        # Type checking (svelte-check)
pnpm lint         # ESLint + Prettier check
pnpm lint:fix     # Auto-fix lint and format issues

pnpm test:unit    # Run Vitest unit tests
pnpm test:e2e     # Run Playwright E2E tests
pnpm test:storybook # Browser regressions against a separate static Storybook build
pnpm test:projects # Mock-backed project creation in an explicit staging build
pnpm storybook    # Browse shared UI components at http://127.0.0.1:6006
pnpm storybook:build # Build a separate, local Storybook in storybook-static/
```

## Browse the shared components with Storybook

Run `pnpm storybook`, then open **http://127.0.0.1:6006**. Choose an individual
component under **Shared** or **Agora** in the sidebar.
Use Storybook's viewport toolbar to review mobile sizes, and its Controls panel
to inspect the inputs exposed by a story. Each story is a live Svelte component,
not a screenshot or a test-results report. Interactions use local fixture state;
there are no API requests, saved settings or real submissions.

## Local fonts

The app and Storybook share repository-owned Albert Sans variable fonts, using
the same version as the Vue app. Upright and real italic faces cover weights
100–900. WOFF2 assets are fingerprinted by Vite and served from our own origin;
the upright face is preloaded through SvelteKit, while italics load on demand.
No external font service or font-package dependency is required. See
[`font provenance and regeneration`](src/lib/assets/fonts/albert-sans/README.md).

## Routes and mock storage

- `/` serves the public landing page. `/home` redirects to `/projects` (307),
  preserving the language. The `(agora)` route group owns the product layout.
- The project mock uses tab-local `sessionStorage`. Gathering and survey
  responses stay in memory for the current workspace and account; neither is
  written to storage or sent to the API. On **Participate**, project survey
  answers apply across the project; activity answers apply only to that
  activity. In the participant report, **My answers** opens the existing survey
  drawer to answer outstanding questions, review saved answers, or withdraw
  either response independently. Finishing closes the drawer; **Review** reopens
  saved answers. The mock follows the activity’s participation setting or its
  project default: account-required accepts email or phone, email verification
  accepts email, and strong verification accepts phone only. Single-method
  verification opens the contact field directly. Demo verification accepts
  any six digits, sends no messages and lasts only for the current
  in-memory session. **My answers** is under **Survey** in Mapping, Prioritizing
  and Gathering. In Gathering, **Your response** opens the participant’s own
  response. **Analysis** opens the report on **Responses**, where participants
  can browse the collection when it’s public. **Analysis → Your response** shows
  participants their own saved response, including in a private Gathering.
  Both views offer **Survey** only when the project or activity has a survey
  question. Facilitators see participant and response totals above the report
  sections. After an activity closes, participants can still review and withdraw saved answers. Reloading
  clears both responses. Viewing a report never requires completing a survey.
  The bell beside each participant project or activity title opens local email
  preferences even when onboarding does not ask. After demo email verification,
  participants can set a project default, follow it, or override it for one
  activity. Onboarding uses the same scoped choices. Neither the email address
  nor the code is saved, no email is sent, and reloading clears the choices.
  Quadratic voting shows participants their own submitted votes. The closed
  Riverside example offers Raw votes and a published Plural Voting ranking based
  on the activity's age-range question. The community selector changes scores
  and ranks, never personal votes. **Learn more: Plural Voting** compares the
  same two votes within one group and across two disjoint groups, and links to
  the COCM paper and its nonnegative reference calculation. The facilitator
  version also explains group sources and Closing vs Live rankings. The same
  **Learn more** is available from the ranking overview as a page inside the
  editor. Leaving that page returns to the unsaved ranking. In Setup or
  Activity settings, the **Plural Voting** switch controls which community
  rankings are offered. Switching it off shows Raw votes without deleting the
  named rankings, their sources, or their default. Use a star beside a ranking
  (including Raw) to change the default. The Add dialog starts starred; Edit
  starts with the saved default state. Unstarring the current default on Save
  makes Raw the default. Cancel leaves it unchanged. Open
  **Project survey**, **This activity’s survey**, or **Linked Mapping’s survey** to add that survey’s eligible
  questions, initially all checked. Opening a new ranking alone selects
  nothing. **Select all** adds the survey’s current eligible questions.
  **Clear all** removes every selection from that survey, including unavailable
  questions and older versions, even while searching. Returning to a survey
  keeps the draft selection, including an empty one. Editing a saved ranking
  keeps its actual subset; newly authored questions are not added retroactively.
  Search real prompts and answer options. **Answer options** previews the
  configured choices, not participant answers. Only single-choice questions
  are selectable; one question is enough.
  Linked survey questions pin the Mapping, question ID and semantic version;
  they require a real link to that Mapping in the same project. Choosing one
  does not select the Mapping’s opinion groups. An unlinked QV has no linked survey.
  **Mapping opinion groups** opens a separate searchable list. An eligible linked Mapping is
  labeled and shown first, not preselected; the rest are sorted by title.
  Saving activity edits opens **Review changes**. It lists just the fields,
  rankings or content being saved. Cancel returns to the edits; **Save changes**
  applies them. When saving a Plural Voting change, **Also close** appears
  under the summary, checked for each open Mapping used by an enabled ranking.
  The same option is available when creating or reopening a QV activity.
  Uncheck a Mapping to keep it open. A Mapping used by several rankings or also
  linked as the activity’s source appears only once.
  **Selected only** filters the current list. Long lists render in batches;
  search covers the whole list without requiring **Load more**.
  **Back to ranking** or Escape
  keeps those choices in the unsaved ranking. The starter project has
  no project survey; add questions under **Participation & Access** on the
  project page. The starter QV activity has optional age and location questions;
  its published sample ranking uses age alone. An older tab gets the second
  question once if its identified sample survey still matches the original
  age-only template in the current language; unrecognized, customized or
  removed surveys stay as they are. Rankings can overlap but cannot use the
  exact same set of questions and Mappings. New
  activities can add their own questions in **Activity settings → Survey**.
  Facilitators can remove rankings and choose a default even after
  close. New calculations omit missing or semantically changed questions and
  Mappings without usable opinion groups, not the ballots. This is separate
  from having a usable source that cannot group every voter. In Riverside,
  both Raw and every saved Plural ranking use the same synthetic individual
  allocations, including in older four-ballot tabs. Missing memberships do
  not disable an option: unmatched credits count without a cross-group match.
  Closing uses the fixture's original source versions and three-group Mapping;
  Live uses the currently available pinned questions and served Mapping groups.
  Neither calculation reads actual participant answers or personal votes.
  Both rankings show the original votes for and against. **Sources** browses
  the selected ranking’s configured inputs. Participants can inspect their own
  saved answer without starting or editing a survey. Facilitators open the
  authorized survey editor (read-only preview for a closed activity).
  Selecting a Mapping first shows the opinion groups used by that ranking.
  The synthetic Closing input pins the three-group Workshop frame; Live takes
  the served candidate and its group sizes together. Group sizes describe the
  Mapping, not the QV electorate. A separate link opens Mapping analysis.
  An unlisted linked Mapping hides its title, survey prompts, links and overlap
  from the participant report. It does not change the synthetic ranking's scores.
  Coverage uses the eligible ballots in the capture: per usable source and,
  when every configured source was used, across all sources. Omitted sources
  have no measured overlap. If a positive cell is below the public threshold
  in the margins, combined categories, or any observed source-presence
  combination, no overlap figures or coverage hints are shown for that ranking.
  Older stored
  activities without a configuration keep Raw alone. Activities
  without a published tally show no community scores. QV has no checkpoint timeline.
- Participant statement drafts are saved on **Save draft**. Known guests and
  signed-in users save to `localStorage` by user and conversation; visitors
  without a user ID save to `sessionStorage` for the current tab. Typing alone
  does not save a draft.
- On the facilitator project page, select an activity title to edit it or open
  its actions menu for shortcuts. Drafts offer **Preview**; published activities
  offer participant-page actions and a confirmation to close or reopen the activity.
  **Duplicate** is available in every activity menu. It opens an independent draft
  in the same project using the saved setup and organizer seeds. Source links,
  participant submissions and results are not copied.
- **Preview** on a facilitator activity opens the participant ballot or response
  form with the current Setup edits and seed content. Closed activities open
  there too, with submissions disabled. Practice statements, votes, responses,
  and survey answers last only until the preview closes. They never enter
  participant History or community results, including when previewing a published activity.
- `/history` shows projects and activities opened in the participant view.
  In mock mode it starts with listed and unlisted examples. These appear as
  **Visited** unless signed in to a registered account, which also previews
  **Participated**. Examples are display-only: they are never saved or sent,
  and a real visit replaces the example for that destination.
  Submitting a response marks participation on this device; browsing,
  opening a survey or preparing a draft does not. History stores identifiers,
  timestamps and participation markers, **never** answers or preview links.
  History does not call the API. Registered accounts keep separate histories
  in this browser’s `localStorage`; guest and anonymous histories live only in
  workspace memory and disappear on reload or identity change. History shows
  at most 50 distinct destinations visited in the last 30 days. Expired entries
  are omitted from reads and pruned when that account’s storage is next
  accessed; nothing runs to erase browser storage while the app is closed.
- `/notifications` shows a private API inbox for signed-in accounts and known
  guests. Anonymous visitors see no Notifications link in production. In
  workspace mock mode they can browse a sample inbox; its read state lives
  only in memory and never goes to the API. Opening either inbox marks regular
  notifications as read. Older entries load on scroll; the Add email reminder
  stays pinned above them and still counts toward the badge.
- A signed-in account menu shows the username and its avatar. Select the
  identity to open **Settings → Account details** in the current workspace
  (`?settings=account`); Back returns to the underlying page. Email and
  masked phone numbers are displayed as text, not editable fields. In
  Jamie’s preview, **Change username** updates the same account, and a
  missing credential can be added with local verification only (any six
  digits; no message is sent). **Add phone number** opens one focused
  verification dialog, using the same searchable country picker, validated
  number field and code input as phone sign-in. Typing an international prefix
  such as `+34` selects its country before the whole number is valid. A shared
  prefix such as `+1` needs more digits to distinguish its destinations.
  Back from the code returns
  to the number; Cancel returns to Account details. Existing credentials
  cannot be replaced.
  Account edits are in memory until reload or logout. The real-account
  view never runs preview credential actions.
- Language settings separate the display language used by the interface
  from the languages the account understands. Only a registered login
  (or Jamie’s explicit preview login) can see spoken languages. At least
  one must be selected. A preview’s saved language choices survive a locale
  reload in the same tab and are discarded on logout. Anonymous visitors
  and known guests can use the display-language picker and legal links.
- In workspace mock mode, **Organizations** in the
  signed-in personal account menu opens `/organizations`. To use the sample
  memberships, choose **Log in → Sign in as Jamie (local preview)**. The
  **Memberships** and **Invitations** tabs each search by organization name.
  Search stays in memory; Back from a review opened in **Invitations** returns
  to that tab. Memberships offer grid and list views. A star marks the
  default owner for new projects. The first eligible organization in creation
  order is the initial default. Use another eligible organization’s **…** menu
  to make it the default. Signing in as Jamie
  selects a local account, not an API session. Only the selection persists
  across tabs/reloads; logging out clears it. Real accounts never inherit
  Jamie’s memberships or invites. A signed-out private deep link keeps its
  URL behind the login gate; signing in does not accept an invitation.
  `/organizations/[organizationSlug]` links to the private `/members`
  roster, the admin-only `/profile` editor, and the listed public profile.
  The shell’s Back link returns to the originating workspace entry, including
  Notifications for an invitation opened there. A direct visit to
  **My organizations** returns to **Projects** via `/home`; direct links to
  nested pages use their canonical parent. The roster shows a synthetic email
  only for memberships that shared it by accepting an invitation; historical
  memberships need not have one. Only admins can invite, change roles, edit the
  public profile, or remove members, and the last admin is protected. The incoming sample
  invitation is available in both My organizations and Notifications. Its
  email-compatible `/invitations/[invitationId]` URL opens a read-only review;
  another account sees an unavailable message. Accepting
  it activates membership; inviting someone never sends email. Repeating an
  invitation to the same address for the same role keeps the original deadline.
  Cancel a pending invitation before offering a different role. Memberships,
  invitations, profile images and the optional new-project owner preference live
  only in memory and reset on reload or account change. Pending offers expire
  after seven days in an open preview. Only listed organizations where the
  member can create projects are offered at creation; the unlisted personal
  backing organization still owns its provisioned project, but is not a
  membership-management destination. Project creation stores
  the chosen owner separately from public credits and never switches accounts.
- `/explore` lists public mock projects and listed projects in the current
  workspace. **Active this week** uses sample counts of distinct contributors
  over seven days, not visits or lifetime participation. The next shelf is
  ordered by creation date and excludes only projects shown on the first shelf.
  Each discovery shelf previews two entries on narrow screens and four at the
  workspace `md` breakpoint. When more exist, the heading links to `/explore/active`,
  `/explore/new` or `/explore/organizations`. Only these full lists append six
  more entries when the end approaches, with a Load more fallback for browsers
  without IntersectionObserver. `?previews=2` preserves the narrow-screen
  exclusion on the New list; a direct link defaults to four. The organizations
  list filters the full set by displayed name (`?q=…`) before pagination.
  Search and organization profiles use the full directory. Search
  opens `/explore/search` with the query and selected tab in the URL.
  `/explore/organizations/[organizationSlug]` lists only explicit public
  credits. Its project filter and layout do not change the main directory.
  The participant page remembers Explore only for same-tab navigation; clean
  links opened independently return to History. Imported previews are never
  directory entries. Explore has no backend integration.
- On the Mapping participant page, **Copy link** opens the exact statement in
  the portable public example. Tab-local submissions have no shareable link.
  Participants can edit or delete their own local submissions; those changes
  do not rewrite published analysis. Reporting a demo statement does not send
  a report to moderators. Only an adapter supplying a real opinion slug and a
  signed-in, registered session may submit to the opinion-report API.
- The mock is enabled in development; staging requires both
  `VITE_STAGING=true` and `VITE_PROJECTS_MOCK=true`. Production disables it.
- In the mock workspace, **Project settings** and published **Activity settings**
  have an **Email updates** section. The **Create update** and **Sent updates**
  tabs switch between the composer and history. **Test and review** prepares
  the recipient preview before the facilitator confirms sending.
  In the project composer, facilitators can search for individual published
  activities or select them all, up to 1,000 per update. The mail shortcut next
  to Settings opens this project composer; on a published activity it preselects
  that activity without locking the audience. Only the composer opened from
  Activity settings or its sent list keeps the audience fixed. Neither tests
  nor confirmations send email.
  Unsent edits stay on the page and are guarded when leaving. Simulated history
  stays in the anonymous workspace session or, for an identified account, in
  that account’s tab-local session storage. History keeps the newest 50 updates;
  long messages and large activity lists can reach the tab-storage budget sooner.

Sign-in uses the HTTP API.

**Temporary legal-page ownership:** The Vue app (`services/agora/src/pages/legal/`)
owns the published privacy policy, terms of service and community guidelines.
Svelte Settings links there until local text and translations are ready. When
migrating the domain, preserve unauthenticated access to `/legal/privacy/`,
`/legal/terms/` and `/legal/guidelines/`.

### Data access and rendering

`src/lib/api/agora/projects.ts` is the small feature-facing API boundary.
The temporary implementation is isolated in `api/agora/mock/`; selection occurs
once at the workspace bootstrap, never inside individual controls. Replacing it
must not require rewriting the form or project screens. See
[`api/agora/README.md`](src/lib/api/agora/README.md) for the removal checklist,
current backend contract gaps and research references.

Keep API integration separate from pure `logic/`, reactive `state/`, feature
`components/` and presentation `ui/`. UI must not import API implementations;
the existing lint boundary enforces this.

The landing/resources pages are statically generated at **build time**, then
served as files—not rendered by a backend on each visit. Product routes retain
SSR for the initial render and client-side SPA navigation afterward. Their
temporary browser-local mock data loads after hydration. Do not disable SSR
globally, keep user state in a module singleton or copy UCAN private keys to a
server to make private SSR possible.

`pnpm test:storybook` uses the existing Playwright dependency to check signed-in
presentation fixtures without adding authentication or a test route to the app.
It builds and serves Storybook separately on port 6007; production page tests
remain in `tests/`. Run these checks sequentially with other builds because they
share generated translations.

This is the real application, not a parallel preview app. Build product screens
under `(agora)` and compose the normal feature components and shared UI.
Temporary sample data lives in one file, `src/lib/mock-data.ts`; it is currently
used by component stories, not `/home`. Future mock and real data sources should
supply the same compositions without introducing another set of screens.

## Storybook implementation boundaries

Stories in `stories/` import the actual UI and feature components. They may
supply props, snippets and deterministic local state, but
must not reimplement product markup. Keep reusable presentation changes in
`src/lib/ui/shared/`, `src/lib/ui/agora/` or the shared Agora compositions, never
in story-only copies. These are production-intended Svelte components, not yet wired
into the Vue application or authenticated production routes.

Storybook deliberately covers the building blocks and their variants, not
whole-screen stories. Full-page composition and integration checks belong to
the normal application routes and Playwright suite, not a separate gallery.

### Components and stateful views

`ui/agora/` contains controlled presentation components: they display values and
emit user actions. Reusable compositions in `components/agora/` own local
interaction state; calculations belong in small `logic/agora/` functions.
Use `WorkspacePageHeading` for workspace page titles. Keep it in the scrolling
content, outside sticky controls or reminders. It renders the H1 and supplies
the same localized title to the top bar when the heading scrolls out of view.
Pass a numeric `count` separately when the full heading needs a badge; it
doesn’t become part of the compact title.

Storybook supplies fixtures to those same source compositions, not a separate
implementation of their behaviour. For quadratic allocation, changing a row
updates the shared budget state and remaining-credit display; the presentation
component owns the sticky balance/submit footer. Submission and persistence
remain outside this preview.

Participation and analysis components receive typed props from their callers.
Keep story fixtures in `mock-data.ts` and workspace examples in `api/agora/mock/`.

### Production boundary

- Storybook and its Svelte story-format addon are **devDependencies**. There is
  no Vitest component-test suite, Vitest Storybook addon, jsdom or browser-test
  provider added by this setup. Storybook itself has transitive testing utilities;
  that does not enable a component-test runner.
- `.storybook/vite.config.ts` is independent of the production `vite.config.ts`:
  it loads Svelte, Tailwind and the existing Paraglide message generator, not Kit
  routing, Netlify or Sentry. Message generation lets localized shared components
  work on a fresh checkout; it uses the same output/strategy as the app.
  Presentation stories currently do not need Kit module mocks.
- The normal `pnpm build` / Netlify pipeline is unchanged and does not run
  Storybook. `storybook-static/` is separate ignored output, not deployment input.
- Application source may not import Storybook or story/config files (enforced by
  ESLint). Production Tailwind scans `src/`; `.storybook/preview.css` also
  scans `stories/` so fixture utilities work without being shipped in production.
  Storybook telemetry is off.
- There is no `/dev/design-system` gallery or preview-specific build configuration.
  Production checks exercise `/home` and the public landing page directly.
  Product routes do not import or ship the unused Storybook sample data.
- Existing Vitest logic tests and Playwright page tests remain separate. Run
  checks, tests and production builds sequentially as noted below.

### OpenCode MCP integration

The official `@storybook/addon-mcp` serves **http://127.0.0.1:6006/mcp** while
`pnpm storybook` is running. The repository's `opencode.json` configures it as
`agora-storybook`, with automatic connection disabled. No separate skill
installation is required. When story-authoring guidance or previews are useful,
start Storybook, temporarily set this server's `disabled` field to `false`, and
check the connection with `opencode mcp list` (or `/mcps` in OpenCode). OpenCode
reloads configuration automatically. Restore `disabled: true` after use; normal
application development does not require this server.

Only the development toolset is enabled: story-authoring instructions and
previews. Component-manifest lookup is unavailable for Svelte in Storybook
10.6, and the test toolset is deliberately disabled; do not install the Vitest
addon just to enable it. The endpoint is local development tooling, never a
production application route. Start Storybook before using its MCP tools.

## Dependency and Build Notes

- SvelteKit configuration lives in `vite.config.ts`; Kit 3 no longer uses `svelte.config.js`.
- Framework and adapter pins follow the five-day dependency release-age policy.
- Kit 3.4.0 requires TypeScript `^6.0.0` and typescript-eslint 8.73.0 requires `<6.1.0`. Keep TypeScript on 6.0 until both support 7.
- Netlify output uses `.netlify/v1/`; prerendered pages and client assets remain in `build/`. Local Netlify CLI previews require CLI 17.31.0 or later.
- Use `SENTRY_UPLOAD_SOURCEMAPS=false VITE_STAGING=true pnpm build` for local build verification without publishing source maps or runtime telemetry. Normal production builds retain source-map uploads. Server instrumentation is disabled during builds, development and staging.
- Run `pnpm check`, unit tests and builds sequentially: these commands can regenerate the same Paraglide output.
- Bits UI currently uses Kit-independent exports from Runed 0.35.1. Runed's optional Kit peer range still targets Kit 2; its separate `runed/kit` helpers have incompatible navigation options and are blocked by ESLint. The peer warning is retained rather than declaring unsupported compatibility through an override.
- Security overrides in `pnpm-workspace.yaml` cover typography's selector parser,
  Minimatch 10 callers, the OpenAPI generator's YAML parser and UCAN's Ed25519
  plugin. Check `pnpm audit` against an override-free resolution when revisiting them.

### Sentry 11

- `@sentry/sveltekit` is pinned to **11.16.0**, eligible under the five-day policy.
  Its bundler dependency supplies patched Glob 14 directly; no Glob override or
  old `@sentry/cli` build-script allowance is needed.
- The build plugin comes from `@sentry/sveltekit/vite`. Source-map options are
  top-level `sourcemaps`, retaining the existing upload opt-out, asset paths and
  post-upload deletion. Runtime imports do not import the Vite entry point.
- `src/lib/sentry-options.ts` shares canonical browser/server-checked options.
  The explicit `dataCollection` policy preserves the restrictive v10 baseline;
  v11's defaults would otherwise enable cookies, bodies and other sensitive
  content. One header policy applies in both directions. This is Sentry's
  [documented migration](https://docs.sentry.io/platforms/javascript/guides/sveltekit/migration/v10-to-v11/#data-collection),
  not a custom SDK wrapper or a guarantee that manually attached data is safe.
- Sampling stays at 10% client / 100% server. SDK initialization stays disabled
  in development/staging and during server builds. Removed `enableLogs` is not
  replaced by a console-logging integration. SvelteKit's default OpenTelemetry
  bridge remains enabled; no second tracer provider is added.
- Tracing uses v11's streamed-span lifecycle. Review Sentry dashboards/alerts
  that rely on transaction events, old span names/ops/attributes, or browser
  crash-free session rates; these external settings cannot be verified here.
- `browser-targets.ts` shares JavaScript/CSS transform targets between the app
  and Storybook: ES2020, Chrome 86, Firefox 91 and Safari/iOS Safari 15. Safari 14
  is no longer an SDK-supported target. Existing Tailwind 4 native CSS browser
  requirements still apply. `html-to-text` is pinned to 9.0.5, matching shared
  and Vue: version 10 requires ES2022 built-ins even to initialize the shared
  converter. For `sanitize-html`'s parser, the app and Storybook use Rolldown
  to replace `Object.hasOwn` with an import of `hasown` without patching globals.
  The app and Storybook load a grapheme-segmentation polyfill only on browsers
  without `Intl.Segmenter`, so rich-text limits count characters consistently.
  The app and Netlify use Node 26.13.1, which satisfies Sentry 11's requirements.

## Project Structure

```
src/
  app.html              # HTML shell
  app.css               # Tailwind CSS v4 entry
  lib/
    ui/                 # Design system (Bits UI wrappers)
      shared/           # Core design system (Button, Dialog, Icons)
      agora/            # Controlled product presentation components
      landing/          # Landing-specific UI (if needed)
    components/         # Application features (business logic)
      shared/           # Reusable landing/blog components
      landing/          # Landing page sections
      agora/            # Product compositions and local interaction state
    logic/              # Pure TS functions + colocated tests
      shared/           # Shared utilities (usually starts here)
      landing/          # Landing-specific logic (if needed)
      agora/            # Pure product calculations and tests
    state/              # Reactive state (.svelte.ts)
      shared/           # Global config, feature flags (usually starts here)
      landing/          # Landing-specific state (if needed)
    server/             # Server-only code
      landing/          # Blog, marketing data
    posts/              # Markdown blog posts by locale
    paraglide/          # Generated i18n runtime
    assets/             # Vite-processed images (enhanced:img, cache-busted)
  routes/
    +layout.svelte      # Root layout
    +page.svelte        # Landing page (/)
    blog/               # Blog (/blog)
messages/               # Paraglide translation files
static/                 # Unprocessed static files (favicons, OG images, blog images)
tests/                  # Playwright E2E tests
```

Feature areas: `shared/`, `landing/`, `agora/`.

`app` names this entire Svelte service, not a feature folder. Within each layer,
`agora/` owns the product experience (projects, statements, participation and
voting); `landing/` owns public marketing/resources; `shared/` owns domain-neutral
building blocks reusable across them. Reuse across product screens, or between
server and client, does not by itself make code shared. For example, quadratic
calculations belong in `logic/agora/`, resource contracts in `logic/landing/`, and
generic controls in `ui/shared/`. This is separate from the older Vue service at
`services/agora`; do not import that application's implementation here.

## Coding Guidelines

### File Naming

Use **kebab-case** for all files: `gradient-button.svelte`, `language-switcher.svelte`

### Path Aliases

Feature aliases are configured in `vite.config.ts`. Kit's former automatic
`$lib` alias is replaced by the native `#lib/*` package import in `package.json`;
use explicit module extensions, for example `#lib/seo.js`.

| Alias         | Path                 | Purpose                          |
| ------------- | -------------------- | -------------------------------- |
| `$ui`         | `src/lib/ui`         | Design system (Bits UI wrappers) |
| `$components` | `src/lib/components` | Application features             |
| `$logic`      | `src/lib/logic`      | Pure functions                   |
| `$state`      | `src/lib/state`      | Reactive state                   |
| `$server`     | `src/lib/server`     | Server-only code                 |

**Note:** After adding/changing aliases, run `pnpm dev` once to auto-generate tsconfig paths.

### Import Rules

```typescript
// Direct imports with aliases and explicit extensions
import Button from "$ui/shared/button.svelte";
import GradientText from "$ui/shared/gradient-text.svelte";
import Header from "$components/landing/header.svelte";
import { getRemainingCredits } from "$logic/agora/quadratic-allocation.js";

// ❌ BAD - barrel imports (breaks tree-shaking)
import { Button, Dialog } from "$ui/shared";

// ❌ BAD - direct Bits UI (always use $ui/ wrappers)
import { Button } from "bits-ui";
```

**Rules:**

- **No barrel files** (`index.ts` re-exports) - breaks tree-shaking
- **No cross-feature imports** - landing-specific code imports only from `landing/` or `shared/`
- **Never import Bits UI directly** - always use `$ui/` wrappers

The Bits restriction applies **outside `ui/`**: the wrappers themselves are the
intended Bits integration point. Do not import Vue, Vue Router or Quasar into this
Svelte app.

### Enforced lint contracts

`pnpm lint` runs ESLint with **zero warnings allowed**, then checks formatting.
Generic checks use the maintained TypeScript/Svelte/import plugins,
`eslint-plugin-check-file`, and ESLint Community's comment rules. The remaining
local rules in `eslint/app-policy.js` express our import policy and handle
Svelte-aware barrel exports/HTML lint directives. They build on the maintained
ESLint static-value utilities and TypeScript resolver; none ships with the app.
The evaluated `eslint-plugin-no-barrel-files` was removed because its root-program
scan misses exports inside Svelte module scripts; regression tests cover both
TypeScript and Svelte rather than assuming generic plugin coverage.

- Type assertions are prohibited; `as const` remains supported. Non-null
  assertions, unsafe operations and TypeScript suppression directives are also
  rejected. Inline ESLint configuration cannot weaken the checks; legitimate
  exceptions must be narrow and documented in the configuration.
- Promise checks apply to **unit and Playwright tests**, not just production
  code. Await browser actions and retrying assertions. Built-in prototype
  extension is forbidden.
- Authored filenames use kebab-case, with reserved Kit route/type names and
  ordinary dotted config/declaration suffixes supported. Tests must end in
  `.test.ts`; `.spec.*` and other `.test.*` extensions fail lint.
- Authored library re-export barrels are forbidden, including renamed barrels
  and forwarding imported bindings. Import the defining module instead. Route
  exports, actual definitions and declaration modules are not blanket-banned.
- Production source cannot import test, story, Storybook or lint-tool modules,
  including local test files. Guards cover static imports/re-exports and dynamic
  imports whose paths can be evaluated statically: literals, templates,
  concatenations and constant bindings. Explicit Vite glob paths are also
  checked. Source JS and rune modules are included.
- Source imports stay in this app, canonical `services/shared/src` code, or
  the UCAN contract and phone-number type policy in `services/shared-app-api/src/ucan`
  and `services/shared-app-api/src/phone.ts`. UI
  cannot depend on feature components, application state or server code; pure
  logic cannot depend on UI, state, server code or navigation APIs. State cannot
  depend on UI/components/server code. Library layers cannot depend on routes.
  Cross-feature dependencies must use genuinely shared code, not another
  feature's folders. Tests can inspect layers directly.
- Svelte checks require TypeScript on script blocks, explicit native button
  types, safe new-tab links and SSR-safe top-level browser access, including Kit 3
  `$app/env` guards. Debug tags/inspection are errors. Raw HTML is restricted to
  the resource `[slug]` page's repository-owned Markdown, the sanitized project
  description in project detail, and the Prioritizing item component, which
  sanitizes every document with the shared output allowlist.

`pnpm test:unit --run eslint/app-policy.test.ts` checks the effective configuration
against allowed code and regression/bypass cases, outside production source.
Runtime-computed imports and the files matched by broad globs still require
production dependency/build review.
Lint does not prove Figma fidelity, complete widget passthrough, state ownership,
RTL layout or lifecycle/interaction correctness; keep those in types, browser and
logic tests, and review. The navigation lint exception for Paraglide is retained;
the installed resolve-only rule does not model `localizeHref()`.

**Rule:** If landing/blog code needs the same utility or component, move it to `shared/` first.

### ui/ vs components/

| Folder        | Purpose                                                                                                                   | Examples                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `ui/`         | Design system wrappers on Bits UI. Views only, no business logic. Can have internal UI state (open/closed, hover, focus). | Button, Input, Dialog, Icons, GradientText, Badge, Spinner, Card, Tooltip |
| `components/` | Application features with business logic (data fetching, API calls, validation). Compose `$ui/` primitives.               | LoginForm, Navbar, ConversationCard, ConfirmDeleteDialog, CommentThread   |

**`ui/` = Design System Abstraction Layer:**

Use Tailwind utilities for component and story styling. Shared design tokens and
Tailwind utilities belong in `src/app.css`. Bind runtime values such as vote
percentages through `style:--amount={value}` and consume them in a utility;
do not add scoped stylesheets, inline style strings, or static style directives.
`app-policy/use-design-system` checks all Svelte markup, including stories.
There are no per-file exemptions. Use shared controls in features, pages and
stories. Use Bits UI inside the wrapper when it provides the behavior; native
form elements in the wrapper are appropriate for ordinary text or number entry.
For example, the Mapping display selector and activity-type picker both use
`SelectionCard` in radio mode, while cards that immediately start a new draft
use the same component in action mode.

- **NEVER use Bits UI directly** in `components/` or routes
- **ALWAYS import from `$ui/`** - this is your internal design system
- If you swap Bits UI for another library, only `ui/` needs to change
- **Build UI primitive wrappers on Bits UI.** Components use `$ui/`; `$ui/`
  wraps Bits UI. Keep product styling and the public component contract in that
  wrapper, and reuse Bits UI's underlying behavior rather than reimplementing it.
- Reuse existing higher-level `$ui/` components first. Within UI, prefer the
  appropriate higher-level Bits UI component (Dialog, Select, RadioGroup, Tabs,
  etc.), composing other UI pieces as needed. Reach for low-level primitives
  such as Bits UI Button when building custom controls—not to rebuild behavior
  that a higher-level component already provides.

For primitive wrappers, derive props from the corresponding Bits UI types rather
than maintaining a second handwritten copy. Preserve the primitive's supported
events, refs and snippets, alongside design-system variants. Keep multi-part
component options explicit rather than flattening unrelated root/content props
into one ambiguous object. Feature components still import only from `$ui/`;
ESLint enforces this boundary.

**Quick test:** "If I swap Bits UI for another library, does this file change?"

- Yes → `ui/`
- No → `components/`

### Component Hierarchy (Routes → Components → UI)

Routes and layouts should be simple and readable by composing components, not containing business logic directly.

```
+page.svelte / +layout.svelte
    └── imports from $components/
            └── composes granular components
                    └── uses $ui/ primitives (Button, Input, etc.)
```

**Rules:**

- **Routes (`+page.svelte`)**: Only layout and component composition. No business logic.
- **Components (`$components/`)**: Feature logic, data fetching, state management. Compose UI primitives.
- **UI (`$ui/`)**: Pure presentation. Bits UI wrappers. No business logic.

**Example:**

```svelte
<!-- routes/+page.svelte - SIMPLE, just composition -->
<script>
  import HeroSection from "$components/landing/hero-section.svelte";
  import ForCitizens from "$components/landing/for-citizens.svelte";
  import Footer from "$components/landing/footer.svelte";
</script>

<HeroSection />
<ForCitizens />
<Footer />
```

```svelte
<!-- components/landing/hero-section.svelte - Feature component -->
<script>
  import Button from "$ui/shared/button.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  // Business logic here
</script>

<section>
  <GradientText>Welcome</GradientText>
  <Button onclick={handleClick}>Get Started</Button>
</section>
```

**Goal:** Routes should read like a table of contents. All complexity lives in components.

### When to Move Code to `shared/`

| Folder        | Promote to `shared/` when...                                                          |
| ------------- | ------------------------------------------------------------------------------------- |
| `ui/`         | **Usually starts in shared** - design system components are inherently reusable       |
| `logic/`      | **Usually starts in shared** - pure functions are easy to share                       |
| `components/` | **Wait until mature** - only when 2+ features need it AND it's stable                 |
| `state/`      | **Rare** - most state is feature-specific; only truly global config belongs in shared |

Move to `shared/` only when:

1. **Two or more features** actually need it (not preemptively)
2. The code is **stable** (not actively changing)
3. It has **no feature-specific dependencies**

Don't preemptively put things in `shared/` - start in feature folders and promote when needed.

### State Management & SSR Safety

**The Problem:** Module-level `$state()` is shared across ALL server requests:

```
SERVER (single Node.js process)
┌─────────────────────────────────────────────────────┐
│  // state/shared/user.svelte.ts                     │
│  export const userState = $state({ name: '' });     │
│                                                     │
│  This SINGLE object is shared by ALL requests!     │
└─────────────────────────────────────────────────────┘
         │                           │
    Request A (Alice)           Request B (Bob)
         │                           │
    userState.name = 'Alice'    userState.name = 'Bob'
         │                           │
    ⚠️ Alice might see "Hello Bob" if requests overlap!
```

**When You DON'T Need Context API (Simpler):**

```typescript
// Static configuration does not need reactive state.
export const config = {
  apiUrl: "https://api.example.com",
  features: { darkMode: true },
} as const;
```

```svelte
<!-- ✅ SAFE: Client-side only data (onMount) -->
<script>
  import { onMount } from "svelte";
  let user = $state(null);

  onMount(async () => {
    user = await fetchCurrentUser(); // Runs only in browser
  });
</script>
```

```svelte
<!-- ✅ SAFE: SSG pages (prerender=true) - built once at build time -->
<!-- No user-specific data, no SSR state issues -->
```

**When You NEED Context API (Server-Side User Data):**

Keep server-loaded data in the page/component tree. Pass it through props; use
typed context only when descendants need shared ownership. Do not copy request
data into module-level state. Treat load data as reactive because Kit reuses
components during navigation:

```svelte
<!-- +layout.svelte -->
<script lang="ts">
  import type { LayoutProps } from "./$types.js";
  let { data, children }: LayoutProps = $props();
  // Use data directly or derive values; do not capture its initial value.
</script>

{@render children()}
```

**Decision Guide:**

| Scenario                      | Use `state/` folder | Use Context API | Use local `$state` |
| ----------------------------- | ------------------- | --------------- | ------------------ |
| App config, feature flags     | ✅                  |                 |                    |
| i18n locale strings           | ✅                  |                 |                    |
| User data (client-side fetch) |                     |                 | ✅ (in component)  |
| User data (server-side load)  |                     | ✅              |                    |
| Form state, UI state          |                     |                 | ✅ (in component)  |

**Default to the simplest option.** Use `$derived` for computed values and reserve
`$effect` for external side effects. Prefer attachments for element-owned DOM
observers/listeners, with cleanup when the element is removed.

### Testing Strategy

| Layer                | Tool         | What it tests                                 |
| -------------------- | ------------ | --------------------------------------------- |
| **Unit tests**       | Vitest       | Pure logic in `.ts` and `.svelte.ts` files    |
| **Component review** | Storybook 10 | Actual shared components and fixture variants |
| **E2E tests**        | Playwright   | Full app user flows                           |

No Vitest component-test addon, Svelte Testing Library or DOM test environment is
configured. Do not add another test stack by default. Storybook is local tooling,
not a production deployment. Use semantic Playwright queries for integration,
keyboard/focus, responsive/RTL and scrolling regressions.

When a browser test locates a control by its translated name or checks a
notification, use the page locale’s `messages/*.json` entry. For messages with
parameters, call the generated Paraglide function with the expected values.
Keep fixture content and user-entered text literal.

### Testing File Patterns

Use **`.test.ts`** consistently, not `.spec.ts`. Runner configuration separates
colocated unit tests in `src/` from Playwright integration tests in `tests/`.
ESLint rejects `.spec.*` and other `.test.*` extensions so they cannot silently
bypass the configured test runners. Lint-policy unit tests live in `eslint/`;
normal application unit tests remain colocated in `src/`.

| File Type                  | Test File                | Example                     |
| -------------------------- | ------------------------ | --------------------------- |
| Pure functions (`.ts`)     | `*.test.ts`              | `validation.test.ts`        |
| Reactive module public API | `*.test.ts`              | `scroll-visibility.test.ts` |
| Component integration      | Playwright on app routes | `tests/home.test.ts`        |
| User flows                 | Playwright               | `tests/hello.test.ts`       |

### Testing Best Practices

| Scenario               | Approach                                      |
| ---------------------- | --------------------------------------------- |
| Logic/state modules    | Test their public input → output contract     |
| Effects and lifecycle  | Playwright in the actual browser              |
| Component interactions | Playwright semantic queries and user actions  |
| Async/loading states   | Playwright's retrying assertions              |
| Network errors         | Mock `fetch` with `vi.spyOn(global, 'fetch')` |

**Best practice:** Extract testable logic into `logic/` or `state/`. Focus on testing critical logic, not quantity.

Use browser checks for meaningful UI contracts; visual captures remain review
evidence until screenshot baselines receive explicit approval.

### Example: Testing Pure Functions

```
logic/shared/validation.ts
logic/shared/validation.test.ts
```

### Example: Testing Reactive State

Import the rune module into a normal `.test.ts` file and test its public API.
The current Vitest configuration runs in Node with server-side Svelte resolution;
browser effects do not run there. Keep DOM/lifecycle coverage in Playwright
rather than adding a second runtime or component-test setup by default.

```typescript
import { expect, test } from "vitest";
import { createScrollVisibility } from "./scroll-visibility.svelte.js";

test("scrolling past the threshold hides the header", () => {
  const visibility = createScrollVisibility({ threshold: 50 });
  visibility.update(60);
  expect(visibility.hidden).toBe(true);
});
```

### Images

This project uses two directories for images, each with distinct behavior:

| Directory         | Behavior                                                                                                                       | Use for                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `src/lib/assets/` | Processed by Vite at build time — generates WebP/AVIF formats, responsive `srcset`, content-hashed filenames for cache-busting | Images referenced in `.svelte` component templates                                                  |
| `static/images/`  | Served as-is at `/images/...`, no processing                                                                                   | Favicons, Open Graph/meta images, blog markdown images — anything needing a stable, predictable URL |

**Why two directories?** `@sveltejs/enhanced-img` can only optimize images that are imported through Vite's module system. HTML `<link>` tags (favicons), `<meta>` tags (Open Graph), and markdown `<img>` tags are outside Vite's scope and need plain URLs from `static/`.

#### `src/lib/assets/` — Vite-processed images

Use `<enhanced:img>` for images in Svelte component templates. At build time, it generates a `<picture>` element with multiple formats (WebP, AVIF) and sizes.

**Static src (single image in template):**

```svelte
<enhanced:img
  src="#lib/assets/hero.png"
  alt="Hero"
  sizes="min(1376px, 100vw)"
/>
```

**Dynamic src (images in arrays/loops) — use `?enhanced` imports:**

```svelte
<script lang="ts">
  import heroImg from "#lib/assets/hero.png?enhanced";
  import featureImg from "#lib/assets/feature.png?enhanced";

  const items = [
    { img: heroImg, label: "Hero" },
    { img: featureImg, label: "Feature" },
  ];
</script>

{#each items as item (item.label)}
  <enhanced:img src={item.img} alt={item.label} sizes="270px" />
{/each}
```

**SVGs — use standard Vite imports (not `enhanced:img`):**

```svelte
<script lang="ts">
  import logo from "#lib/assets/logo.svg";
</script>

<img src={logo} alt="Logo" />
```

SVGs get content-hashed filenames for cache-busting but don't need format conversion.

**`sizes` attribute guidelines:**

| Image type                 | `sizes` value                    | Why                                 |
| -------------------------- | -------------------------------- | ----------------------------------- |
| Full-width hero/background | `min(1376px, 100vw)`             | Capped at max container width       |
| Half-width (2-column grid) | `(min-width: 768px) 50vw, 100vw` | Full on mobile, half on desktop     |
| Fixed-width element        | `350px` or `270px`               | Match the CSS width                 |
| Small logos/icons          | Omit                             | Not worth generating multiple sizes |

**LCP image:** Set `fetchpriority="high"` on the largest contentful paint image (typically the hero background) so the browser prioritizes loading it.

#### `static/images/` — unprocessed files

Files here are served directly at `/images/...` with no build-time processing. Use for:

- **Favicons** — `<link rel="icon">` tags need stable paths
- **Open Graph / Twitter Card images** — social crawlers need absolute URLs
- **Blog images** — referenced from markdown via raw `<img>` HTML, outside Vite's module system

## Rendering Strategy

- **Landing page** (`/`): Currently SSG, but embedded in app to allow SSR when "Explore Conversations" needs database access
- **Blog posts** (`/blog/[slug]`): Prerendered at build time from markdown
- **Dynamic pages**: SSR + CSR hydration (SvelteKit default)

Per-route configuration allows mixing SSG/SSR/CSR as features evolve.

## Internationalization

Uses Paraglide.js v2 with URL-based locale routing:

- `/` → English (default)
- `/ar` → Arabic
- `/zh-hans` → Simplified Chinese
- `/zh-hant` → Traditional Chinese
- `/fr` → French
- `/de` → German
- `/he` → Hebrew
- `/hi` → Hindi
- `/ja` → Japanese
- `/ky` → Kyrgyz
- `/fa` → Persian
- `/ru` → Russian
- `/es` → Spanish

Translation files are in `messages/*.json`. The compiler generates type-safe message functions.

Both frontends list English first, then the other display languages alphabetically by English name, with the Chinese variants together. The Quasar app takes this order from `ZodSupportedDisplayLanguageCodes` in `services/shared/src/languages.ts`. Chinese locale codes use lowercase URL prefixes here (`zh-hans`, `zh-hant`) and title-case script subtags in the Quasar app (`zh-Hans`, `zh-Hant`). The much larger spoken-language list describes content languages, not available UI translations.

`project.inlang/settings.json` is the landing locale source of truth. The server injects its generated locale list into `app.html`, and the language switcher and FAQ use the same generated types. Localized URLs take precedence over stored/device preferences. Arabic, Persian, and Hebrew pages also render with `dir="rtl"` on the server, including when JavaScript is disabled.

Localization tests check parity with the Quasar UI languages, message keys and placeholders, translated resource availability, and copied English paragraphs. Browser tests exercise the FAQ, case-study navigation, and mobile layout in every language.

## Environment Variables

Environment variables are validated at build time. See `src/lib/paraglide/` for i18n config.

For production deployment, configure:

- `ORIGIN` - The app's public URL (required for SSR)
- `VITE_SENTRY_ENABLED=true` - Opt in to production Sentry reporting at build time. Netlify sets this only for its production context; leave it unset for local builds and tests.

## OpenAPI client

`openapi-ts.config.ts` generates a Fetch SDK, TypeScript wire types and Zod response validators from
`../api/openapi-zkorum.json` into `src/lib/api/generated/`. This directory belongs
to the generator; keep handwritten feature code outside it. The app build consumes
the checked-in output and does not require a running API or Docker.

- **Changed a shared DTO?** Edit canonical source, run `make sync` from the root,
  and let the development API emit the updated spec. Sync does not generate SDKs.
- **Changed the spec?** Run `make generate` for all clients. `make dev-generate`
  watches the spec and the Svelte generator config.
- **Working on Svelte generation only?** Run `make generate-svelte` from the root
  or `pnpm generate:api` here. Include the generated changes with the input change.

Import operations from `#lib/api/generated/sdk.gen.js` and types from
`#lib/api/generated/types.gen.js`. Operations require an explicit client so
SvelteKit callers can supply request-scoped `fetch` rather than share credentials
through a module singleton. Generate the HTTP contract only: a POST can be a
read or a write, so cache and retry behavior belong to the consuming feature.

SDK operations validate successful JSON payloads with a declared response schema.
Use the SDK result directly; don't import a shared DTO or repeat `.parse()` in
the feature. Timestamps stay strings on the wire. A validation error means the
payload did not match the contract, not that the API was unreachable.
`createApiClient` rejects a non-JSON or explicitly empty success when an operation
expects validated JSON. The realtime stream needs validation per event.

Create a client per SvelteKit request with `createApiClient({ apiOrigin, fetch })`,
passing the load event's `fetch`. Browser callers can pass `window.fetch`.
For signed requests, supply `authorizationFor(request)`, which returns the full
Authorization header value for the final request URL and method.

For device-authenticated browser calls use
`createBrowserSessionClient({ apiOrigin, audience, fetch })`. It loads the UCAN
signer on the first signed request. The signer uses the same origin-scoped
IndexedDB keys, cross-tab lock and RSA DID encoding as Vue. Each request gets a
fresh nonce and a 30-second token scoped to its path, method and API audience.
Private keys stay in the browser. A different origin has its own device identity.

To try sign-in locally, run `make dev-api` and `make dev-landing` from the repo
root in separate terminals. Open `/projects` at the URL printed by Vite
(normally `http://localhost:5173`) and click **Log in**. For email, use the code
printed in the API terminal. Local phone delivery does not send an SMS or print
a code: use a number in the API's `SPECIALLY_AUTHORIZED_PHONES` that is allowed
by its [phone policy](../api/README.md#phone-country-policy), and enter its
six-digit `TEST_CODE` (`000000` by default). When the API requires
Turnstile, configure the corresponding public `VITE_TURNSTILE_SITE_KEY` in
this app. Development Fastify accepts the default Vite origin.
To inspect signing alone, open `/dev/session` and click **Check session**.
The dev page defaults to `http://127.0.0.1:8084` and
`did:web:localhost%3A8084`; override `VITE_API_ORIGIN` and `VITE_BACK_DID` if needed.

The product workspace uses the same development defaults. For a deployed build,
set **both** `VITE_API_ORIGIN` (an HTTPS origin) and `VITE_BACK_DID` (the
audience Fastify accepts), and allow the workspace origin in the API's CORS
configuration. Without those settings product sign-in is unavailable. Keys are
origin-local; pointing two different frontends at the same API does not share
their device sessions.

The workspace shares one in-memory active-session query across navigation.
It stays fresh for 30 seconds and refreshes stale data on focus or reconnect.
A failed refresh keeps the last confirmed account. **Log in** reuses fresh
data or joins one session check, then shows the account or opens sign-in.
A `401` on another signed request rechecks the session without replaying the
request; a `403` or network failure does not trigger sign-in. An explicit identity
transition resets that query and cancels stale reads before displaying the
new session. For UCAN, Fastify will not sign a retired registered device back
in. On explicit sign-in from that state, the browser checks that key's status
again and replaces it only if it is still current and retired.

Private workspace routes set `requiredIdentity` in page data: `"registered"`
for facilitator drafts or `"known-device"` for notifications, which guests
can also receive. The layout keeps the requested URL while sign-in completes.
Mock previews omit this requirement. Fastify authorizes protected data and actions.

The **Login / Sign up** flow (`24306:3050`) distinguishes logging in from
creating an account. Phone availability follows the API policy for the
selected intent. The dialog sends each OTP request directly so neither the
contact details, code, nor SMS challenge token enters the shared query or
mutation cache. On the username screen, shuffle suggests a name; only
Confirm saves it.

The first read is `fetchFeedHead({ client, sortAlgorithm: "new", signal })`.
Use the development Fastify origin (normally `http://localhost:8084`) or run
`pnpm dev:api-scenario unavailable reset slow ok` in `services/app` and use
`http://127.0.0.1:4184`. Each valid feed-head POST consumes one step: HTTP 503,
a dropped connection, a one-second delay, or immediate success. After the last
step the scenario serves successful reads until stopped.

To inspect contextual recovery, start `pnpm dev:api-scenario unavailable unavailable ok`,
then in another terminal run `VITE_API_ORIGIN=http://127.0.0.1:4184 pnpm dev`
and open `/dev/feed-head`. The anonymous feed-head query retries a transient
failure once; **Retry** sends a fresh request, and a failed refresh keeps the
last successful result visible. Contract failures are not retried. If a
`Retry-After` delay exceeds five seconds, the section offers manual Retry instead
of keeping a spinner up. The standalone scenario and page are for development.
Run `pnpm test:api-recovery` for the browser check, including an offline refresh.

`src/lib/api/email-sign-in.ts` uses the generated email operations. Requesting or
verifying a code is an explicit mutation with no offline queue or automatic retry.
If verification may have committed but its reply is lost or invalid, the client
checks the same device's session once. Only an active, registered session with
the requested email confirms access. An inconclusive result can be checked again
without resubmitting the OTP; it does not establish account merge or logout.

The browser-local projects demo is separate from this SDK; see its
[HTTP cutover and removal criteria](src/lib/api/agora/README.md#keep--replace--delete).

## License

[MPL-2.0](./COPYING) - See [COPYING-README.md](../../COPYING-README.md) for details.
