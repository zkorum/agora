# Coordinated upgrade from V0118.2

Follow the [first production cutover](#first-production-cutover) in order.
The released export migrations through `V0118.2` keep their checksums.
`V0118.2` invalidates in-flight exports when group labeling changes;
it runs before the branch-only migrations below. Use this Flyway chain
rather than executing the unsplit Drizzle SQL.

| Version | Purpose |
| --- | --- |
| V0119 | Hash-pinned ticket retirement; preserves ticket/nullifier rows |
| V0120 | Commit new enum values before constraints use them |
| V0120.1 | Expand activity, survey, and export schema; rename comparison tables/columns and the existing enum label; replace scoring functions in the same transaction |
| .2 | Build indexes on existing tables concurrently, then attach or swap them |
| .3 | Fill missing Admin roles and comparison subtypes; repair vote ownership; normalize deletion markers and replay events; refresh live tallies, notification high-water marks and dirty revisions |
| .4 | Install existing-table FKs and CHECKs as NOT VALID |
| .5 | Validate constraints without holding the installation locks; finalize role NOT NULL |
| .6 | Check existing owners/Admins; install governance, participant unlink, retired-device, replay, and retained numerical input guards |
| .7 | Seal ranking choice sources |
| .8 | Bind survey choices to captured inputs |
| .9 | Pin waiting Closing exports, retain served inputs, and invalidate export disclosure when project survey revisions change |
| V0121 | Hash-pinned single-statement retirement of `user_mute_preference` |
| V0123.2–V0124 | Retire survey free text, write-ins and Topics; replace dependent triggers and scoring functions |
| V0125 | Create final feature tables and indexes on empty tables; expand existing tables and commit the notification enum value |
| V0125.1 | Fill five identifier columns on five historical tables in bounded, restartable batches |
| V0125.2 | Build 18 indexes concurrently, including the deletion deadline and replacement shared-export index |
| V0125.3–.5 | Swap the shared-export index, attach unique indexes, install CHECKs and FKs with the nullability changes, validate separately, then enforce required identifiers |
| V0126 | Reserve organization handles |
| V0127 | Split personal Vue collections by discovery, reserve active project addresses and release stale Vue shortcuts |
| V0128 | Initialize participant and management ordering and install maintenance triggers under one write fence |
| V0129 | Import historical reports and open private site reviews |
| V0130 | Enforce contribution decision notification integrity |
| V0131 | Store save receipts for draft and published activities |
| V0132 | Add project survey question translations and revision-scoped translation work |
| V0133 | Add AI budget policy and usage records |

There are 30 migrations after V0118.2 (204 total). Gaps before the pinned
retirements are intentional. Never baseline an earlier branch database at
the latest version or repair its checksums to match this chain. Restore a verified V0118.2
backup or rebuild a disposable development database.

The prepared SQL sources remain under `scripts/` because existing regression
tests and the staging tool use them. They are assembly inputs, not extra manual
production steps. `scripts/stage_coordinated_migration.mjs` packages their reviewed
predicates into this chain. Large historical backfills use bounded keyset
procedures. V0127 applies final visibility once, before V0128 uses it for ordering.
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

V0120.1 uses the final Mapping failure check from the pinned V0125 draft when
creating the table. V0125 introduces seven-character project and draft IDs
directly. Each project has one ID for invitations and management; authorization
is independent of the ID. There are no prior Svelte IDs to convert.

V0120.1 creates the empty organization invitation table. V0125 adds the
ownership columns and builds separate pending-invitation indexes for membership
and project ownership. V0125.3 installs the corresponding checks and foreign
keys and makes the membership role optional for ownership invitations.
There are no invitations to convert from V0118.2.

V0131–V0133 are separate, transactional copies of their Drizzle drafts.
V0131 creates an empty receipt table. V0132 locks an existing work table,
builds a partial unique index and validates the new source rules. Keeping them
separate releases the receipt foreign-key locks before that scan and lets a
failed V0132 roll back without undoing V0131. V0133 creates empty AI policy
and usage tables. None requires historical data. Provision the [AI
allowance](../../README.md#shared-ai-allowance) separately before enabling paid calls.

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
  V0131–V0133 inherit the Flyway connection's `lock_timeout`. Verify a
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
  assigns only missing values, then resolves duplicate short project IDs by
  retaining the lowest project ID in each collision and regenerating the rest.
  V0125.5 uses validated presence checks to
  enforce NOT NULL without rescanning. Drafts, organization invitations,
  Gathering responses and project survey question identities are introduced
  during this cutover and must still be empty before V0125.
- Flyway still runs versions in dependency order. “Concurrent” means allowing
  ordinary database activity, not launching dependent migrations in parallel.
  Breaking names/contracts still require an incompatible-service cutover.

`scripts/reviewed_drizzle_migrations.mjs` pins the released export mapping,
the splits through V0120.6 and V0125.5 and the exact V0131–V0133 copies.
The normal copier verifies the sources and deployment files. Its dry run
must succeed with no proposed copies. It rejects conflicting versions and
unexpected transaction sidecars, including on the three direct copies.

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
   artifact against the reviewed files: 174 unchanged released migrations, 30
   additions through V0133 and [four sidecars](#large-table-execution). Record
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
   primary. Save the private membership, [project](#shared-project-addresses-v0127),
   [organization](#organization-handles-v0126) and [deleted account](#final-account-deletion-and-public-credits-v0125)
   inventories. Record known published addresses that Vue no longer stores.
4. **Migrate and convert.** From `services/api`, point the private
   `database/flyway/flyway.conf` and the API's database configuration at the
   same primary. Run the following in order, verifying 204 successful migrations
   through V0133 before starting the second command:

   ```sh
   pnpm db:migrate
   pnpm backfill:prioritization-item-content --apply
   ```

   Require zero remaining item versions. Keep clients stopped on any failure and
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
7. **After rollout**, monitor worker progress, object cleanup and replica lag.
   No additional backfill is required. Historical Analysis checkpoints retain
   the available group counts. Normal live recalculations generate new variants.
   V0118.2 has no project surveys; future edits schedule translations automatically.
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
  `conversation_draft`, `activity_save_receipt`, `project_survey_revision`,
  `project_survey_question_translation` and `ai_usage`, and no
  `project_survey_question` jobs in `content_translation_work`. Compare retained
  translation job IDs, source revisions, languages and states against the
  drained inventory, excluding only the retired free-text jobs from V0123.2.
- V0120.1 drops `ranking_score.group_sources_snapshot`, an unused placeholder
  for plural weighting. Stored scores and participant counts are preserved.
  V0120.6 refuses orphan organizations/projects rather than inventing an Admin/owner.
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
- For a failed V0131–V0133 migration, verify transaction rollback before retrying.
  After a V0131 rollback, history should end at V0130 with no receipt table.
  After a V0132 rollback, V0131 and its table should remain, with no new
  translation table, work columns, index or enum label. After a V0133 rollback,
  history should end at V0132 with neither AI table. Resolve the cause and
  rerun `pnpm db:migrate` with the same files. A clean transactional rollback
  needs no `repair`. If the connection dropped, check for a committed version
  first; do not remove its objects.

## Shared project addresses (V0127)

**Production baseline: `main` at V0118.2, before the first Svelte deployment.**
V0127 expects an empty address registry. It reserves every active project's
address, including unlisted projects and chosen `project-<uuid>` slugs.
Regular projects keep their visibility. Deleted projects are skipped.

Run the [aggregate preview](../../scripts/preview-default-project-directory-visibility.sql)
on V0118.2. For active users whose personal organization still owns its Vue
“No project” collection, V0127 groups published activities by `is_indexed`:

- Public only: list the original project (**Listed activities**).
- Private only: unlist the original project (**Unlisted activities**).
- Mixed: keep the original for listed activities and move private activities
  to a new unlisted **Unlisted activities** project with the same active owners,
  contact, credits, language settings, inherited defaults and sending blocks.
  Only the original keeps the Vue shortcut. Project subscriptions and historical
  deliveries stay with the original; activity-specific preferences follow the
  activity. Drain imports and Email Update deliveries before the split.

Empty and other Vue collections become listed as before. Only the exact generated
`org-<original organization ID>-default` key is replaced with a new public
address. A Vue administrator could rename a collection without clearing its
shortcut; these chosen addresses are preserved. Activity IDs, direct links,
historical assignments and indexing preferences stay intact.

V0127 replaces only untouched generated titles and organization display names.
An active manual translation or localized banner keeps the original project
content current, even if the base title still matches the organization name.
Both activity titles above and **Untitled project** for empty personal collections
use the personal owner's saved `user_display_language` at cutover, falling back
to the organization's default language, then English.
The project content records that source language. Later language changes do
not rename the project.
Keep writers stopped through the full upgrade. Rehearse the project and content
updates and deferred ownership checks on a restore to measure transaction time and WAL.

Do not rerun this conversion once facilitators can change project visibility.
Check generated names on the restore: for example, `demoowner's organization`, handle
`@demoowner` if available, and the titles above (`Untitled project` for other
generated titles). Review differing historical
names privately: a username or organization rename can make an old generated
name indistinguishable from a chosen one. V0127 preserves those differences.

1. **Before `pnpm db:migrate`**, drain all project writers, including old API
   instances. Back up the primary and privately save this inventory. It runs on
   V0118.2, which has no `project_public_slug` table yet.

```sql
SELECT id, slug, directory_visibility, auto_provisioned_for_organization_id,
       slug IS NOT DISTINCT FROM
           'org-' || auto_provisioned_for_organization_id || '-default' AS generated_key
FROM project WHERE deleted_at IS NULL ORDER BY id;

-- Save the active personal collection inventory for comparison by activity ID.
SELECT p.id AS original_project_id, o.id AS organization_id, c.id AS conversation_id,
       c.slug_id, c.is_indexed, coalesce(d.language_code, o.default_language_code) AS title_language
FROM project p
JOIN organization o ON o.id = p.auto_provisioned_for_organization_id
JOIN "user" u ON u.id = o.auto_provisioned_for_user_id
LEFT JOIN user_display_language d ON d.user_id = u.id
JOIN project_organization_ownership po ON po.project_id = p.id AND po.organization_id = o.id
JOIN conversation c ON c.project_id = p.id
WHERE p.deleted_at IS NULL AND o.deleted_at IS NULL AND po.deleted_at IS NULL AND NOT u.is_deleted
  AND c.current_content_id IS NOT NULL AND NOT c.is_importing
ORDER BY p.id, c.id;

-- Record these separately. An existing owner must be verified for each
-- project; V0127 detaches the stale shortcut, never the actual ownership.
SELECT p.id, p.auto_provisioned_for_organization_id FROM project p
WHERE p.deleted_at IS NULL AND p.auto_provisioned_for_organization_id IS NOT NULL
AND NOT EXISTS (
    SELECT FROM project_organization_ownership po JOIN organization o ON o.id = po.organization_id
    WHERE po.project_id = p.id AND po.organization_id = p.auto_provisioned_for_organization_id
      AND po.deleted_at IS NULL AND o.deleted_at IS NULL
);
```

2. **After migration, before reopening writes**, compare by project ID with the
   saved inventory. Only generated keys should change. Compare each inventoried
   activity's ID, slug and saved indexing choice. Verify `directory_visibility`
   is `listed` exactly for indexed rows, with one new unlisted project per
   mixed collection and no change of owners. Other Vue collections should be
   listed and named projects retain their visibility. Rerun the stale shortcut
   query and require zero rows. The
   check below must return zero rows. At this cutover every active project
   has a reserved address, including unlisted projects with a chosen Vue slug.

```sql
SELECT p.id, p.slug, a.slug AS current_reservation,
       r.project_id AS reserved_by, r.is_current,
       p.auto_provisioned_for_organization_id IS NOT NULL AS vue_shortcut
FROM project p
LEFT JOIN project_public_slug a ON a.project_id = p.id AND a.is_current
LEFT JOIN project_public_slug r ON r.slug = p.slug
WHERE p.deleted_at IS NULL AND (
       a.slug IS DISTINCT FROM p.slug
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
   relist on a test project. Renaming releases the old address for another
   project. Unlisting and soft deletion keep the current address reserved.
   A listed project can show unindexed activity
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

V0126 reserves each custom address for the active Vue organization. If all
organizations that used it are deleted, the most recently deleted one keeps it.
The migration then allocates personal handles and suffixes conflicts automatically.
For example, if `river` and `river-2` are taken, a retired duplicate of `river`
gets `river-3`. Vue slugs and deletion status do not change.

After cutover, changing an organization handle releases its old spelling
immediately. Unlisting and soft deletion keep the current handle reserved.
The historical aliases below apply only to verified pre-upgrade links.

**Deployment TODO — preserve previously published organization profile URLs.**
These URLs exist; reconcile them before enabling the new public routes.

- [ ] Before running V0126, inventory published URLs and their organization IDs.
  Vue renames did not retain old spellings.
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
