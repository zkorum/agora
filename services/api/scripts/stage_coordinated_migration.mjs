// @ts-check
import { createHash } from "node:crypto";
import { lstat, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { reviewedMigrations } from "./reviewed_drizzle_migrations.mjs";
import { assertDeploymentLayout } from "./copy_drizzle_v1_migrations.mjs";
import {
    buildCoexistencePhases,
    isUnpublishedRecoveryOperation,
    readCoexistenceDraft,
} from "./coexistence_migration.mjs";
import {
    equivalentIndexRebuilds,
    equivalentCheckReplacements,
} from "./coordinated_migration_noops.mjs";
import {
    boundedUpdates,
    boundedOwnership,
    boundedReplay,
    boundedLiveRefresh,
} from "./coordinated_migration_batches.mjs";

export const source = "20261208232828_coordinated_activity_upgrade";
const sourceSha256 =
    "38c7235c91a3f26b41eae1a1d4fbb4e0f43df1f7cc64f5ec039da35590fddda6";
const baseName = `V0120__${source}.sql`;
const delimiter = "--> statement-breakpoint";

/** @param {string} value */
function hash(value) {
    return createHash("sha256").update(value).digest("hex");
}

/** @param {string} sql */
function body(sql) {
    return sql.replace(/^(?:\s*--[^\n]*(?:\n|$)|\s*\n)*/, "").trim();
}

/** @param {{ name: string, sql: string, transactional?: boolean }} phase */
function phase({ name, sql, transactional = true }) {
    return {
        name,
        transactional,
        sql:
            "-- Coordinated upgrade: drain incompatible services and keep affected writers stopped.\n" +
            "-- Do not resume affected writers between these versioned phases.\n" +
            "-- Staged from the generated draft/prepared contracts; no database is changed by staging.\n\n" +
            (transactional
                ? "SET LOCAL lock_timeout = '5s';\nSET LOCAL TIME ZONE 'UTC';\n\n"
                : "SET lock_timeout = '5s';\nSET TIME ZONE 'UTC';\nSET search_path = public, pg_temp;\n--> statement-breakpoint\n") +
            sql.trim() +
            (transactional
                ? "\n"
                : "\n--> statement-breakpoint\nRESET lock_timeout;\nRESET search_path;\nRESET TIME ZONE;\n"),
    };
}

/** @param {{ serviceDirectory: string }} options */
export async function buildCoordinatedMigrations({ serviceDirectory }) {
    const draft = await readFile(
        join(serviceDirectory, "drizzle", source, "migration.sql"),
        "utf8",
    );
    if (hash(draft) !== sourceSha256)
        throw new Error(
            "The generated draft changed; review the deployment split again.",
        );
    const { mappingCheck } = await readCoexistenceDraft({ serviceDirectory });
    /** @type {string[]} */
    const enumAdditions = [];
    /** @type {string[]} */
    const expand = [];
    /** @type {string[]} */
    const constraints = [];
    /** @type {string[]} */
    const validations = [];
    /** @type {string[]} */
    const onlineIndexes = [];
    /** @type {Set<string>} */
    const indexDrops = new Set();
    const newTables = new Set(
        [...draft.matchAll(/CREATE TABLE "(\w+)"/g)].map((match) => match[1]),
    );
    let omittedIndexOperations = 0;
    let omittedChecks = 0;
    let concurrentBuilds = 0;
    let timestampNoops = 0;
    let enumOperations = 0;
    let roleColumns = 0;
    let unpublishedChoiceOperations = 0;
    let omittedRecovery = 0;
    for (const original of draft
        .split(delimiter)
        .map((sql) => sql.trim())
        .filter(Boolean)) {
        let sql = original;
        if (sql.startsWith('CREATE TABLE "mapping_generation" ')) {
            sql = sql.replace(
                /CONSTRAINT "mapping_generation_failure_check" CHECK .+(?=,$)/m,
                mappingCheck,
            );
            if (!sql.includes(mappingCheck))
                throw new Error(
                    "Failed to stage the Mapping failure constraint.",
                );
        }
        if (isUnpublishedRecoveryOperation(sql)) {
            omittedRecovery++;
            continue;
        }
        // The pinned draft predates shared selections. Omit the unshipped
        // table and its FK here, and its matching DROP in the final delta.
        if (/^(?:CREATE|ALTER) TABLE "analysis_survey_choice" /.test(sql)) {
            unpublishedChoiceOperations++;
            continue;
        }
        const dropIndex = /^DROP INDEX "(\w+)";$/.exec(sql)?.at(1);
        const createIndex =
            /^CREATE (UNIQUE )?INDEX "(\w+)" ON "(\w+)" ([^]*)$/.exec(sql);
        const indexName = dropIndex ?? createIndex?.at(2);
        // Invitations remain empty until V0125 installs both purposes.
        if (createIndex?.[2] === "organization_invitation_pending_unique")
            continue;
        if (
            indexName !== undefined &&
            equivalentIndexRebuilds.includes(indexName)
        ) {
            omittedIndexOperations++;
            continue;
        }
        const checkReplacement =
            /^ALTER TABLE "(\w+)" DROP CONSTRAINT "(\w+)", ADD CONSTRAINT "\w+" CHECK/.exec(
                sql,
            );
        if (
            checkReplacement !== null &&
            equivalentCheckReplacements.includes(
                `${checkReplacement[1]}.${checkReplacement[2]}`,
            )
        ) {
            omittedChecks++;
            continue;
        }
        if (dropIndex !== undefined) {
            indexDrops.add(dropIndex);
            continue;
        }
        if (
            sql ===
            `ALTER TABLE "analysis_work_state" DROP CONSTRAINT "analysis_work_state_conversation_spec_unique";`
        ) {
            continue;
        }
        if (createIndex !== null) {
            const name = createIndex.at(2);
            const table = createIndex.at(3);
            if (name === undefined || table === undefined)
                throw new Error("Incomplete generated index definition.");
            if (!newTables.has(table)) {
                concurrentBuilds++;
                if (indexDrops.delete(name)) {
                    const temporary = `${name}__v0120`;
                    if (temporary.length > 63)
                        throw new Error(
                            "Temporary index name exceeds PostgreSQL limit.",
                        );
                    onlineIndexes.push(
                        sql.replace(
                            `INDEX "${name}"`,
                            `INDEX CONCURRENTLY "${temporary}"`,
                        ),
                        `DROP INDEX CONCURRENTLY "${name}";`,
                        `ALTER INDEX "${temporary}" RENAME TO "${name}";`,
                    );
                } else {
                    onlineIndexes.push(
                        sql.replace("INDEX ", "INDEX CONCURRENTLY "),
                    );
                }
                continue;
            }
        }
        const unique =
            /^ALTER TABLE "(\w+)" ADD CONSTRAINT "(\w+)" UNIQUE(\([^]*\));$/.exec(
                sql,
            );
        if (unique !== null) {
            const table = unique.at(1);
            const name = unique.at(2);
            const columns = unique.at(3);
            if (
                table === undefined ||
                name === undefined ||
                columns === undefined
            )
                throw new Error("Incomplete generated unique definition.");
            if (!newTables.has(table)) {
                const temporary = `${name}__v0120`;
                const dropReplacement =
                    name === "analysis_work_state_input_spec_unique"
                        ? `DROP CONSTRAINT "analysis_work_state_conversation_spec_unique", `
                        : "";
                concurrentBuilds++;
                onlineIndexes.push(
                    `CREATE UNIQUE INDEX CONCURRENTLY "${temporary}" ON "${table}" ${columns};`,
                    `ALTER TABLE "${table}" ${dropReplacement}ADD CONSTRAINT "${name}" UNIQUE USING INDEX "${temporary}";`,
                );
                continue;
            }
        }
        if (
            /^ALTER TABLE "[^"]+" ALTER COLUMN "[^"]+" SET DATA TYPE timestamp\(\d+\) USING/.test(
                sql,
            )
        ) {
            timestampNoops++;
            continue;
        }
        if (/^ALTER TYPE "\w+" ADD VALUE /.test(sql)) {
            enumAdditions.push(sql);
            continue;
        }
        if (
            /^ALTER TABLE "conversation" ALTER COLUMN "conversation_type"/.test(
                sql,
            ) ||
            /^DROP TYPE "conversation_type"/.test(sql) ||
            /^CREATE TYPE "conversation_type"/.test(sql)
        ) {
            if (enumOperations++ === 0) {
                enumAdditions.push(
                    `ALTER TYPE "conversation_type" ADD VALUE 'gathering' BEFORE 'polis';`,
                );
                expand.push(
                    `ALTER TYPE "conversation_type" RENAME VALUE 'ranking' TO 'prioritizing';`,
                );
            }
            continue;
        }
        // The replacement CHECK is added in the same contract phase.
        if (
            sql ===
            `ALTER TABLE "project_contact" DROP CONSTRAINT "project_contact_name_or_affiliation_check";`
        ) {
            constraints.push(sql);
            continue;
        }
        if (
            sql ===
            `ALTER TABLE "organization_membership" ADD COLUMN "role" "organization_role" NOT NULL;`
        ) {
            sql = `ALTER TABLE "organization_membership" ADD COLUMN "role" "organization_role";`;
            roleColumns++;
        }
        // The old content FK remains until the ownership repair has committed.
        if (
            sql ===
            `ALTER TABLE "vote" RENAME CONSTRAINT "vote_current_content_id_vote_content_id_fk" TO "vote_participant_account_fk";`
        )
            continue;
        if (
            /^ALTER TABLE /.test(sql) &&
            /ADD CONSTRAINT "[^"]+" (?:FOREIGN KEY|CHECK) /.test(sql)
        ) {
            sql = sql.replace(
                `ALTER TABLE "vote" DROP CONSTRAINT "vote_participant_account_fk",`,
                `ALTER TABLE "vote" DROP CONSTRAINT "vote_current_content_id_vote_content_id_fk",`,
            );
            const table = /^ALTER TABLE "(\w+)"/.exec(sql)?.at(1);
            const name = /ADD CONSTRAINT "(\w+)"/.exec(sql)?.at(1);
            if (table === undefined || name === undefined)
                throw new Error("Unrecognized generated constraint.");
            if (!newTables.has(table)) {
                constraints.push(sql.replace(/;$/, " NOT VALID;"));
                validations.push(
                    `ALTER TABLE "${table}" VALIDATE CONSTRAINT "${name}";`,
                );
            } else constraints.push(sql);
        } else {
            expand.push(sql);
        }
    }
    if (
        unpublishedChoiceOperations !== 2 ||
        omittedRecovery !== 18 ||
        timestampNoops !== 306 ||
        enumOperations !== 6 ||
        roleColumns !== 1 ||
        enumAdditions.length !== 4 ||
        omittedIndexOperations !== 212 ||
        omittedChecks !== 119 ||
        concurrentBuilds !== 35
    ) {
        throw new Error(
            `Unexpected generated operations; refusing an incomplete deployment split: ${JSON.stringify(
                {
                    timestampNoops,
                    enumOperations,
                    roleColumns,
                    omittedIndexOperations,
                    omittedChecks,
                    concurrentBuilds,
                    omittedRecovery,
                },
            )}`,
        );
    }
    for (const name of indexDrops)
        onlineIndexes.push(`DROP INDEX CONCURRENTLY "${name}";`);
    const read = async (/** @type {string} */ name) =>
        await readFile(join(serviceDirectory, "scripts", name), "utf8");
    const invalidation = await readFile(
        join(
            serviceDirectory,
            "database/flyway/V0089.1__separate_ranking_scoring_invalidations.sql",
        ),
        "utf8",
    );
    const initial = await readFile(
        join(
            serviceDirectory,
            "database/flyway/V0082.1__track_ranking_scoring_inputs.sql",
        ),
        "utf8",
    );
    const replacements = [
        { text: invalidation, name: "mark_ranking_scoring_input_dirty" },
        {
            text: initial,
            name: "mark_ranking_scoring_input_dirty_from_inserted_comparisons",
        },
        {
            text: invalidation,
            name: "mark_ranking_scoring_input_dirty_from_updated_comparisons",
        },
        {
            text: invalidation,
            name: "mark_ranking_scoring_input_dirty_from_deleted_comparisons",
        },
    ].map(({ text, name }) => {
        const match = new RegExp(
            `CREATE(?: OR REPLACE)? FUNCTION ${name}\\([^]*?\\$\\$;`,
        ).exec(text);
        if (match === null)
            throw new Error(`Missing historical scoring function: ${name}`);
        return match[0]
            .replace(/^CREATE FUNCTION/, "CREATE OR REPLACE FUNCTION")
            .replaceAll("maxdiff_result_id", "comparison_response_id")
            .replaceAll("maxdiff_result", "comparison_response")
            .replaceAll("'ranking'", "'prioritizing'");
    });
    const replay = boundedReplay(
        body(await read("prepare-realtime-retention-contract.sql")),
    );
    const separator = `\n${delimiter}\n`;
    const phases = [
        phase({
            name: baseName,
            // New enum labels must commit before even an inline new-table CHECK uses them.
            sql: enumAdditions.join(separator),
        }),
        phase({
            name: "V0120.1__expand_activity_schema.sql",
            sql: [
                ...expand,
                ...replacements,
                body(await read("prepare-ranking-account-source-contract.sql")),
            ].join(separator),
        }),
        phase({
            name: "V0120.2__build_existing_indexes.sql",
            sql: onlineIndexes.join(separator),
            transactional: false,
        }),
        phase({
            name: "V0120.3__backfill_activity_data.sql",
            sql: [
                boundedUpdates({
                    sql: body(
                        await read("prepare-organization-role-backfill.sql"),
                    ),
                    prefix: "agora_backfill_organization_roles",
                    expected: 1,
                }),
                boundedUpdates({
                    prefix: "agora_backfill_comparison_subtypes",
                    expected: 1,
                    sql: `UPDATE conversation SET prioritization_type = 'comparisons'
WHERE conversation_type = 'prioritizing' AND ranking_config_id IS NOT NULL
  AND prioritization_type IS NULL;`,
                }),
                boundedOwnership(
                    body(await read("repair-guest-merge-vote-ownership.sql")),
                ),
                boundedUpdates({
                    sql: body(
                        await read("prepare-deletion-intent-backfill.sql"),
                    ),
                    prefix: "agora_backfill_deletion_intent",
                    expected: 6,
                }),
                replay.backfill,
                boundedLiveRefresh(
                    body(
                        await read("refresh-deleted-account-live-inputs.sql"),
                    ).replace(
                        ",\n        analysis_invalidation_generation = config.analysis_data_generation + 1",
                        "",
                    ),
                ),
            ].join(separator),
            transactional: false,
        }),
        phase({
            name: "V0120.4__enforce_coordinated_constraints.sql",
            sql: `ALTER TABLE organization_membership ADD CONSTRAINT organization_membership_role_required
    CHECK (role IS NOT NULL) NOT VALID;

${constraints.join(separator)}`,
        }),
        phase({
            name: "V0120.5__validate_coordinated_constraints.sql",
            sql: [
                "ALTER TABLE organization_membership VALIDATE CONSTRAINT organization_membership_role_required;",
                ...validations,
                // Take the stronger lock only after all scans. The validated CHECK proves NOT NULL.
                "ALTER TABLE organization_membership ALTER COLUMN role SET NOT NULL;",
                "ALTER TABLE organization_membership DROP CONSTRAINT organization_membership_role_required;",
            ].join(separator),
        }),
        phase({
            name: "V0120.6__install_governance_and_retention_guards.sql",
            sql: [
                `-- Deferred triggers protect new mutations, not preexisting orphan rows.
DO $$
BEGIN
    IF EXISTS (
        SELECT FROM organization o WHERE o.deleted_at IS NULL AND NOT EXISTS (
            SELECT FROM organization_membership m JOIN "user" u ON u.id = m.user_id
            WHERE m.organization_id = o.id AND m.deleted_at IS NULL
              AND m.role = 'admin' AND NOT u.is_deleted
        )
    ) THEN RAISE EXCEPTION 'Reconcile active organizations without an active Admin before governance rollout'; END IF;
    IF EXISTS (
        SELECT FROM project p WHERE p.deleted_at IS NULL AND NOT EXISTS (
            SELECT FROM project_organization_ownership po JOIN organization o ON o.id = po.organization_id
            WHERE po.project_id = p.id AND po.deleted_at IS NULL AND o.deleted_at IS NULL
        )
    ) THEN RAISE EXCEPTION 'Reconcile active projects without an active owner before governance rollout'; END IF;
END;
$$;`,
                body(await read("prepare-organization-governance.sql")),
                replay.guard,
                body(await read("prepare-participant-unlink-contract.sql")),
                body(await read("prepare-device-retirement-contract.sql")),
                body(await read("prepare-comparison-retention-contract.sql")),
                body(await read("prepare-polis-retention-contract.sql")),
                body(
                    await read(
                        "prepare-retained-participant-eligibility-contract.sql",
                    ),
                ),
            ].join(separator),
        }),
    ];
    return packagePhases({ source, sourceSha256, phases });
}

