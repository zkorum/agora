# Flyway migrations

`pnpm db:migrate` mounts this directory at `/flyway/sql`. Flyway executes
versioned migrations in numeric order, including the fractional `V0120` and `V0125` phases.
Keep required `.sql.conf` sidecars beside their scripts.

Use PostgreSQL session locks (`FLYWAY_POSTGRESQL_TRANSACTIONAL_LOCK=false`,
set by [`pnpm db:migrate`](../../package.json)) for concurrent index builds.
Deferred SQL belongs in
[`../post_migration/`](../post_migration/), outside Flyway's recursive scan.

A database on released `V0118.2` upgrades in normal order. Sites still on
`V0118.1` apply `V0118.2` before the branch migrations. A development
database that already applied branch-only drafts has a different Flyway history:
use a fresh disposable database, or reconcile that history separately before
upgrading a database you need to keep.

For upgrades from V0118.2, drain exports and stop writers before migrating.

[V0120.6](V0120.6__install_governance_and_retention_guards.sql) stops if an
active organization lacks an active Admin or an active project lacks an active
owner. Keep writers stopped, confirm access and ownership for each case,
apply any necessary repairs manually, then rerun `pnpm db:migrate`.

During the production upgrade, 62 organizations lacked an active Admin.
Operators made two repairs with SQL outside Flyway before retrying V0120.6:

- Granted two approved users the Admin role in each of 13 organizations.
- Verified that 49 deleted users' personal workspaces were empty and unshared,
  then soft-deleted each organization and its default project.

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
against the same primary. The production run reported `count: 0` (no remaining
nulls in `ranking_item_content.content`). Verify this result before starting
the updated workers and API.

V0133.1 seeds a missing `bedrock` row in `ai_budget_policy` with limits of USD 2
per operation, USD 5 per user over a rolling 30 days and USD 100 per UTC
calendar month. Existing limits are preserved.

Apply V0136 before deploying the API and account deletion worker with
participant moderation support.

## Activity settings

V0139 validates existing rows. Before upgrading, check for blank Gathering
field labels, Mapping preferences above six opinion groups, and drafts with
both a planned and selected source or an invalid results visibility. Resolve
any violations before retrying. The migration leaves Email Updates and
participation settings unchanged.

Deploy the API and Svelte app together. Older Svelte tabs must reload before
publishing a draft because confirmation now requires the reviewed revision.
Vue uses the separate creation flow.

## Gathering test data

Verify a recovery backup and stop writers before applying V0145.2 and V0146
together. V0145.2 enables submissions in normal Gatherings and their drafts.
It enables additional participants in published amendments only when removing
organizer responses would leave them empty. Already-empty amendments and those
with remaining participant responses keep their settings. Open activities with
newly enabled submissions accept eligible participants immediately. Closed
activities stay closed and visibility is unchanged.

V0145.2 permanently removes organizer responses marked `is_seed`, including
their versions, answers, translations, translation jobs and moderation records.
It removes `seedGatheringResponses` from Gathering drafts. A linked item can
lose its reference to a deleted version. Restrictive foreign keys such as
abuse reports block deletion and roll back V0145.2; review those references
before retrying. Recovery after commit requires restoring the backup.

V0146 drops `gathering_response.is_seed`. Deploy the matching API, clients,
translation and deletion workers before resuming writes.

## Project survey migration

Verify a recovery backup and stop the API and all writers, including translation,
analysis, scoring, credit voting, export and deletion workers. Apply V0141.1
through V0144 together. These migrations permanently discard internal project
survey definitions, answers, translations and queued project question translations.
Activity surveys, including the per-conversation Amplify backfill in V0085.2,
stay in place. V0143 rebuilds the translation source enum and its indexes.

V0143.1 enforces the project question foreign key on new ranking sources.
If an internal ranking referenced a discarded question, its old source remains
unavailable and the constraint stays unvalidated for existing rows. Check
`pg_constraint.convalidated` for `ranking_source_project_question_fk` before
release. V0144 indexes project survey history, including retired definitions.
Deploy the matching API and both clients together. Older editors must reload
before changing surveys or previously saved answers. To roll back,
keep writers offline and restore the backup.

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
