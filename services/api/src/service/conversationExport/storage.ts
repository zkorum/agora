import { randomUUID } from "node:crypto";
import {
    and,
    eq,
    exists,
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
import {
    getPrimaryDatabase,
} from "@/shared-backend/db.js";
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

export async function cleanupExportObjects({
    db,
    bucketName,
    region,
    limit = 100,
    mode,
}: {
    db: PostgresJsDatabase;
    bucketName: string;
    region: string;
    limit?: number;
    mode: "queue" | "execute";
}): Promise<{ queued: number; deleted: number; failed: number }> {
    const primary = getPrimaryDatabase(db);
    // Legacy addresses must also become durable work before references are cleared.
    const legacy = await primary
        .select({
            artifactId: artifact.id,
            generationAttempt: generation.attempts,
            s3Key: artifact.s3Key,
            updatedAt: artifact.updatedAt,
        })
        .from(artifact)
        .innerJoin(generation, eq(generation.id, artifact.generationId))
        .where(
            and(
                isNotNull(artifact.s3Key),
                notExists(
                    primary
                        .select({ id: object.id })
                        .from(object)
                        .where(
                            and(
                                eq(object.artifactId, artifact.id),
                                eq(object.s3Key, artifact.s3Key),
                            ),
                        ),
                ),
            ),
        )
        .orderBy(artifact.id)
        .limit(limit);
    const legacyObjects = legacy.flatMap((row) =>
        row.s3Key === null
            ? []
            : [
                  {
                      artifactId: row.artifactId,
                      generationAttempt: row.generationAttempt,
                      bucketName,
                      region,
                      s3Key: row.s3Key,
                      uploadExpiresAt: row.updatedAt,
                      uploadFinishedAt: row.updatedAt,
                  },
              ],
    );
    if (legacyObjects.length > 0)
        await primary
            .insert(object)
            .values(legacyObjects)
            .onConflictDoNothing();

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
            conversationId: generation.conversationId,
            lastDeleteAttemptAt: object.lastDeleteAttemptAt,
            // Known expiry/deletion times win; only unknown legacy intent uses
            // discovery time. Retries preserve this first eligible timestamp.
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
                // A queue-only sweep must advance past work it already registered.
                mode === "queue"
                    ? isNull(object.cleanupRequestedAt)
                    : undefined,
                eligibility,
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
    const candidates = await primary
        .select()
        .from(eligibleObjects)
        // Give untouched work priority over repeated failures in earlier IDs.
        .orderBy(
            sql`${eligibleObjects.lastDeleteAttemptAt} ASC NULLS FIRST`,
            eligibleObjects.id,
        )
        .limit(limit);
    let deleted = 0;
    let failed = 0;
    let queued = 0;
    for (const candidate of candidates) {
        const token = randomUUID();
        const claimed = await primary.transaction(async (tx) => {
            await tx
                .select({ id: conversationTable.id })
                .from(conversationTable)
                .where(eq(conversationTable.id, candidate.conversationId))
                .for("no key update");
            return await tx
                .update(object)
                .set({
                    cleanupRequestedAt: sql`coalesce(${object.cleanupRequestedAt}, (${tx.select({ at: eligibleObjects.eligibleAt }).from(eligibleObjects).where(eq(eligibleObjects.id, candidate.id))}))`,
                    ...(mode === "execute"
                        ? {
                              leaseToken: token,
                              leaseExpiresAt: sql`${utcNow} + interval '2 minutes'`,
                              deleteAttempts: sql`${object.deleteAttempts} + 1`,
                              lastDeleteAttemptAt: utcNow,
                          }
                        : {}),
                })
                .where(
                    and(
                        eq(object.id, candidate.id),
                        exists(
                            tx
                                .select({ id: eligibleObjects.id })
                                .from(eligibleObjects)
                                .where(eq(eligibleObjects.id, candidate.id)),
                        ),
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
        if (mode === "queue") continue;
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
                event: { event: "application_error" },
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