/** @param {{ source: string, sourceSha256: string, phases: ReturnType<typeof phase>[] }} plan */
function packagePhases(plan) {
    return {
        ...plan,
        artifacts: plan.phases.flatMap((item) => [
            { name: item.name, sql: item.sql },
            ...(item.transactional
                ? []
                : [
                      {
                          name: `${item.name}.conf`,
                          sql: "executeInTransaction=false\n",
                      },
                  ]),
        ]),
    };
}

if (
    process.argv[1] !== undefined &&
    resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    const serviceDirectory = fileURLToPath(new URL("../", import.meta.url));
    const coexistence = process.argv.includes("--coexistence")
        ? await buildCoexistencePhases({ serviceDirectory })
        : undefined;
    const plan = coexistence
        ? packagePhases({
              ...coexistence,
              phases: coexistence.phases.map(phase),
          })
        : await buildCoordinatedMigrations({ serviceDirectory });
    // Never overwrite a hand-adjusted phase or an unrelated Flyway migration.
    assertDeploymentLayout({
        source: plan.source,
        files: plan.artifacts,
        existing: await readdir(join(serviceDirectory, "database/flyway")),
    });
    const version = plan.phases[0].name.split("__")[0];
    const previous = reviewedMigrations.find((item) =>
        item.files[0].name.startsWith(`${version}__`),
    );
    // Removing the old manifest entry while its draft is still present
    // would let the next copy allocate a new version for the unsplit SQL.
    if (
        previous &&
        previous.source !== plan.source &&
        (await readdir(join(serviceDirectory, "drizzle"))).includes(
            previous.source,
        )
    ) {
        throw new Error(
            `Archive superseded Drizzle source before staging: ${previous.source}`,
        );
    }
    for (const item of plan.artifacts) {
        try {
            const target = join(serviceDirectory, "database/flyway", item.name);
            if (!(await lstat(target)).isFile()) {
                throw new Error(`Refusing non-regular migration ${item.name}`);
            }
            const existing = await readFile(
                join(serviceDirectory, "database/flyway", item.name),
                "utf8",
            );
            const prior = reviewedMigrations
                .flatMap((migration) => migration.files)
                .find((file) => file.name === item.name);
            if (
                existing !== item.sql &&
                !(
                    item.name === plan.phases[0].name &&
                    hash(existing) === plan.sourceSha256
                ) &&
                (prior === undefined || hash(existing) !== prior.sha256)
            ) {
                throw new Error(
                    `Refusing to overwrite modified migration ${item.name}`,
                );
            }
        } catch (error) {
            if (
                !(
                    error instanceof Error &&
                    "code" in error &&
                    error.code === "ENOENT"
                )
            )
                throw error;
        }
    }
    if (process.argv.includes("--write")) {
        for (const item of plan.artifacts)
            await writeFile(
                join(serviceDirectory, "database/flyway", item.name),
                item.sql,
                "utf8",
            );
        const manifest = [
            {
                source: plan.source,
                sourceSha256: plan.sourceSha256,
                files: plan.artifacts.map((item) => ({
                    name: item.name,
                    sha256: hash(item.sql),
                })),
            },
            ...reviewedMigrations.filter((item) => item !== previous),
        ].sort((a, b) => b.source.localeCompare(a.source));
        await writeFile(
            join(serviceDirectory, "scripts/reviewed_drizzle_migrations.mjs"),
            `// Generated by stage_coordinated_migration.mjs; do not edit phase hashes by hand.\nexport const reviewedMigrations = ${JSON.stringify(manifest, null, 4)};\n`,
        );
    }
    for (const item of plan.phases) console.info(item.name);
}
