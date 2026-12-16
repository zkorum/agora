// @ts-check
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { boundedJob } from "./coordinated_migration_batches.mjs";

// This is a deployment split of one reviewed Drizzle delta, not a SQL parser.
const source = "20261213013111_coexistence";
const sourceSha256 =
    "4b6f7675785018aaa40a671fd4ded9e2a4ffa5870f8246a796db15e638fd859a";
const separator = "\n--> statement-breakpoint\n";

// The two pinned drafts introduce then remove the same recovery schema.
// Skip both halves, including both rebuilds of the released active indexes.
/** @param {string} sql */
export function isUnpublishedRecoveryOperation(sql) {
    return (
        /^ALTER TABLE "\w+" (?:ADD|DROP) COLUMN "(?:recoverable_until|retired_for_account_deletion_at|reserved_for_recovery)"/.test(
            sql,
        ) ||
        /^ALTER TABLE "\w+" (?:ADD|DROP) CONSTRAINT "(?:user_recovery_lifecycle_check|(?:organization|project)_account_retirement_check|(?:email|phone|zk_passport)_recovery_reservation_check)"/.test(
            sql,
        ) ||
        /^(?:DROP|CREATE UNIQUE) INDEX "(?:email|phone_hash|zk_passport_nullifier)_active_unique"/.test(
            sql,
        )
    );
}

/** @param {{ serviceDirectory: string }} options */
export async function readCoexistenceDraft({ serviceDirectory }) {
    const draft = await readFile(
        join(serviceDirectory, "drizzle", source, "migration.sql"),
        "utf8",
    );
    if (createHash("sha256").update(draft).digest("hex") !== sourceSha256)
        throw new Error("Review the changed coexistence draft before staging.");

    // V0120 creates mapping_generation. Use the final generated check there
    // instead of installing a provisional constraint and replacing it here.
    const change =
        /ALTER TABLE "mapping_generation" DROP CONSTRAINT "mapping_generation_failure_check", ADD (CONSTRAINT "mapping_generation_failure_check" CHECK [^;]+);/;
    const mappingCheck = change.exec(draft)?.[1];
    if (!mappingCheck) throw new Error("Missing Mapping failure constraint.");
    return { draft: draft.replace(change, ""), mappingCheck };
}

// No project IDs have been shared yet. Keep the first assignment (including
// committed batches on retry) and redraw only collisions before the unique build.
const resolveProjectCollisions = `DO $$
BEGIN
    FOR attempt IN 1..5 LOOP
        WITH duplicates AS (
            SELECT slug_id, min(id) AS retained_id FROM project
            GROUP BY slug_id HAVING count(*) > 1
        )
        UPDATE project p SET slug_id = DEFAULT
        FROM duplicates d WHERE p.slug_id = d.slug_id AND p.id <> d.retained_id;
        IF NOT FOUND THEN RETURN; END IF;
    END LOOP;
    RAISE EXCEPTION 'Repeated project identifier collisions';
END $$;`;

