import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { and, eq, gt, or, isNotNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import { deletionRestoreJournalEntrySchema } from "@/shared-backend/deletionRestoreJournal.js";
import { acceptedAccountDeletion } from "@/shared-backend/accountPurgeEligibility.js";
import {
    accountPurgeTaskTable as task,
    userTable as account,
} from "@/shared-backend/schema.js";
import { deleteUserAccount } from "./account.js";

interface Acceptance {
    acceptedAt: Date;
    journalEntryId: string;
}
type Inventory = Map<string, Acceptance>;

// Match the independently pinned sha256sum manifest, including the volume ID.
// Validate the entire inventory before touching a single restored account.
export async function readAccountInventory({
    directory,
    journalId,
    manifestDigest,
}: {
    directory: string;
    journalId: string;
    manifestDigest: string;
}): Promise<Inventory> {
    const inventory: Inventory = new Map();
    const digest = createHash("sha256");
    const files = await readdir(directory, { withFileTypes: true });
    for (const file of files.sort((a, b) =>
        Buffer.compare(Buffer.from(a.name), Buffer.from(b.name)),
    )) {
        if (!file.isFile()) throw new Error("Unexpected journal object");
        const bytes = await readFile(join(directory, file.name));
        digest.update(
            `${createHash("sha256").update(bytes).digest("hex")}  ${file.name}\n`,
        );
        if (file.name === ".journal-id") {
            if (bytes.toString().trim() !== journalId)
                throw new Error("Wrong journal");
            continue;
        }
        const entry = deletionRestoreJournalEntrySchema.parse(
            JSON.parse(bytes.toString(), (key, value: unknown) =>
                ["occurredAt", "purgeEligibleAt", "retainUntil"].includes(key)
                    ? new Date(z.iso.datetime().parse(value))
                    : value,
            ),
        );
        if (
            file.name !== `${entry.id}.json` ||
            entry.action !== "hide" ||
            entry.subject.kind !== "account" ||
            inventory.has(entry.subject.id) ||
            entry.purgeEligibleAt?.getTime() !== entry.occurredAt.getTime() ||
            entry.occurredAt.getTime() > Date.now() ||
            entry.retainUntil.getTime() - entry.occurredAt.getTime() <
                45 * 86400_000
        ) {
            throw new Error("Invalid account journal");
        }
        inventory.set(entry.subject.id, {
            acceptedAt: entry.occurredAt,
            journalEntryId: entry.id,
        });
    }
    if (
        !files.some((f) => f.name === ".journal-id") ||
        !inventory.size ||
        digest.digest("hex") !== manifestDigest
    ) {
        throw new Error("Incomplete account journal");
    }
    return inventory;
}

// The source must be quiescent and current through the incident cut. A dump
// alone cannot attest that later, not-yet-journaled requests were captured.
async function checkCoverage({
    db,
    inventory,
}: {
    db: PostgresJsDatabase;
    inventory: Inventory;
}) {
    let after: string | undefined;
    for (;;) {
        const rows = await db
            .select({
                id: account.id,
                at: account.deletionRequestedAt,
                entry: task.journalEntryId,
            })
            .from(account)
            .leftJoin(task, eq(task.userId, account.id))
            .where(
                and(
                    or(acceptedAccountDeletion(), isNotNull(task.userId)),
                    after === undefined ? undefined : gt(account.id, after),
                ),
            )
            .orderBy(account.id)
            .limit(500);
        if (!rows.length) return;
        for (const row of rows) {
            const event = inventory.get(row.id);
            if (
                !event ||
                event.acceptedAt.getTime() !== row.at?.getTime() ||
                event.journalEntryId !== row.entry
            ) {
                throw new Error("Unjournaled deletion");
            }
            after = row.id;
        }
    }
}

export async function fenceAccountRestore({
    db,
    inventory,
    mode,
}: {
    db: PostgresJsDatabase;
    inventory: Inventory;
    mode: "check-source" | "replay" | "verify";
}) {
    await checkCoverage({ db, inventory });
    for (const [userId, replay] of inventory) {
        const row = (
            await db
                .select({
                    deleted: account.isDeleted,
                    reason: account.deletionReason,
                })
                .from(account)
                .where(eq(account.id, userId))
        ).at(0);
        if (!row) continue;
        if (mode === "verify")
            throw new Error("Restored deletion still present");
        if (row.deleted && row.reason === "account_deletion") continue;
        if (row.deleted || mode !== "replay")
            throw new Error("Conflicting account history");
        // In an older backup a replacement Admin may not exist yet. Fail
        // closed; do not override governance or silently expose the account.
        const result = await deleteUserAccount({ db, userId, replay });
        if (!result.success)
            throw new Error("Restore requires governance reconciliation");
    }
}
