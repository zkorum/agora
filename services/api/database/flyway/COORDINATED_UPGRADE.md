# Coordinated upgrade from V0118.2

Drain incompatible writers, including export and analysis workers, then run
`pnpm db:migrate` from `services/api` with normal ordering. The released
export migrations through `V0118.2` keep their checksums. `V0118.2` invalidates
in-flight exports when group labeling changes; it runs before the branch-only
migrations below. Use this Flyway chain rather than executing the unsplit Drizzle SQL.

| Version | Purpose |
| --- | --- |
| V0119 | Hash-pinned ticket retirement; preserves ticket/nullifier rows |
| V0120 | Check for unclassified legacy group context; commit new enum values before constraints use them |
| V0120.1 | Expand activity, survey, and export schema; rename comparison tables/columns and the existing enum label; replace scoring functions in the same transaction |
| .2 | Build indexes on existing tables concurrently, then attach or swap them |
| .3 | Fill missing Admin roles and comparison subtypes; repair vote ownership; normalize deletion intent and replay events; restore eligible default-project visibility; refresh live tallies, notification high-water marks and dirty revisions |
| .4 | Recheck legacy context; install existing-table FKs and CHECKs as NOT VALID |
| .5 | Validate constraints without holding the installation locks; finalize role NOT NULL |
| .6 | Check existing owners/Admins; install governance, participant unlink, retired-device, replay, and retained numerical input guards |
| .7 | Seal ranking choice sources |
| .8 | Bind survey choices to captured inputs |
| .9 | Pin waiting Closing exports, retain served inputs, and invalidate export disclosure when project survey revisions change |
| V0121 | Hash-pinned single-statement retirement of `user_mute_preference` |

The prepared SQL sources remain under `scripts/` because existing regression
tests and the staging tool use them. They are assembly inputs, not extra manual
production steps. `scripts/stage_coordinated_migration.mjs` packages their reviewed
predicates into this chain. Large historical backfills use bounded keyset
procedures. The directory backfill updates only eligible default-project rows.
Do not independently edit both copies.

The Drizzle baseline is the v1 conversion of the released `large_boomerang`
snapshot. One generation covers all new schema except the isolated mute-table
retirement. The deployment split corrects generation limitations: backfill
before NOT NULL/FKs, native enum rename instead of invalid string casting, and
forward SQL-function replacements. The base phase commits new enum labels before
the new tables, concurrent indexes and CHECK constraints use them. The split omits 306
equivalent timestamp type changes, 106 equivalent index rebuilds and 119
equivalent CHECK replacements, preserving the existing objects instead of
rebuilding or scanning them.
The misleading intermediate vote-FK rename is omitted; the final contract
replaces the original FK directly.

## Large-table execution

- New empty-table indexes remain ordinary transactional builds. The 38
  existing-table index/unique builds run `CONCURRENTLY` in `.2`.
  Replacements are built under temporary names before the old index is dropped;
  unique constraints attach their completed indexes in a short DDL step.
- `.3` uses fixed-high-water, primary-key batches of at most 5,000 root rows for
  the large backfills,
  with a commit between batches. Small tables fit in one batch. Large single
  opinions/conversations can still require expensive aggregate reads; this is
  not a bound on total rows scanned or elapsed time.
- Session settings `agora.migration_batch_size` (1–5000) and
  `agora.migration_batch_pause_ms` (0–1000, default 0) allow smaller batches or
  throttling after workload review. They are not new schema tables or workers.
- **Ship every `.sql.conf` sidecar.** The concurrent-index and batched-data files
  require `executeInTransaction=false`. CALLs manage their own batch commits;
  wrapping the entire file/chain in BEGIN defeats this and PostgreSQL rejects it.
- **Use Flyway's PostgreSQL session lock.** Both `pnpm db:migrate` entry points
  set `FLYWAY_POSTGRESQL_TRANSACTIONAL_LOCK=false`. Set it on any other Flyway
  runner too: the default transaction-level advisory lock can block the first
  `CREATE INDEX CONCURRENTLY` even with the per-script sidecar.