/** @param {{ serviceDirectory: string }} options */
export async function buildCoexistencePhases({ serviceDirectory }) {
    const { draft } = await readCoexistenceDraft({ serviceDirectory });
    // These are empty throughout the drained upgrade. V0120 introduced
    // the last four; only V0118.2 tables need online builds and bounded fills.
    const empty = new Set([
        ...Array.from(draft.matchAll(/CREATE TABLE "(\w+)"/g), (m) => m[1]),
        "conversation_draft",
        "gathering_response",
        "organization_invitation",
        "project_survey_question_identity",
    ]);
    let omittedSelections = 0;
    let omittedRecovery = 0;
    const expand = [];
    const fill = [];
    const indexes = [];
    const attach = [];
    const relax = [];
    const validate = [];
    const finalize = [];
    for (const statement of draft.split("--> statement-breakpoint")) {
        const sql = statement.trim();
        if (!sql) continue;
        if (isUnpublishedRecoveryOperation(sql)) {
            omittedRecovery++;
            continue;
        }
        // The coordinated package omits the corresponding CREATE and FK.
        const removedTable = /^DROP\s+TABLE\s+"(\w+)";$/.exec(sql)?.[1];
        if (removedTable) {
            if (removedTable !== "analysis_survey_choice")
                throw new Error(`Unexpected table retirement: ${removedTable}`);
            omittedSelections++;
            continue;
        }
        const table = /^ALTER TABLE "(\w+)"/.exec(sql)?.[1];
        // V0120 skips the provisional membership-only index. Build both
        // final invitation indexes here, once the ownership columns exist.
        if (sql === 'DROP INDEX "organization_invitation_pending_unique";')
            continue;
        // Keep shared artifacts unique until the narrower index is valid.
        // Swap in the transactional phase so a failed build is always retryable.
        const shared = "conversation_export_artifact_shared_unique";
        if (sql === `DROP INDEX "${shared}";`) continue;
        if (sql.startsWith(`CREATE UNIQUE INDEX "${shared}"`)) {
            indexes.push(
                sql.replace(
                    `INDEX "${shared}"`,
                    `INDEX CONCURRENTLY "${shared}__v0125"`,
                ),
            );
            attach.push(
                `DROP INDEX "${shared}";`,
                `ALTER INDEX "${shared}__v0125" RENAME TO "${shared}";`,
            );
            continue;
        }
        const indexTable = /^CREATE (?:UNIQUE )?INDEX "\w+" ON "(\w+)"/.exec(
            sql,
        )?.[1];
        if (indexTable && !empty.has(indexTable)) {
            indexes.push(sql.replace("INDEX ", "INDEX CONCURRENTLY "));
            continue;
        }
        if (!table) {
            expand.push(sql);
            continue;
        }
        // Install the replacement destination/actor checks in the same commit.
        if (sql.endsWith(" DROP NOT NULL;")) {
            relax.push(sql);
            continue;
        }
        const slug =
            /ADD COLUMN "(\w+)" (varchar\((?:7|22)\)) DEFAULT (.+) NOT NULL;/.exec(
                sql,
            );
        if (slug && !empty.has(table)) {
            // A volatile default on ADD COLUMN would rewrite the whole table.
            const [, column, type, expression] = slug;
            const target = `ALTER TABLE "${table}"`;
            const proof = `"${table}_${column}_present"`;
            expand.push(
                `${target} ADD COLUMN "${column}" ${type};`,
                `${target} ALTER COLUMN "${column}" SET DEFAULT ${expression};`,
            );
            fill.push(
                boundedJob({
                    name: `agora_fill_${table}_${column}`,
                    table,
                    sql: `UPDATE "${table}" SET "${column}" = DEFAULT
        WHERE id BETWEEN mb_lower AND mb_boundary AND "${column}" IS NULL;`,
                }),
            );
            attach.push(
                `${target} ADD CONSTRAINT ${proof} CHECK ("${column}" IS NOT NULL) NOT VALID;`,
            );
            validate.push(`${target} VALIDATE CONSTRAINT ${proof};`);
            finalize.push(
                `${target} ALTER COLUMN "${column}" SET NOT NULL;`,
                `${target} DROP CONSTRAINT ${proof};`,
            );
            continue;
        }
        const unique = /ADD CONSTRAINT "(\w+)" UNIQUE(\(.+\));/.exec(sql);
        if (unique && !empty.has(table)) {
            const [, name, columns] = unique;
            indexes.push(
                `CREATE UNIQUE INDEX CONCURRENTLY "${name}" ON "${table}" ${columns};`,
            );
            attach.push(
                `ALTER TABLE "${table}" ADD CONSTRAINT "${name}" UNIQUE USING INDEX "${name}";`,
            );
            continue;
        }
        const constraint = /ADD CONSTRAINT "(\w+)" (?:FOREIGN KEY|CHECK) /.exec(
            sql,
        );
        if (constraint) {
            // New foreign keys may reference one of the unique indexes above.
            if (empty.has(table)) attach.push(sql);
            else {
                attach.push(sql.replace(/;$/, " NOT VALID;"));
                validate.push(
                    `ALTER TABLE "${table}" VALIDATE CONSTRAINT "${constraint[1]}";`,
                );
            }
            continue;
        }
        expand.push(sql);
    }
    if (
        omittedSelections !== 1 ||
        omittedRecovery !== 18 ||
        fill.length !== 5 ||
        indexes.length !== 18
    )
        throw new Error("Unexpected coexistence deployment operations.");
    return {
        source,
        sourceSha256,
        phases: [
            { name: `V0125__${source}.sql`, sql: expand.join(separator) },
            {
                name: "V0125.1__fill_public_identifiers.sql",
                sql: [...fill, resolveProjectCollisions].join(separator),
                transactional: false,
            },
            {
                name: "V0125.2__build_coexistence_indexes.sql",
                sql: indexes.join(separator),
                transactional: false,
            },
            {
                name: "V0125.3__install_coexistence_constraints.sql",
                sql: [...attach, ...relax].join(separator),
            },
            {
                name: "V0125.4__validate_coexistence_constraints.sql",
                sql: validate.join(separator),
            },
            {
                name: "V0125.5__require_public_identifiers.sql",
                sql: finalize.join(separator),
            },
        ],
    };
}
