# server/

Server-only code. SvelteKit enforces this cannot be imported from client.

## Structure

```
server/
  read-*.ts     # Public API reads for SSR
  landing/      # Resources and marketing data
```

## Rules

- Use the request's `fetch` for Fastify reads. Keep device signing in the browser.
- Import with `$server/` alias
- Cannot be imported in browser code (SvelteKit enforces)

## Sharing

**Feature-specific by default** - keep server code close to the feature that needs it. Create `shared/` only if genuinely needed.
