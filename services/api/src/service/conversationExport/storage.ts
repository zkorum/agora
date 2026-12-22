import { randomUUID } from "node:crypto";
import {
    and,
    eq,
    gt,
    isNotNull,
    isNull,
    lte,
    max,
    ne,
    notExists,
    or,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationExportArtifactTable as artifact,
    conversationExportGenerationTable as generation,
    conversationExportObjectTable as object,
    conversationExportRequestFileTable as requestFile,
    conversationExportRequestTable as request,
    conversationTable,
    projectTable,
    userTable,
} from "@/shared-backend/schema.js";
import { deleteFromS3 } from "../s3.js";
import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";

// Lease/expiry decisions use PostgreSQL time so application clock skew cannot
// extend access. Drizzle predicates compose the remaining clock, interval and
// earliest-deadline expressions; those functions have no Drizzle equivalents.
// Lifecycle columns are UTC timestamp-without-time-zone, including comparisons.
const utcNow = sql`(clock_timestamp() AT TIME ZONE 'UTC')`;

type ExportObjectCleanup =
    | { mode: "execute" }
    | { mode: "queue"; generationId: number }
    | { mode: "queue"; conversationId: number };

export async function cleanupExportObjects(
    params: ExportObjectCleanup & {
        db: PostgresJsDatabase;
        limit?: number;
    },
): Promise<{ queued: number; deleted: number; failed: number }> {
    const { db, limit = 100, mode } = params;
    const primary = getPrimaryDatabase(db);
    const scope =
        mode === "execute"
            ? undefined
            : "generationId" in params
              ? eq(generation.id, params.generationId)
              : eq(generation.conversationId, params.conversationId);
    const activeReferences = primary
        .select({ id: request.id })
        .from(requestFile)
        .innerJoin(request, eq(request.id, requestFile.requestId))
        .innerJoin(
            userTable,
            and(
                eq(userTable.id, request.userId),
                eq(userTable.isDeleted, false),
            ),
        )
        .where(
            and(
                eq(requestFile.artifactId, artifact.id),
                isNull(request.deletedAt),
                gt(request.expiresAt, utcNow),
                or(
                    eq(request.status, "processing"),
                    eq(request.status, "completed"),
                ),
            ),
        );
    const eligibility = or(
        isNotNull(object.cleanupRequestedAt),
        notExists(activeReferences),
        lte(sql`${generation.createdAt} + interval '30 days'`, utcNow),
        isNull(conversationTable.currentContentId),
        isNotNull(conversationTable.deletedAt),
        isNotNull(projectTable.deletedAt),
        and(
            isNotNull(object.uploadFinishedAt),
            or(isNull(artifact.s3Key), ne(artifact.s3Key, object.s3Key)),
        ),
        and(
            isNull(object.uploadFinishedAt),
            lte(object.uploadExpiresAt, utcNow),
        ),
    );
    const referenceDeadline = primary
        .select({
            at: max(
                sql`least(coalesce(${request.deletedAt}, ${request.expiresAt}), ${request.expiresAt}, ${userTable.deletedAt})`,
            ).as("reference_deadline"),
        })
        .from(requestFile)
        .innerJoin(request, eq(request.id, requestFile.requestId))
        .leftJoin(userTable, eq(userTable.id, request.userId))
        .where(eq(requestFile.artifactId, artifact.id));
    const eligibleObjects = primary
        .select({
            id: object.id,
            lastDeleteAttemptAt: object.lastDeleteAttemptAt,
            // Use the earliest known deadline; retries keep the first eligible timestamp.
            eligibleAt:
                sql<Date>`least(${utcNow}, ${generation.createdAt} + interval '30 days', ${projectTable.deletedAt}, ${conversationTable.deletedAt}, ${object.cleanupRequestedAt}, (${referenceDeadline}))`
                    .mapWith(object.uploadExpiresAt)
                    .as("eligible_at"),
        })
        .from(object)
        .innerJoin(artifact, eq(artifact.id, object.artifactId))
        .innerJoin(generation, eq(generation.id, artifact.generationId))
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, generation.conversationId),
        )
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .where(
            and(
                isNull(object.objectDeletedAt),
                scope,
                // A queue-only sweep must advance past work it already registered.
                mode === "queue"
                    ? isNull(object.cleanupRequestedAt)
                    : undefined,
                mode === "queue" ? notExists(activeReferences) : eligibility,
                or(
                    isNotNull(object.uploadFinishedAt),
                    lte(object.uploadExpiresAt, utcNow),
                ),
                or(
                    isNull(object.leaseExpiresAt),
                    lte(object.leaseExpiresAt, utcNow),
                ),
            ),
        )
        .as("eligible_export_objects");
    const batch = primary
        .select()
        .from(eligibleObjects)
        // Give untouched work priority over repeated failures in earlier IDs.
        .orderBy(
            sql`${eligibleObjects.lastDeleteAttemptAt} ASC NULLS FIRST`,
            eligibleObjects.id,
        )
        .limit(limit);
    // On the deletion path mark a bounded set in the caller's transaction.
    // The periodic sweep independently discovers any remainder.
    if (mode === "queue") {
        const pending = batch.as("pending_export_cleanup");
        const updated = await primary
            .update(object)
            .set({ cleanupRequestedAt: sql`${pending.eligibleAt}` })
            .from(pending)
            .where(
                and(
                    eq(object.id, pending.id),
                    isNull(object.cleanupRequestedAt),
                    isNull(object.objectDeletedAt),
                ),
            );
        return { queued: updated.count, deleted: 0, failed: 0 };
    }
    const candidates = await batch;
    let deleted = 0;
    let failed = 0;
    let queued = 0;
    for (const candidate of candidates) {
        const token = randomUUID();
        const claimed = await primary.transaction(async (tx) => {
            // A heartbeat or publication may have changed the upload since discovery.
            // Recheck on a fresh statement after locking only that object.
            const locked = await tx
                .select({ id: object.id })
                .from(object)
                .where(eq(object.id, candidate.id))
                .for("update", { skipLocked: true });
            if (locked.length === 0) return [];
            return await tx
                .update(object)
                .set({
                    cleanupRequestedAt: sql`coalesce(${object.cleanupRequestedAt}, ${eligibleObjects.eligibleAt})`,
                    leaseToken: token,
                    leaseExpiresAt: sql`${utcNow} + interval '2 minutes'`,
                    deleteAttempts: sql`${object.deleteAttempts} + 1`,
                    lastDeleteAttemptAt: utcNow,
                })
                .from(eligibleObjects)
                .where(
                    and(
                        eq(object.id, candidate.id),
                        eq(object.id, eligibleObjects.id),
                        isNull(object.objectDeletedAt),
                        or(
                            isNull(object.leaseExpiresAt),
                            lte(object.leaseExpiresAt, utcNow),
                        ),
                    ),
                )
                .returning();
        });
        const work = claimed.at(0);
        if (work === undefined) continue;
        queued += 1;
        try {
            await deleteFromS3({
                s3Key: work.s3Key,
                bucketName: work.bucketName,
                region: work.region,
            });
        } catch (error: unknown) {
            logApiError({
                logger: log,
                level: "error",
                event: {
                    event: "application_error",
                    failure: "exportObjectCleanup",
                },
                error,
            });
            failed += 1;
            await primary
                .update(object)
                .set({ leaseToken: null, leaseExpiresAt: null })
                .where(
                    and(eq(object.id, work.id), eq(object.leaseToken, token)),
                );
            continue;
        }
        await primary.transaction(async (tx) => {
            const acknowledged = await tx
                .update(object)
                .set({
                    objectDeletedAt: utcNow,
                    leaseToken: null,
                    leaseExpiresAt: null,
                })
                .where(
                    and(
                        eq(object.id, work.id),
                        eq(object.leaseToken, token),
                        gt(object.leaseExpiresAt, utcNow),
                    ),
                )
                .returning({ id: object.id });
            if (acknowledged.length === 0) return;
            await tx
                .update(artifact)
                .set({ s3Key: null, fileSize: null })
                .where(
                    and(
                        eq(artifact.id, work.artifactId),
                        eq(artifact.s3Key, work.s3Key),
                    ),
                );
            deleted += 1;
        });
    }
    return { queued, deleted, failed };
}
