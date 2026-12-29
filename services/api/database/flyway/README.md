# Flyway migrations

`pnpm db:migrate` mounts this directory at `/flyway/sql`. Flyway executes
versioned migrations in numeric order, including the fractional `V0120` and `V0125` phases.
Keep required `.sql.conf` sidecars beside their scripts.

Use PostgreSQL session locks (`FLYWAY_POSTGRESQL_TRANSACTIONAL_LOCK=false`,
set by [`pnpm db:migrate`](../../package.json)) for concurrent index builds.
Deferred SQL belongs in
[`../post_migration/`](../post_migration/), outside Flyway's recursive scan.

For an existing database on an earlier version, review the requirements
below and stop at V0136 (`migrate -target=136`). Then follow
[Upgrade from V0136](#upgrade-from-v0136). An unrestricted `pnpm db:migrate`
would skip the pause for preflight checks.

A development database that applied branch-only drafts has a different history:
use a fresh disposable database, or reconcile that history separately before
upgrading a database you need to keep.

For upgrades from V0118.1 or V0118.2, drain exports and stop writers before
migrating. Apply V0118.2 before later migrations.

[V0120.6](V0120.6__install_governance_and_retention_guards.sql) stops if an
active organization lacks an active Admin or an active project lacks an active
owner. Keep writers stopped, confirm access and ownership for each case,
apply any necessary repairs manually, then retry with the same V0136 target.

Before restarting the API after V0125.3, upgrade the Email Updates, analysis
and content translation workers. Older email workers cannot authorize reviews
without a historical entitlement reference.

[V0125.6](V0125.6__retire_empty_imported_workspaces.sql) soft-deletes empty
personal workspaces created for imported participants by V0071.1. It stops
for review if ownership or content differs from the generated defaults.
V0126 skips handles for these personal organizations, including retired ones.
Imported authors, statements and votes are retained.
[V0127](V0127__reconcile_project_addresses.sql) expects `project_public_slug`
to be empty. If it contains reservations, reconcile them against the original
project addresses before retrying.

Drain legacy report readers and writers before V0129. After V0130, deploy
the [managed image cleanup job](../../../deletion-worker/README.md#private-reporting-evidence)
before accepting new reports so cleanup preserves evidence.

After Flyway, run the separate CLI backfill
[`pnpm backfill:prioritization-item-content --apply`](../../src/cli/backfillPrioritizationItemContent.ts)
against the same primary. Verify no nulls remain in `ranking_item_content.content`
before starting the updated workers and API.

Apply V0136 before deploying the API and account deletion worker with
participant moderation support.

## Upgrade from V0136

Confirm approval for retained Closing choices and survey exports. Build the
API, workers and clients from the same revision. Verify the writer defaults
to READ COMMITTED. Never run old and new writers together.

1. From `services/api`, run `pnpm db:info`. Expect successful history through
   V0136 and only V0138, V0138.1, V0139, V0140, V0140.1–V0140.4, V0141, V0141.0.1,
   V0141.1, V0141.2, V0142, V0143, V0144 and V0144.1 through V0148.4 pending. Run
   `validate -ignoreMigrationPatterns='*:pending'` for this preflight only.
   Stop on V0137, superseded branch migrations, failed entries or checksum
   drift. Do not repair a database onto another branch's history.
2. Verify a restorable backup, the independent deletion journal and previous
   images. Rehearse on a copy; budget maintenance time and disk for the option
   and translation table rewrites, index builds, temporary files and WAL.
   Confirm `pg_trgm` is installed or the migration role can install it.
3. Before downtime, ask users to save open drafts. Stop scheduling exports,
   drain them, and verify expiry and
   cleanup of owner objects for projects with legacy surveys. Include moved
   activities, prior object versions and outstanding signed URLs. Downloads
   already saved cannot be recalled. V0140 stops for tracked objects still
   present; use normal storage cleanup and verify deletion before retrying.
   Older redacted exports may reveal small counts by subtraction until expiry
   (at most 30 days after generation).
4. Drain imports, email sends, vote buffers and requests. Stop the API, import, Gathering → Mapping,
   analysis, scoring, credit voting, content translation, both retry workers,
   exports, Email Updates, the invitation sender, deletion and manual jobs.
   Drain long reads and open transactions.
    Keep them offline through [V0148.4](#activity-inbox). Old writers are incompatible.
    Run the [collision checks](#short-organization-and-email-update-links) before migrating.
5. Run the preflight below against the writer. Confirm project survey records
   are internal and every marked seed is disposable, including hidden, copied
   and soft-deleted seeds. Review the counts of references that will become
   null and keep a record of the expected changes. Stop on unexpected data or
   protected references. Resolve invalid settings with the owners.

```sql
SELECT count(*) FROM conversation_draft
WHERE (content->>'sourceDraftSlugId' IS NOT NULL AND content->>'linkedConversation' IS NOT NULL)
   OR content->>'communityResultsVisibility' NOT IN ('everyone','while_closed','facilitators_only')
   OR content @> '{"prioritizationType":"qv","communityResultsVisibility":"everyone"}';
SELECT count(*) FROM gathering_field WHERE label !~ '[^[:space:]]';
SELECT count(*) FROM polis_conversation_config WHERE preferred_opinion_group_count > 6;
SELECT (SELECT count(*) FROM project_survey_revision) AS revisions,
       (SELECT count(*) FROM project_survey_answer) AS answers,
       (SELECT count(*) FROM project_survey_question_translation) AS translations,
       (SELECT count(*) FROM content_translation_work WHERE source_kind='project_survey_question') AS jobs,
       (SELECT count(*) FROM prioritization_ranking_source WHERE project_question_id IS NOT NULL) AS ranking_sources;
SELECT count(*) AS seeds, count(*) FILTER (WHERE
    EXISTS (SELECT FROM abuse_report a WHERE a.response_id=r.id)
    OR EXISTS (SELECT FROM gathering_response_submission s WHERE s.response_id=r.id)
    OR EXISTS (SELECT FROM gathering_response_content v JOIN notification_contribution_decision d
               ON d.gathering_response_content_id=v.id WHERE v.response_id=r.id)
) AS protected_seeds FROM gathering_response r WHERE r.is_seed;
WITH versions AS (
    SELECT v.id FROM gathering_response_content v
    JOIN gathering_response r ON r.id=v.response_id WHERE r.is_seed
)
SELECT (SELECT count(*) FROM versions) AS seed_versions,
       (SELECT count(*) FROM gathering_response WHERE NOT is_seed) AS retained_responses,
       (SELECT count(*) FROM gathering_response WHERE NOT is_seed
           AND source_response_content_id IN (SELECT id FROM versions)) AS detached_copies,
       (SELECT count(*) FROM ranking_item_origin
           WHERE gathering_response_content_id IN (SELECT id FROM versions)) AS detached_origins,
       (SELECT count(*) FROM conversation_draft WHERE conversation_type='gathering'
           AND content #> '{gathering,seedGatheringResponses}' IS NOT NULL) AS seed_drafts;
SELECT (SELECT count(*) FROM survey_answer) AS activity_answers,
       (SELECT count(*) FROM survey_answer_option) AS selections,
       (SELECT count(*) FROM survey_aggregate_snapshot) AS snapshots,
       (SELECT count(*) FROM content_translation_work w WHERE source_kind <> 'project_survey_question'
           AND NOT EXISTS (SELECT FROM gathering_response_content v
               JOIN gathering_response r ON r.id=v.response_id
               WHERE v.id=w.gathering_response_content_id AND r.is_seed)) AS retained_jobs;
```

From `services/api`, run `pnpm db:migrate`. V0138 builds the Explore BRIN
outside a transaction. If interrupted, stop competing builds, inspect history
and `pg_index` for `vote_content_created_at_idx`. With no successful V0138,
review the definition before dropping a leftover build concurrently outside a
transaction. Review any failed entry before Flyway repair; never accept unrelated
checksum changes. Retry and check `indisready` and `indisvalid`.

V0138.1 installs `pg_trgm`. V0139 and V0140 are the reviewed Flyway phases
of one Drizzle generation. They acquire exclusive locks; the five-second
lock timeout limits individual waits only. Set a session lock timeout for
trigger changes in V0140.1–V0140.3 as well. On transactional failure, verify
rollback, resolve the cause and retry from the last successful version.
Never skip a guard or remove evidence to unblock a migration.

## Gathering test data

V0140 enables submissions in normal Gatherings and their drafts.
It enables additional participants in published amendments only when removing
organizer responses would leave them empty. Already-empty amendments and those
with remaining participant responses keep their settings. Open activities with
newly enabled submissions accept eligible participants immediately. Closed
activities stay closed and visibility is unchanged.

V0140 permanently removes organizer responses marked `is_seed`, including
their versions, answers, translations, translation jobs and moderation records.
It removes `seedGatheringResponses` from Gathering drafts. A linked item can
lose its reference to a deleted version. Restrictive foreign keys such as
abuse reports block deletion and roll back V0140. Drafts that selected a
removed source must be reviewed and reselected. Participant copies remain.
V0140 drops `gathering_response.is_seed` in the same transaction.

## Project survey migration

V0140 permanently discards internal project
survey definitions, answers, translations and queued project question translations.
Activity surveys, including the per-conversation Amplify backfill in V0085.2,
stay in place. V0140 clears matching legacy project write-in export references
and rebuilds the translation source enum and indexes with one table rewrite.

V0140.1 binds comparison surveys. V0140.2 retires obsolete triggers and
enforces the project question foreign key on new ranking sources.
If an internal ranking referenced a discarded question, its old source remains
unavailable and the constraint stays unvalidated for existing rows. Check
`pg_constraint.convalidated` for `ranking_source_project_question_fk` before
release. Reconcile any unvalidated rows against the preflight ranking count.
V0140.3 enforces activity question ownership and V0140.4 validates notifications.

## Project languages

Before upgrading, resolve any unpublished draft with
`content->>'languageSettingsSource' = 'conversation_override'`. Rehearse
[the language split](V0141.1__preserve_activity_translation_policies.sql) on a
restored copy. Compare activity slugs, indexing, project visibility, owners,
email preferences and effective translation destinations before and after.
Review new project addresses with their owners. Replace shared Svelte links
that include the previous project address; standalone activity links keep
working. Each distinct conflicting policy and visibility gets its own project
within the original ownership scope.
Review the one-time subscription copy before rollout. V0141.1 matches the
approved test split by the SHA-256 digest of `project.slug/conversation.slug_id`.
Its inherited subscribers keep the original subscription and also follow the
new project, including future activities. Existing unsubscribe links apply
only to the original project. Confirm that this broader scope is permitted
before enabling sends. For automatically provisioned projects with updates
off, owner-copy recipients keep only their original project subscription.
Other inherited subscriptions block the split for review. Existing opt-outs
remain in place. A missing preference on the new project means unsubscribed
and avoids revealing unlisted projects in email settings.
Keep email sends paused for 24 hours after the last send to avoid resetting
the delivery limit across project boundaries.

V0141 separates Vue routing from project origin. V0141.2 retires draft
language fields and marks existing activities as project-managed. V0142
sets the same default for new activities. Deploy the API before Vue. Verify
that Vue offers the original collection by name, preserves existing assignments
on edit and keeps older “No project” requests on the original collection.
With an unlisted personal project, verify that publishing into “+ Listed
activities” leaves the original unlisted. Check both projects in Svelte. Confirm that authored
translations use only project languages and that Mapping descriptions still
load on demand. Resume workers from the matching release before accepting imports.

## Upgrade from V0144

Verify a restorable backup and drain and stop the services and jobs in step 4
of [Upgrade from V0136](#upgrade-from-v0136). From `services/api`, apply
V0144.1 through [V0148.4](#activity-inbox) together with `pnpm db:migrate`. Keep services offline if
any phase fails. Resolve the failure and retry before deploying matching
API, worker and client builds. V0145 permanently drops Live selections and
defaults. For rollback, follow the restore procedure below.

V0144.1 returns previously Live results to the latest published Closing
Mapping generation, the last processed Closing comparison result, or the
original result for credit voting and closes without a replacement. It
preserves pending moderation targets. V0146–V0147 preserve the input label
on pinned exports, permanently remove Live QV plural batches and their derived
rankings, and drop the input-mode enum. Existing export files are unchanged.

V0147.1.1 indexes the foreign keys checked during Mapping cleanup. If an
earlier release already applied V0147.2 or later, keep writers stopped and
check `pnpm db:info`. Only if V0147.1.1 is the sole skipped version and
history otherwise matches, run `pnpm db:migrate -outOfOrder=true` once.
Verify V0147.1.1 appears in `pnpm db:info` and validate normally. Never
repair the history to skip the index migration.

V0147.1–V0147.3 permanently remove superseded non-checkpoint snapshots and
their unused calculation data across comparison, Mapping and QV activities.
Mapping cleanup removes description jobs and language requests for retired
groupings while retaining generated descriptions and active leases.
They retain checkpoint results and dependencies, current results, export
pins and shared evidence. This is a one-time cleanup. Rehearse it on a
restored copy to estimate downtime, temporary disk space and WAL volume.
Compare checkpoint IDs and export pins before and after migration. If the
QV generation guard fails, inspect newer calculations for retained survey
or ranking references before retrying. Do not delete those references to
force the upgrade.

V0147.4 replaces the cleanup function called by older export workers. If
upgrading from V0147.3 alone, stop or upgrade the export worker before
applying V0147.4 to avoid repeated cleanup errors. The migration does not
delete export references. Pending work accumulates until the separate
[deletion job](../../../deletion-worker/README.md#export-references) runs.

Check pending results before and after workers resume:

```sql
SELECT c.id, x.minimum_closing_result_revision, x.served_result_revision
FROM conversation c JOIN conversation_analysis_close x
  ON x.conversation_id = c.id AND x.close_epoch = c.vote_buffer_epoch
WHERE c.is_closed AND c.closed_finalized_at = x.finalized_at
  AND c.closing_target_revision = x.source_revision
  AND x.minimum_closing_result_revision > coalesce(x.served_result_revision, 0);
```

## Activity inbox

For upgrades from V0147.4, drain pending calculations, stop the API and workers
and run the [collision checks](#short-organization-and-email-update-links) before
`pnpm db:migrate` in `services/api`. Keep writers stopped through V0148.4,
including during retries. Set a session lock timeout for the V0148 rewrites.
V0148.1 counts eligible Gathering responses once and seeds milestone thresholds
from current counts without creating historical notifications. Check that
`conversation_inbox.milestone_at` is empty before restarting.

Verify the API can read and write the four inbox tables and read `gathering_stats`.
Gathering writers need to lock author rows with `FOR SHARE`. Account and Gathering
writers need to read `gathering_response` and update and insert `gathering_stats`.
Verify the deletion worker can remove `inbox_receipt` and `inbox_event` rows,
and all writers publishing participation counts can read `conversation` and
read and upsert `conversation_inbox` through the triggers.
V0148.3 queues inbox refreshes through the realtime outbox.
For V0148.4, verify that writers changing project content, addresses, contacts,
attributions, document publication, published order or activity publication can read `project` and `project_content`
and insert into `realtime_event_outbox`.
Stop older API instances before enabling the triggers: older dispatchers
disconnect clients on unknown events. Verify writers of notifications, email
credentials, invitations, submissions, inbox receipts and participation milestones
can insert into `realtime_event_outbox`. Invitation writers need read access to
`email`, and email credential writers need read access to `organization_invitation`
and `notification`. Deploy the matching API, deletion worker and Svelte app together.

## Short organization and email update links

V0147.5 stops on duplicate prefixes before V0148 shortens `slug_id` to its first seven characters in `organization`
and `conversation_email_update`. Old management links stop working. Stop
writers and check each table for duplicate prefixes before migrating:

```sql
SELECT left(slug_id, 7), count(*) FROM organization GROUP BY 1 HAVING count(*) > 1;
SELECT left(slug_id, 7), count(*) FROM conversation_email_update GROUP BY 1 HAVING count(*) > 1;
```

If either query returns rows, resolve the collisions before upgrading.
Allow time for both table rewrites. Deploy the matching API, web app,
import worker and export worker before resuming traffic.

## Verify the upgrade

V0143 permits cleanup of newly merged guest accounts. Before reopening sign-in,
verify the matching [deletion worker and restore procedure](../../../deletion-worker/README.md#account-journal-and-cleanup)
are in place. Do not backfill cleanup requests for earlier merges.

Run Flyway `validate` without the preflight exception. Repeat migration
(expect no work), compare activity selections, frozen reports and translation
queues with preflight counts, and run `ANALYZE`
on `content_translation_work` and `survey_question_option`. Verify the earlier
prioritization backfill above. Follow [geography import](../../README.md#survey-geography)
before enabling geographic surveys.

Start the matching import workers before the API, then start the matching
clients. Reload open tabs: older clients may use retired section saves and
notification acknowledgments. Restart the other workers stopped in step 4,
with math-updater last. Verify publication,
survey answers, notifications, Explore counts, worker claims and export access.
Check [Mapping progress](../../../math-updater/scripts/mapping-progress.sql)
on the writer with `psql -X -v conversation_id=123 -f scripts/mapping-progress.sql`
from `services/math-updater`, replacing `123` with an open conversation ID.
After voting stops, activated and completed generations should catch up to the
input generation with no remaining lease.

To reverse committed retirement, keep services offline, restore the verified
backup in isolation and follow the [deletion restore fence](../../../deletion-worker/README.md#isolated-restore-fence)
before serving restored data. Reconcile post-backup writes and retirements;
use only images compatible with the restored schema. Stop math-updater first.
After legacy writes, stop all old writers and reset
`polis_conversation_config.analysis_invalidation_generation` to NULL before
re-enabling intermediate publication.

## Optional survey write-ins

Apply V0134 and V0134.1 together before enabling the updated API, Mapping
analysis and export workers, and Svelte and Vue apps. Deploy the API before
Vue and forward `X-Agora-Survey-Write-Ins` through any proxy. The updated
Vue client sends `1` to request write-in fields; the API omits them for
older Vue sessions with strict response validators. These forward migrations add
optional text to selected choices in activity and project surveys. They do
not recover text retired by V0124 or restore standalone text questions.
Turning off a write-in field clears its saved text. The triggers revoke
export references when text changes and release them when a checkpoint is
retired. The selected choices remain available for aggregate reporting.

## Topics and survey free-text retirement

Drain the API and workers that use activity surveys (analysis, scoring, credit
voting, translation, exports, and deletion) before applying V0123.2–V0124.
Deploy the updated workers and API together, and publish the matching frontend
build. The migration is irreversible: take and verify a recovery backup before
the cutover, and do not serve restored data until the retirement has been reapplied.

Mixed activity surveys retain their choice questions, option IDs, selections,
and order. Text-only activity surveys stop gating participation. The most
recent configuration ID still versions the combined participant form; frozen
choice reports and rankings also retain the identifiers they need. Project surveys
already accepted only choices. Vue builds released with V0124 removed retired
questions and write-in settings when restoring drafts. The updated Vue client
keeps choice write-in settings still present in a draft.

The migration marks tracked owner export objects for activities with survey
history for removal. A previously exported write-in may already have
been cleared from the database, so the cleanup cannot identify individual
affected files from current answers. Owners can request a new choice-only
export. Verify that export object cleanup drains after restart. Previously
issued download links can work until expiry or object removal; downloaded
files cannot be recalled.

V0118.2 artifacts have no `conversation_export_object` row. The new API
cannot sign them, and the cleanup queue cannot discover them through that
table. Before cutover, inventory both `exports/conversations/native/` and
`exports/conversations/v2/`, verify private access and actual bucket expiration
(including noncurrent versions) against `EXPORT_CONVOS_EXPIRY_DAYS`, and
verify expiry of outstanding signed links. Resolve missing lifecycle coverage
before relying on expiration. Check replacement downloads after cutover;
recent completed requests still count toward `EXPORT_CONVOS_COOLDOWN_SECONDS`.
