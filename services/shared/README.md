# Shared (Universal)

Universal shared TypeScript code for Agora frontend and TypeScript backend services.

## Contents

This package contains code shared across:

- `services/app` - SvelteKit application (direct imports from canonical source)
- `services/agora` - Legacy Vue application (synced copy)
- `services/api` - Main Fastify API
- `services/conversation-email-update-worker` - Conversation Email Updates worker
- `services/deletion-worker` - Selected schema dependencies only
- `services/load-testing` - Load-testing client

Python services consume generated artifacts derived from shared TypeScript sources instead of synced TypeScript files.

## Usage

After modifying code in `services/shared/src/`, run:

```bash
make sync
```

This updates TypeScript consumers, Python artifacts and API test fixtures. Use
`make sync-all` for just the TypeScript copies of this package.

## What's Shared

- **Types**: Zod schemas, DTOs, conversation-analysis types
- **Utils**: conversation utilities, common utilities

## Tests

Run `pnpm test` from `services/shared` using the [pinned Node.js version](../../.nvmrc).
Node-runner tests live in `tests/`, outside the synced `src/` tree, so consumer
services do not discover them with their own test runners or compile them into
their application source.

## Other Shared Packages

- `services/shared-app-api`: Shared between frontend + API only (UCAN, DID, etc.)
- `services/shared-backend`: Canonical backend utilities and schema synced to API and explicit TypeScript workers and used to generate Python worker artifacts
- `services/shared-analysis-worker`: Shared Python package used by analysis and description workers; receives generated artifacts from `services/shared` and API schema sources

## License

[GPL-3.0-only](COPYING).
