# Coordinated upgrade from V0118.2

Follow the [first production cutover](#first-production-cutover) in order.
The released export migrations through `V0118.2` keep their checksums.
`V0118.2` invalidates in-flight exports when group labeling changes;
it runs before the branch-only migrations below. Use this Flyway chain
rather than executing the unsplit Drizzle SQL.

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
| V0123.2–V0124 | Retire survey free text, write-ins and Topics; replace dependent triggers and scoring functions |
| V0125 | Create final feature tables and indexes on empty tables; expand existing tables and commit the notification enum value |
| V0125.1 | Fill six identifier columns on five historical tables in bounded, restartable batches |
| V0125.2 | Build 19 indexes concurrently, including the deletion deadline and replacement shared-export index |
| V0125.3–.5 | Swap the shared-export index, attach unique indexes, install CHECKs and FKs with the nullability changes, validate separately, then enforce required identifiers |
| V0126–V0127 | Reserve organization handles and legacy project addresses |
| V0127.1–.2 | Shorten draft IDs before V0128 creates a trigger on `conversation_draft.slug_id` that prevents changing its type |
| V0128 | Initialize participant and management ordering and install maintenance triggers under one write fence |
| V0129 | Import historical reports and open private site reviews |
| V0130 | Enforce contribution decision notification integrity |
| V0131 | Store save receipts for draft and published activities |
| V0132 | Add project survey question translations and revision-scoped translation work |
| V0133 | Add AI budget policy and usage records |
| V0134 | Open the existing Vue standalone projects in Svelte and release stale Vue shortcuts |
| V0135–V0136 | Replace pre-launch Svelte project identifiers with a single seven-character ID |

There are 35 migrations after V0118.2 (209 total). Gaps before the pinned
retirements are intentional. Never baseline an earlier branch database at
the latest version or repair its checksums to match this chain. Restore a verified V0118.2
backup or rebuild a disposable development database.

The prepared SQL sources remain under `scripts/` because existing regression
tests and the staging tool use them. They are assembly inputs, not extra manual
production steps. `scripts/stage_coordinated_migration.mjs` packages their reviewed
predicates into this chain. Large historical backfills use bounded keyset
procedures. The directory backfill updates only eligible default-project rows.
Do not independently edit both copies.

The Drizzle baseline is the v1 conversion of the released `large_boomerang`
snapshot. The V0120 deployment split corrects generation limitations: backfill
before NOT NULL/FKs, native enum rename instead of invalid string casting, and
forward SQL-function replacements. The base phase commits new enum labels before
the new tables, concurrent indexes and CHECK constraints use them. The split omits 306
equivalent timestamp type changes, 106 equivalent index rebuilds and 119
equivalent CHECK replacements, preserving the existing objects instead of
rebuilding or scanning them.
The misleading intermediate vote-FK rename is omitted; the final contract
replaces the original FK directly.

V0125 is one Drizzle delta from the committed V0124 snapshot. The V0120
draft contains a never-deployed `analysis_survey_choice` table. Staging
omits both its creation and FK at V0120 and the matching DROP at V0125.
No deployed selection table is dropped. Keep `analysis_survey_choice_capture`
as the certificate for shared captures. Preserve historical choice aggregates
without inferring individual responses from present-day answers.

The same paired omission applies to the unpublished account recovery fields,
checks and credential reservations. Keep the three released active-only
credential indexes in place and preserve historical `auth_type` labels.
If a disposable database used the provisional V0130 package, rebuild it
with the current chain.

V0131 and V0132 are separate, transactional copies of their Drizzle drafts.
V0131 creates an empty receipt table. V0132 locks an existing work table,
builds a partial unique index and validates the new source rules. Keeping them
separate releases the receipt foreign-key locks before that scan and lets a
failed V0132 roll back without undoing V0131. Neither needs a data backfill
on the first upgrade from V0118.2.

## Large-table execution

- New empty-table indexes remain ordinary transactional builds. The 35
  existing-table index/unique builds run `CONCURRENTLY` in V0120.2.
  Replacements are built under temporary names before the old index is dropped;
  unique constraints attach their completed indexes in a short DDL step.
- V0120.3 and V0125.1 use fixed-high-water, primary-key batches of at most 5,000 root rows for
  the large backfills,
  with a commit between batches. Small tables fit in one batch. Large single
  opinions/conversations can still require expensive aggregate reads; this is
  not a bound on total rows scanned or elapsed time.
- Session settings `agora.migration_batch_size` (1–5000) and
  `agora.migration_batch_pause_ms` (0–1000, default 0) allow smaller batches or
  throttling after workload review. They are not new schema tables or workers.
- **Ship all four `.sql.conf` sidecars** (V0120.2, V0120.3, V0125.1 and V0125.2).
  The concurrent-index and batched-data files
  require `executeInTransaction=false`. CALLs manage their own batch commits;
  wrapping the entire file/chain in BEGIN defeats this and PostgreSQL rejects it.
- **Use Flyway's PostgreSQL session lock.** Both `pnpm db:migrate` entry points
  set `FLYWAY_POSTGRESQL_TRANSACTIONAL_LOCK=false`. Set it on any other Flyway
  runner too: the default transaction-level advisory lock can block the first
  `CREATE INDEX CONCURRENTLY` even with the per-script sidecar.
- The staged phases set a five-second lock timeout to limit metadata waits.
  V0131 and V0132 inherit the Flyway connection's `lock_timeout`. Verify a
  bounded setting for the migration role on the target database; PostgreSQL's
  default of zero allows indefinite waits. This timeout does not limit the
  duration of a scan, index build or backfill once locks are acquired.
- Migration timestamps are explicitly evaluated in UTC, including on connections
  whose default timezone differs. This preserves the existing timestamp-without-
  time-zone storage convention for discovery/deletion/replay markers.
- Existing-table CHECK/FKs install NOT VALID in V0120.4 and V0125.3 and validate in V0120.5 and V0125.4,
  outside the installation transaction. NOT VALID still enforces new writes.
  A validated temporary role CHECK permits the final NOT NULL step without
  another full-table scan.
- Rehearse V0132 with the full `content_translation_work` table, including
  completed jobs. The new project survey columns start null, but building
  the partial index and validating constraints still scan historical rows.
  Keep translation workers stopped during migration.
- V0125 sets volatile defaults separately on populated tables. V0125.1
  assigns only missing values. V0125.5 uses validated presence checks to
  enforce NOT NULL without rescanning. Drafts, organization invitations,
  Gathering responses and project survey question identities are introduced
  during this cutover and must still be empty before V0125.
- Flyway still runs versions in dependency order. “Concurrent” means allowing
  ordinary database activity, not launching dependent migrations in parallel.
  Breaking names/contracts still require an incompatible-service cutover.

`scripts/reviewed_drizzle_migrations.mjs` pins the released export mapping,
the splits through V0120.6 and V0125.5 and the exact V0131 and V0132 copies.
The normal copier verifies the sources and deployment files. Its dry run
must succeed with no proposed copies. It rejects conflicting versions and
unexpected transaction sidecars, including on the two direct copies.

When replacing an unpublished draft, archive its Drizzle directory and
corresponding Flyway base file together. `pnpm db:generate` runs the copier
after Drizzle; expect it to stop at the missing reviewed source until the
replacement is reviewed, pinned and staged. Do not copy the unsplit draft
manually. To inspect/regenerate the approved packaging:

```sh
node scripts/stage_coordinated_migration.mjs
node scripts/stage_coordinated_migration.mjs --write
node scripts/stage_coordinated_migration.mjs --coexistence
node scripts/stage_coordinated_migration.mjs --coexistence --write
node scripts/copy_drizzle_v1_migrations.mjs drizzle database/flyway --dry-run
```

## First production cutover

Keep public traffic closed from the start of the drain until both sites are
verified. The [routine release helper](../../../../README.md#manual-releases)
applies the whole EC2 stack, including Vue. It cannot sequence this upgrade.

1. **Prepare the release.** From the same reviewed revision as the images,
   prepare `services/api` with its dependencies, pnpm and Docker. The API runtime
   image omits the Flyway directory and TypeScript scripts. Check the release
   artifact against the reviewed files: 174 unchanged released migrations, 35
   additions through V0136 and [four sidecars](#large-table-execution). Record
   the Flyway image digest used in rehearsal and use the same image at cutover.
   The package script uses an unversioned image name.
2. **Rehearse on a representative restore.** Confirm the primary and backup,
   [deployment gates](#deployment-gates), [export storage](README.md#topics-and-survey-free-text-retirement)
   and [host settings](../../../../scripts/infra/CONFIGURATION.md). Measure the
   entire pause, including backfill and verification. V0128 analyzes the new
   position rows before repairing project order under its write lock. Include
   large and linked projects in the rehearsal.
3. **Drain and inventory.** Stop new export requests first. Let queued and
   running exports finish, then stop incompatible API instances, workers,
   scheduled jobs and other clients. Verify a restorable backup of the drained
   primary. Save the private membership, [project](#shared-project-addresses-v0127-and-v0134),
   [organization](#organization-handles-v0126) and [deleted account](#final-account-deletion-and-public-credits-v0125)
   inventories. Resolve legacy group context and address conflicts before migration.
4. **Migrate and convert.** From `services/api`, point the private
   `database/flyway/flyway.conf` and the API's database configuration at the
   same primary. Run `pnpm db:migrate` in normal order. Verify the successful
   history through V0136, then run `pnpm backfill:prioritization-item-content --apply`.
   Require zero remaining versions. Keep clients stopped on any failure and
   review the [recovery notes](#failure-recovery) before retrying.
5. **Verify before restarting writers.** Compare inventories, reservations,
   Admins, owners and deletion state. Check index validity and constraint
   validation. Confirm preserved choices and frozen survey aggregates. Replace
   the managed-image cleanup job definition without running it; [manual
   maintenance](../../../../scripts/infra/WORKERS.md#manual-maintenance) has
   separate retention and authorization requirements.
6. **Start in stages.** Bring up compatible workers, including email, export,
   analysis and content translation, and verify database and queue access before
   enabling the API. The translation worker must understand V0132's
   `project_survey_question` work before the API can enqueue it.
   Keep external delivery gated. On a rehearsal project, save a draft and
   edit a published activity. Confirm each exact save ID using its outcome
   endpoint. Verify a translated project survey question and its options
   match the requested revision and language.
   Verify Vue and the intended Netlify build against that API, including old
   links, removed-member access and historical survey reports. Compare new
   owner and redacted XLSX and Parquet exports with the same report: check
   group counts, suppression and owner-only answers and memberships. Old
   downloads are not rewritten. Complete the [coexistence checks](#coexistence-deployment)
   before reopening traffic.
7. **After rollout**, run the [bounded Analysis refresh](../../README.md#feature-access-rollout)
   to exhaustion. It skips closed conversations. Monitor worker progress,
   object cleanup and replica lag. If project surveys already exist, follow
   [survey translation preparation](../../README.md#existing-project-surveys)
   with the matching worker running. Review the dry-run count before queuing
   work. A direct V0118.2 upgrade introduces project surveys with no revisions.
   Keep permanent account purge disabled until its independent gates pass.

## Deployment gates

- This packaging is editable only while unapplied. Once any phase is deployed,
  freeze its contents/checksum and use forward migrations for changes; do not
  restage an already-applied version.
- Compare the deployed Flyway history, script names and checksums through
  V0118.2 with the released prefix. Ownership and live-refresh scripts require
  stopped writers throughout the migration.
- Inventory active and deleted memberships before cutover. V0120.3 assigns
  Admin regardless of previous grants. Compare the active roster afterwards;
  deleted memberships must stay inactive. Verify eligible Admins and project
  ownership before enabling either frontend.
- The new Prioritizing readers require a document for every retained item
  version. Flyway keeps legacy titles and bodies for the application backfill,
  which uses the same HTML conversion as new writes. Verify
  `SELECT count(*) FROM ranking_item_content WHERE content IS NULL;` returns zero.
- Before restarting writers on the first upgrade, require zero rows in
  `activity_save_receipt` and `project_survey_question_translation`, and no
  `project_survey_question` jobs in `content_translation_work`. Compare retained
  translation job IDs, source revisions, languages and states against the
  drained inventory, excluding only the retired free-text jobs from V0123.2.
- V0120 fails before expansion if nonempty legacy `group_sources_snapshot` needs
  classification; `.4` rechecks before dropping the column. No blobs are erased
  to make a migration pass. `.6` refuses orphan organizations/projects rather
  than inventing an Admin/owner.
- Measure target sizes, write load, I/O/WAL headroom, long transactions and
  replica lag. Concurrent builds/batched commits reduce blocking, not resource
  consumption; they do not certify an entirely online or fast deployment.
- The regression test uses a populated reconstructed pre-upgrade schema with
  historical scoring and participant triggers, not the complete production
  Flyway/data history. Check the actual restore before scheduling.
- Keep permanent purge disabled. Missing old captures/account-context
  classification, storage/restore-journal checks, new-worker rollout and replica
  routing remain separately gated.

## Failure recovery

Keep traffic and incompatible clients stopped. Save the failed statement,
Flyway history and lock state. If progress is uncertain, restore the verified
backup to an isolated target and reconcile intervening writes and deletion
obligations. Reapply the [irreversible retirements](README.md#topics-and-survey-free-text-retirement)
and complete the upgrade and item conversion before serving restored data.

- A failed V0120.2 or V0125.2 may leave earlier builds or swaps committed and the failing
  index invalid. Inspect index names, validity, definitions and attached
  constraints against the versioned SQL before retrying. Flyway `repair` alone
  does not undo the committed statements.
- V0125.2 builds `conversation_export_artifact_shared_unique__v0125` alongside
  the original. V0125.3 swaps them transactionally and attaches the other
  constraint indexes. If V0125.3 rolls back, retain both indexes for retry.
  If **only V0125.2**
  failed, confirm V0125.3 has not run, resolve the underlying failure and check
  each created index against the script, including `pg_index.indisvalid` and
  `pg_constraint.conindid`. Remove only confirmed, unattached builds from
  that failed phase with `DROP INDEX CONCURRENTLY` outside a transaction,
  including invalid ones. Review history, repair the failed entry with the
  identical migration set, then migrate again. Do not apply this procedure
  to V0120.2 swaps. Restore the backup if ownership or progress is uncertain.
- A failed batched phase can have committed earlier chunks. Its procedure can
  be recreated on retry; most predicates only repair outstanding rows. The live
  refresh can advance dirty revisions again on retry, but never rewrites frozen
  numerical evidence. Review Flyway's failed entry before any repair/retry.
- For a failed V0131 or V0132, verify transaction rollback before retrying.
  After a V0131 rollback, history should end at V0130 with no receipt table.
  After a V0132 rollback, V0131 and its table should remain, with no new
  translation table, work columns, index or enum label. Resolve the cause and
  rerun `pnpm db:migrate` with the same files. A clean transactional rollback
  needs no `repair`. If the connection dropped, check for a committed version
  first; do not remove its objects.

## Shared project addresses (V0127 and V0134)

**Production baseline: `main` at V0118.2, before the first Svelte deployment.**
Every non-deleted, non-internal project has a legacy address, even when unlisted
or named `project-<uuid>`. V0127 only inserts missing reservations. It never
changes a slug, listing status, invitation, management identifier or existing
reservation. It skips deleted projects and Vue “No project” scopes.
V0134 lists all active Vue “No project” collections, including empty ones
and those containing only private activities. It replaces their internal keys
with reserved public addresses, preserving activity IDs, assignments and
indexing preferences. Private activity titles and descriptions can appear
on the project page without links. The activities stay out of the feed.
It also replaces untouched generated titles and organization display names.
V0135–V0136 remove the separate management ID and shorten the invitation
IDs introduced by V0125. These IDs did not exist on V0118.2.
Do not distribute Svelte links before the upgrade finishes; pre-launch links
using the old IDs will not resolve afterward.
Keep writers stopped through the full upgrade. Rehearse the project/content updates and
deferred ownership checks on a restore to measure transaction time and WAL.

V0134 supersedes V0120.3's intermediate activity-based listing. Do not rerun
either backfill once facilitators can change project visibility.
Check generated names on the restore: `nicobao's organization`, handle
`@nicobao` if available, and `Untitled project`. Review differing historical
names privately: a username or organization rename can make an old generated
name indistinguishable from a chosen one. V0134 preserves those differences.

1. **Before `pnpm db:migrate`**, drain all project writers, including old API
   instances. Back up the primary and privately save this inventory. It runs on
   V0118.2, which has no `project_public_slug` table yet.

```sql
SELECT id, slug, directory_visibility FROM project
WHERE deleted_at IS NULL AND auto_provisioned_for_organization_id IS NULL ORDER BY id;

-- Record these separately. An existing owner must be verified for each
-- project; V0134 detaches the stale shortcut, never the actual ownership.
SELECT p.id, p.auto_provisioned_for_organization_id FROM project p
WHERE p.deleted_at IS NULL AND p.auto_provisioned_for_organization_id IS NOT NULL
AND NOT EXISTS (
    SELECT FROM project_organization_ownership po JOIN organization o ON o.id = po.organization_id
    WHERE po.project_id = p.id AND po.organization_id = p.auto_provisioned_for_organization_id
      AND po.deleted_at IS NULL AND o.deleted_at IS NULL
);
```

2. **After migration, before reopening writes**, require an exact match for
   the original explicitly named IDs and no remaining stale shortcuts. The
   check below must return zero rows. At this cutover every active project
   has a reserved address, including unlisted projects with a chosen Vue slug.

```sql
SELECT p.id, p.slug, a.slug AS current_reservation,
       r.project_id AS reserved_by, r.is_current,
       p.auto_provisioned_for_organization_id IS NOT NULL AS internal
FROM project p
LEFT JOIN project_public_slug a ON a.project_id = p.id AND a.is_current
LEFT JOIN project_public_slug r ON r.slug = p.slug
WHERE p.deleted_at IS NULL AND (
       a.slug IS DISTINCT FROM p.slug
    OR (p.auto_provisioned_for_organization_id IS NOT NULL AND p.directory_visibility <> 'listed')
    OR r.project_id <> p.id OR r.is_current = false
)
ORDER BY p.id;
```

   On failure, keep writers stopped. Missing reservations alone are expected
   before V0127 commits. Investigate different current addresses, retired or
   cross-project claims against the backup with the
   owners before retrying. Never transfer a reservation. Check retired addresses
   against published links; the database cannot
   reconstruct addresses discarded before reservation tracking.

3. **Deploy the new API before reopening writes.** Check both sites against the
   same `project.slug` and current reservation, including rename, unlist and
   relist on a test project. A listed project can show unindexed activity
   summaries without links. After unlisting, check that Explore, the feed and
   Vue's slug-only project pages return no activity summaries. Direct activity
   links and permanent project invitations still work. Never roll back to
   independent slug writers with traffic enabled.

**Branch databases:** an earlier unreleased draft used a UUID heuristic.
For data worth keeping, stop and compare with a pre-draft backup before planning
a separate reconciliation of the data and Flyway history. A checksum repair
cannot recover overwritten addresses. Do not replay this backfill on a database
with Svelte writes: new projects can have unreserved placeholders until first
publication, and their shape does not establish their origin.

### Coexistence deployment

- Signup and Vue standalone creation share one initial project. When another
  owner takes over, `release_vue_project_shortcut` clears only the former
  owner's lookup at commit. Verify that the former owner's next standalone
  post uses a new project and that existing activity IDs and owners are intact.
- A new Vue **No project** collection starts listed. A Svelte signup project
  starts unlisted. Both clients reuse an existing project as-is. Verify that
  opening the Vue editor alone creates no project, posting in Vue after
  unlisting in Svelte does not relist the project, and adding a co-owner
  preserves the Vue posting identity and pagination.
- Both clients display the configured project contact on migrated **No project**
  pages, including after an ownership transfer. In Svelte, verify the contact
  at the bottom of **Public credits**. An empty credit list shows all current
  managing organizations as **Project Owners**, even if their profiles are
  unlisted. Any explicit credit replaces the entire default list.
- Email updates use only explicit credits. Verify that a project without a
  contact email cannot enable updates, even with a verified owner. With a
  separate public contact address, check that it alone supplies Reply-To and
  that the contact cannot be removed while the project default or any published
  activity enables updates. Account emails are private delivery destinations.
- After retiring Vue writers and draining imports, switch signup to direct
  creation and retire the shortcut trigger, Vue pickers and publication
  adapter. Check email preferences, historical deliveries, account deletion
  and entitlements before removing provisioning markers.
- Configure Svelte `VITE_API_ORIGIN` for the shared Fastify endpoint and
  `VITE_BACK_DID=did:web:agoracitizen.app`. The signing audience is the API,
  independent of the frontend. Allow both sites in CORS and in the Turnstile
  dashboard as well as Fastify. Set the same `ORGANIZATION_INVITATION_FRONTEND_ORIGIN`
  on API and invitation worker to the HTTPS site serving invitation acceptance.
- Deploy the email worker with the same `CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL`,
  `CONVERSATION_EMAIL_UPDATE_MANAGEMENT_SITE_BASE_URL` and optional
  `CONVERSATION_EMAIL_UPDATE_PREVIOUS_SITE_BASE_URL` as the API before enabling
  new reviews. Check outstanding snapshot origins against this allowlist; keep
  historical hosts available while actions are valid. Do not rewrite snapshots.
- On each web origin, proxy POST `/api/v1/conversation/email-update/action/one-click/*`
  directly to Fastify with body and Content-Type intact, without redirects,
  caching or token-bearing logs. Verify a disposable unsubscribe and the
  `/email-updates/…` browser routes on each host before enabling delivery.

## Organization handles (V0126)

Before deploying the organization profile endpoints, V0126
locks organization writers while it reserves custom addresses, allocates personal
handles, and installs the insert trigger. The reservation includes retired rows.
Allow for the write pause when scheduling the backfill.

**Deployment TODO — preserve previously published organization profile URLs.**
These URLs exist; reconcile them before enabling the new public routes.

- [ ] Before running V0126, inventory the published URLs and confirm the
  intended organization ID for each. Check for reused slugs in active and
  retired rows. Vue's active-slug index does not establish historical ownership,
  and Vue renames did not retain the old spelling. V0126 stops on a reused
  custom slug rather than choosing an owner.
- [ ] After the backfill, reserve verified historical handles missing from the
  backfill as non-current aliases for the same organization. If an address is
  already reserved to a different organization or its ownership is uncertain,
  resolve it before enabling public routes. Do not infer public aliases from
  UUID-derived Vue lookup keys. Membership invitation URLs use separate IDs.
- [ ] Before enabling public routes, verify that each original published URL
  still opens the intended organization with its existing access scope, every
  active organization has exactly one current handle, and Vue still resolves
  its legacy slugs. Neither the backfill nor a Svelte rename changes Vue listing.

## Final account deletion and public credits (V0125)

Stop older deletion writers at cutover. V0118.2 has no deleted-account
recovery window to migrate. Record the pre-upgrade deleted user IDs privately.
After migration, before enabling new writers, require the same deleted set and
zero rows from this check. Discovery time (`deleted_at`) is not acceptance.

```sql
SELECT id FROM "user"
WHERE deletion_reason IS NOT NULL OR deletion_requested_at IS NOT NULL OR purge_started_at IS NOT NULL
UNION ALL SELECT user_id FROM account_purge_task;
```

`account_deletion_receipt` must also start empty. Receipts have no account
or device FK. `user_account_deletion_check` requires an explicit accepted
account deletion before or at purge start. Never infer intent from a tombstone
or a guest merge. The worker must recheck acceptance under lock even if a task
exists. The 15-day cleanup commitment is a deadline, not a holding period.

Deploy compatible API, email, export and cleanup readers before detachment.
Clear finished attempt destinations before terminal recipients; retain the
attempt-to-recipient FK. Detached subject artifacts must have no storage key
and must stay outside the shared set. Keep permanent account cleanup disabled
until the executor, independent journal, restore and retention gates are verified.

## Contribution decision notifications (V0125 and V0130)

Apply the full chain before enabling the new API writers. V0125 adds the
notification variant and its revision or submission reference. V0130 updates
the deferred integrity checks; the previous checks reject the new variant at
commit. Deploy the decision-aware Svelte inbox with the API. Legacy Vue fetch
pages exclude this variant. Existing decisions are not backfilled.