- The five-second lock timeout follows the existing backend lock-timeout default:
  metadata contention fails rather than building a long lock queue. It is not an
  index-build/backfill statement timeout or a deployment-duration guarantee.
- Migration timestamps are explicitly evaluated in UTC, including on connections
  whose default timezone differs. This preserves the existing timestamp-without-
  time-zone storage convention for discovery/deletion/replay markers.
- Existing-table CHECK/FKs install NOT VALID in `.4` and validate in `.5`,
  outside the installation transaction. NOT VALID still enforces new writes.
  A validated temporary role CHECK permits the final NOT NULL step without
  another full-table scan.
- Flyway still runs versions in dependency order. “Concurrent” means allowing
  ordinary database activity, not launching dependent migrations in parallel.
  Breaking names/contracts still require an incompatible-service cutover.

`scripts/reviewed_drizzle_migrations.mjs` pins the generated source and its
packaged phases through `.6`, as well as the released export mapping. The
normal copier verifies this reviewed split instead of overwriting it
or copying the unsplit draft into another version. Staging refuses unrecognized
edits. To inspect/regenerate the approved packaging:

```sh
node scripts/stage_coordinated_migration.mjs
node scripts/stage_coordinated_migration.mjs --write
```

## Deployment gates

- This packaging is editable only while unapplied. Once any phase is deployed,
  freeze its contents/checksum and use forward migrations for changes; do not
  restage an already-applied version.
- Drain incompatible writers for this breaking table/enum/contract cutover.
  Ownership/live-refresh scripts retain their original stopped-writer requirement.
- After Flyway completes, keep legacy item writers stopped and run
  `pnpm backfill:prioritization-item-content --apply` in `services/api`.
  The new Prioritizing readers require zero retained item versions missing a
  document. This application backfill uses the same HTML conversion as new
  writes; Flyway leaves the legacy title and body available for it.
- V0120 fails before expansion if nonempty legacy `group_sources_snapshot` needs
  classification; `.4` rechecks before dropping the column. No blobs are erased
  to make a migration pass. `.6` refuses orphan organizations/projects rather
  than inventing an Admin/owner.
- Measure target sizes, write load, I/O/WAL headroom, long transactions and
  replica lag. Concurrent builds/batched commits reduce blocking, not resource
  consumption; they do not certify an entirely online or fast deployment.
- A failed `.2` may leave earlier builds or swaps committed and the failing
  index invalid. Inspect index names, validity, definitions and attached
  constraints against the versioned SQL before retrying. Flyway `repair` alone
  does not undo the committed statements.
- A failed batched phase can have committed earlier chunks. Its procedure can
  be recreated on retry; most predicates only repair outstanding rows. The live
  refresh can advance dirty revisions again on retry, but never rewrites frozen
  numerical evidence. Review Flyway's failed entry before any repair/retry.
- Rehearse against a representative target clone. The regression test uses a
  populated reconstructed pre-upgrade schema with actual historical scoring and
  participant triggers, not the complete production Flyway/data history.
- Keep permanent purge disabled. Missing old captures/account-context
  classification, storage/restore-journal checks, new-worker rollout and replica
  routing remain separately gated.

Detailed [intent and sequencing](../../../../doc/coordinated-backfill-order.md).

On PostgreSQL 16, Flyway 11.20.3 validated both a fresh installation and a
populated upgrade from released V0118.2. The upgrade applied the 12 branch
migrations in order; a second `migrate` had no work. Toggling group labeling
after the upgrade still advanced the conversation's export disclosure revision.

In the earlier V0118.1 rehearsal, the original 218-version chain and the
consolidated 185-version chain produced the same
application rows apart from migration-time timestamps. Their schema dumps
differed only in physical column order and one function-body comment.
