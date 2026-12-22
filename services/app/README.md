# Agora web application

The SvelteKit app serves the public website, participant pages and workspace.
The [legacy Vue app](../agora/README.md) still serves `/legal/` and its public pages.

## Development

Use the [repository toolchain](../../README.md#getting-started). From the repository root:

```bash
pnpm --dir services/app install --frozen-lockfile
make dev-app
```

For live data, complete [API setup](../api/README.md#installation) and run
`make dev-api` in another terminal. Static pages build without the API.
Run the remaining `pnpm` commands from `services/app`.

### Environment

For sign-in, match `VITE_API_ORIGIN` and `VITE_BACK_DID` to the API and
allow the app origin in Fastify's CORS settings. Only use public values in
`VITE_` variables. For [project documents](../api/STORAGE.md#project-document-storage),
set `VITE_PROJECT_DOCUMENT_ORIGIN` at build time to the regional HTTPS origin
of the signed URLs, without a trailing slash.

## Routes and rendering

| Location                                                                  | Runtime behavior                                                      |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `/`, `/resources`                                                         | Prerendered during the build. Old `/blog` URLs redirect to resources. |
| `/explore`, `/project/[projectAddress]`, `/activity/[conversationSlugId]` | Public reads can run on the server for the first document request.    |
| `/manage`, `/organizations`, `/notifications`, `/history`                 | Workspace layout with browser-side session and account-scoped data.   |
| `/home`, `/projects`                                                      | Locale-preserving redirects to `/manage`.                             |

## OpenAPI client

Run `make generate-svelte` from the repository root after updating the API
spec. See [code generation](../README.md#code-generation) and the
[project API guide](src/lib/api/agora/README.md).

### Sessions and recovery

Keep the last confirmed session during outages. Recheck it before restoring
private pages from browser history. Discard old-account responses on account
changes and hide private pages while deletion is uncertain.

### Recovering uncertain writes

Use the [recovery helpers](src/lib/api/write-recovery.ts) to check the original
submission by its identifier. A missing receipt can mean the write is still
in flight. Retry the check without resubmitting.

## Coding guidelines

See [routes](src/routes/README.md), the [design system](src/lib/ui/README.md),
[localization](LOCALIZATION.md) and [repository conventions](../../AGENTS.md#sveltekit-servicesapp).

## Testing

Run checks and builds sequentially because they regenerate the same Paraglide files.

```bash
pnpm check
pnpm check:architecture
pnpm lint
pnpm test:unit --run
pnpm test:e2e
pnpm test:api-recovery
pnpm test:storybook
```

Use `pnpm storybook` for component previews. See [workspace checks](tests/WORKSPACE.md)
for manual browser tests.

### OpenCode MCP integration

While Storybook is running, temporarily enable `agora-storybook` in
[opencode.json](../../opencode.json). Check `opencode mcp list` or `/mcps`.
Restore `disabled: true` afterward and stop Storybook only if you started it.

## Build and deployment

```bash
SENTRY_UPLOAD_SOURCEMAPS=false VITE_STAGING=true pnpm build
pnpm preview
```

For deployment, see [netlify.toml](netlify.toml) and the
[production configuration checks](production-config.ts). Set `SENTRY_AUTH_TOKEN`
in the build environment for source map uploads.

## License

[GPL-3.0-only](COPYING). See the [repository license guide](../../COPYING-README.md).
