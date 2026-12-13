# Shared App-API

Authentication and browser/API contracts shared by both frontends and Fastify.

SvelteKit imports selected UCAN and phone policy modules directly. The legacy
Vue application and API receive generated copies of the package, including
DID and client-side cryptography utilities.

After modifying code in `services/shared-app-api/src/`, run from the repository root:

```bash
make sync-app-api
```

For automatic syncing during development, use:

```bash
make dev-sync-app-api
```

## License

[GPL-3.0-only](COPYING).
