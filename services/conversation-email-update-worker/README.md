# Conversation Email Updates worker

Delivers Conversation Email Updates through Amazon SES and processes delivery
events received by the API.

## Development

From `services/conversation-email-update-worker`, copy [env.example](env.example)
to `.env`. Use the same [PostgreSQL database and UTC settings](../api/README.md#starting-or-creating-the-database)
as the API.

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm lint
pnpm test
```

For simulated delivery, run `make dev-api` and
`make dev-conversation-email-update-worker` in separate terminals at the
repository root. For an isolated test without AWS credentials, run
`make sim-check METHOD=gathering PEOPLE=2 EMAIL_UPDATES=retryable_rejected_then_success`.

### Development exercise

For a manual delivery test, migrate a dedicated local `agora_email_exercise_*`
database. Run the API without a replica and the app on loopback. Enable Email
Updates in the local API and disable its kill switch. As an organization admin
or manager, create an open Mapping activity in a listed project with one
statement and no prior participation or updates.

In the worker directory, copy [env.dev-exercise.example](env.dev-exercise.example)
to `.env.dev-exercise`. Set the database URL, activity slug and a persistent
marker generated with `openssl rand -hex 32`. Run `pnpm dev:exercise` with
each argument in order: `plan`, `initialize-database`, `prepare`, `attach`,
`run`. During `run`, send one test in the app, wait for acceptance, then send
the unchanged update. After the worker stops, run `observe`, `verify` and
`cleanup` with the same command. After an abort, go directly to `cleanup`.

## Deployment

[Build and push the image](../../README.md#building-worker-images). Match the
site origins and queue Valkey connection to the API. Grant `ses:SendEmail`
only for real delivery. Enable sending and release the kill switch in both
services only when ready.

## License

AGPL-3.0. See [COPYING](COPYING).
