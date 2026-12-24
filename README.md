# Agora Citizen Network

[Agora Citizen Network](https://agoracitizen.network) is an open-source platform
for collective deliberation and decision-making.

Start in **[services/app](services/app/README.md)** for frontend development.
The SvelteKit application includes the public website. The older
[Vue/Quasar client](services/agora/README.md) is maintained for legacy deployments.

## Architecture

Both frontends call the [Fastify API](services/api/README.md). PostgreSQL stores
application data and durable work records. Workers handle analysis, rankings,
translation, imports, exports, email and cleanup. Valkey carries import jobs
and signals when analysis or scoring work is ready.

| Area | Code and documentation |
| --- | --- |
| Web application | [SvelteKit, Svelte 5, TanStack Query, Tailwind CSS and Bits UI](services/app/README.md) |
| HTTP API | [Fastify, TypeScript, Zod and OpenAPI](services/api/README.md) |
| Database | [Drizzle schema](services/shared-backend/src/schema.ts) and [Flyway migrations](services/api/database/flyway/README.md) |
| Background processing | [Python and TypeScript workers](services/README.md#background-workers) |
| Shared code | [TypeScript contracts, backend utilities and Python packages](services/README.md#shared-code) |
| Development tools | [Load testing, analysis tools and experiments](services/README.md#tools-and-research) |

## Getting started

Use the Node.js version in [`.nvmrc`](.nvmrc) and the pnpm version pinned in
each service's `package.json`. Install dependencies per service. From the
repository root, start the web application with:

```bash
nvm install
nvm use
npm install --global pnpm@12.29.0
pnpm --dir services/app install --frozen-lockfile
make dev
```

Open the URL printed by Vite (normally `http://localhost:5173`). `/` serves
the public website. For API-backed pages such as `/manage`, follow the
[API setup](services/api/README.md#installation) to configure the environment,
start PostgreSQL and Valkey, and apply migrations. Run `make dev-api` in a
second terminal.

| From the repository root | Starts |
| --- | --- |
| `make dev` or `make dev-app` | SvelteKit application, including the landing page |
| `make dev-api` | Fastify development server |
| `make dev FRONTEND=vue` or `make dev-legacy` | Legacy Vue/Quasar client |

`make dev-landing` remains an alias for `make dev-app`. If an existing script
used `make dev-app` for Vue, switch it to `make dev-legacy`.

For a local stack in kitty, use `./run_all_in_kitty_tabs.sh` for SvelteKit
or `./run_all_in_kitty_tabs.sh --frontend vue` for Vue. Each starts one
frontend, the API, workers and watchers. See [local simulators](services/README.md#local-simulators)
for scenarios and [worker commands](services/README.md#background-workers)
to start individual processes.

## Development workflow

### Shared code and API clients

Edit canonical sources under `services/shared*/src/`. `make sync` updates
consumer copies, generated Python artifacts and API test fixtures. It does
not regenerate HTTP clients.

Fastify emits [`openapi-zkorum.json`](services/api/openapi-zkorum.json).
After the spec changes, run `make generate` for the Svelte Fetch SDK and the
Vue and load-testing Axios clients. Use `make generate-svelte` for Svelte
alone or `make dev-generate` to watch for changes. Commit generated output
with its source. See [generation and watch commands](services/README.md#code-generation).

### Testing and logs

Run checks in the affected service directory. See the [app test commands](services/app/README.md#testing),
[API tests](services/api/README.md#test) and [load testing](services/load-testing/README.md).

Root development targets stream logs to the terminal and save them under
`.local/logs/`. Use `make logs` to list runs or `make logs-tail service=app`
to follow SvelteKit (`api` for Fastify, `agora` for Vue).

## Deployment

Build the [web app](services/app/README.md#build-and-deployment) separately.
Review [database upgrades](services/api/database/flyway/README.md) before
restarting the API and workers. For the hosted deployment, see
[manual releases](scripts/infra/CONFIGURATION.md#manual-releases).

From the repository root, use `make db-info` to inspect Flyway history and
`make geography-prepare` to download and verify a [reviewed survey geography edition](services/api/README.md#deploy-a-published-directory).

### Building worker images

From the repository root, set `SERVICE` to the directory name under `services/`
and `IMAGE` to a versioned tag in a registry you can push to. For example:

```bash
SERVICE=math-updater
IMAGE=registry.example.org/agora/$SERVICE:1.0.0
docker buildx build --platform linux/amd64 --pull --push \
  -f "services/$SERVICE/Dockerfile" -t "$IMAGE" .
```

Python workers use `.` as the build context. For `api`, `deletion-worker`
and `conversation-email-update-worker`, replace the final `.` with
`"services/$SERVICE"`. Use `--load` instead of `--push` for a local build.
Add `--no-cache` to rebuild cached layers after system package updates.
See [worker builds](services/README.md#worker-builds) for GPU images.

## Project resources

- [Domain glossary](GLOSSARY.md) and [user guides](doc/README.md)
- [Contributing](CONTRIBUTING.md)
- [Security disclosures](SECURITY.md): <security@zkorum.com>
- [Licensing and attribution](COPYING-README.md): GPLv3 for both frontends and
  their shared libraries; AGPLv3 for the backend, workers and other Agora code.

## Acknowledgements

<img src="https://ngi.eu/wp-content/uploads/2019/06/Logo-NGI_Explicit-with-baseline-rgb.png" width="200" alt="NGI">

This project has received funding from the European Union's Horizon Europe 2020 research and innovation program through the [NGI TRUSTCHAIN](https://trustchain.ngi.eu/) program under cascade funding agreement No. 101093274 and the [NGI SARGASSO](https://ngisargasso.eu/) project under grant agreement No. 101092887.

In terms of source code, the NGI SARGASSO program exclusively funded the integration with Rarimo. For detailed information, please refer to the commit messages and file headers.
