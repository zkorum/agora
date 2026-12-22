import { httpErrors } from "@fastify/sensible";
import { and, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import type { PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationExportGenerationTable,
    conversationExportRequestTable,
} from "@/shared-backend/schema.js";
import { cleanupExportObjects } from "./storage.js";

interface DeleteConversationExportParams {
    db: PostgresDatabase;
    exportSlugId: string;
}

export async function deleteConversationExport({
    db,
    exportSlugId,
}: DeleteConversationExportParams): Promise<void> {
    await db.transaction(async (tx) => {
        const requests = await tx
            .select({
                id: conversationExportRequestTable.id,
                generationId: conversationExportRequestTable.generationId,
                status: conversationExportRequestTable.status,
                deletedAt: conversationExportRequestTable.deletedAt,
            })
            .from(conversationExportRequestTable)
            .where(eq(conversationExportRequestTable.slugId, exportSlugId))
            .limit(1)
            .for("update");

        if (requests.length === 0) {
            throw httpErrors.notFound("Export not found");
        }

        const request = requests[0];
        if (request.deletedAt !== null) {
            return;
        }

        if (request.status === "processing") {
            throw httpErrors.badRequest(
                "Cannot delete export while it is still processing",
            );
        }

        const now = new Date();
        await tx
            .update(conversationExportRequestTable)
            .set({ deletedAt: now, updatedAt: now })
            .where(eq(conversationExportRequestTable.id, request.id));
        await cleanupExportObjects({
            db: tx,
            mode: "queue",
            generationId: request.generationId,
        });
    });
}

async function cleanupExpiredExports(db: PostgresDatabase): Promise<void> {
    const now = new Date();
    const expiredRequestIds = getPrimaryDatabase(db)
        .select({ id: conversationExportRequestTable.id })
        .from(conversationExportRequestTable)
        .where(
            and(
                lte(conversationExportRequestTable.expiresAt, now),
                isNull(conversationExportRequestTable.deletedAt),
            ),
        )
        .orderBy(
            conversationExportRequestTable.expiresAt,
            conversationExportRequestTable.id,
        )
        .limit(1000);
    await db
        .update(conversationExportRequestTable)
        .set({
            deletedAt: conversationExportRequestTable.expiresAt,
            updatedAt: now,
        })
        .where(
            and(
                inArray(conversationExportRequestTable.id, expiredRequestIds),
                isNull(conversationExportRequestTable.deletedAt),
            ),
        );

    await cleanupExportObjects({ db, mode: "execute" });
}

interface DeleteAllConversationExportsParams {
    db: PostgresDatabase;
    conversationId: number;
}

export async function deleteAllConversationExports({
    db,
    conversationId,
}: DeleteAllConversationExportsParams): Promise<number> {
    const now = new Date();
    return await db.transaction(async (tx) => {
        await tx.execute(
            sql`SELECT pg_advisory_xact_lock(${conversationId}::bigint)`,
        );
        // Same lock order as publication: generation, then request. S3 runs after commit.
        await tx
            .update(conversationExportGenerationTable)
            .set({
                status: "failed",
                failureReason: "processing_error",
                failedAt: now,
                leaseToken: null,
                leaseExpiresAt: null,
                updatedAt: now,
            })
            .where(
                and(
                    eq(
                        conversationExportGenerationTable.conversationId,
                        conversationId,
                    ),
                    inArray(conversationExportGenerationTable.status, [
                        "collecting",
                        "queued",
                        "processing",
                    ]),
                ),
            );
        const changed = await tx
            .update(conversationExportRequestTable)
            .set({ deletedAt: now, updatedAt: now })
            .where(
                and(
                    eq(
                        conversationExportRequestTable.conversationId,
                        conversationId,
                    ),
                    isNull(conversationExportRequestTable.deletedAt),
                ),
            );
        await cleanupExportObjects({ db: tx, mode: "queue", conversationId });
        return changed.count;
    });
}

export function startExportCleanup(db: PostgresDatabase): () => Promise<void> {
    let inProgress: Promise<void> | undefined;
    async function sweep(): Promise<void> {
        try {
            await cleanupExpiredExports(db);
        } catch (error) {
            logApiError({
                logger: log,
                level: "error",
                event: { event: "application_error", failure: "exportCleanup" },
                error,
            });
        } finally {
            inProgress = undefined;
        }
    }
    function tick(): void {
        inProgress ??= sweep();
    }
    tick();
    const timer = setInterval(tick, 60 * 60 * 1000);
    timer.unref();
    return async () => {
        clearInterval(timer);
        await inProgress;
    };
}
