// @ts-check
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { boundedJob } from "./coordinated_migration_batches.mjs";

// This is a deployment split of one reviewed Drizzle delta, not a SQL parser.
const source = "20261213013111_coexistence";
const sourceSha256 =
    "fbb1f35573fe4af44c8ada750dd749e82635d5550e04de89fa2c9d392aa4b16f";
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
export async function buildCoexistencePhases({ serviceDirectory }) {
    const draft = await readFile(
        join(serviceDirectory, "drizzle", source, "migration.sql"),
        "utf8",
    );
    if (createHash("sha256").update(draft).digest("hex") !== sourceSha256)
        throw new Error("Review the changed coexistence draft before staging.");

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
            /ADD COLUMN "(\w+)" (varchar\(22\)) DEFAULT (.+) NOT NULL;/.exec(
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
        fill.length !== 6 ||
        indexes.length !== 19
    )
        throw new Error("Unexpected coexistence deployment operations.");
    return {
        source,
        sourceSha256,
        phases: [
            { name: `V0125__${source}.sql`, sql: expand.join(separator) },
            {
                name: "V0125.1__fill_public_identifiers.sql",
                sql: fill.join(separator),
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
