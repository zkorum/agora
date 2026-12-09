# Flyway migrations

`pnpm db:migrate` mounts this directory at `/flyway/sql`. Flyway executes
versioned migrations in numeric order, including the fractional `V0120` phases.
Keep required `.sql.conf` sidecars beside their scripts.

See [the coordinated upgrade runbook](COORDINATED_UPGRADE.md) for the backfill sequence,
session-lock requirement, and rollout gates. Deferred SQL belongs in
[`../post_migration/`](../post_migration/), outside Flyway's recursive scan.

A database on released `V0118.2` upgrades in normal order. Sites still on
`V0118.1` apply `V0118.2` before the branch migrations. A development
database that already applied branch-only drafts has a different Flyway history:
use a fresh disposable database, or reconcile that history separately before
upgrading a database you need to keep.
