import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { and, eq, gt, inArray, or, isNotNull } from "drizzle-orm";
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
    reason: "account_deletion" | "guest_merge";
    acceptedAt: Date;
    journalEntryId: string;
}
type Inventory = Map<string, Acceptance>;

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
            (entry.action !== "hide" && entry.action !== "guest_merge") ||
            entry.subject.kind !== "account" ||
            inventory.has(entry.subject.id.toLowerCase()) ||
            entry.purgeEligibleAt?.getTime() !== entry.occurredAt.getTime() ||
            entry.occurredAt.getTime() > Date.now() ||
            entry.retainUntil.getTime() - entry.occurredAt.getTime() <
                45 * 86400_000
        ) {
            throw new Error("Invalid account journal");
        }
        inventory.set(entry.subject.id.toLowerCase(), {
            reason:
                entry.action === "guest_merge"
                    ? "guest_merge"
                    : "account_deletion",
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
                reason: account.deletionReason,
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
                event?.reason !== row.reason ||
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
    const entries = [...inventory].sort(
        ([, a], [, b]) =>
            Number(b.reason === "guest_merge") -
            Number(a.reason === "guest_merge"),
    );
    for (let offset = 0; offset < entries.length; offset += 500) {
        const page = entries.slice(offset, offset + 500);
        const rows = await db
            .select({
                id: account.id,
                deleted: account.isDeleted,
                reason: account.deletionReason,
                acceptedAt: account.deletionRequestedAt,
            })
            .from(account)
            .where(
                inArray(
                    account.id,
                    page.map(([id]) => id),
                ),
            );
        if (mode === "verify" && rows.length)
            throw new Error("Restored deletion still present");
        const accounts = new Map(rows.map((row) => [row.id, row]));
        for (const [userId, replay] of page) {
            const row = accounts.get(userId.toLowerCase());
            if (!row) continue;
            if (row.deleted && row.reason === replay.reason && row.acceptedAt)
                continue;
            if (replay.reason === "guest_merge")
                throw new Error("Restore requires the committed guest merge");
            if (row.deleted || mode !== "replay")
                throw new Error("Conflicting account history");
            const result = await deleteUserAccount({ db, userId, replay });
            if (!result.success)
                throw new Error("Restore requires governance reconciliation");
        }
    }
}
