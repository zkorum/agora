import type { PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import {
    and,
    desc,
    eq,
    exists,
    gt,
    inArray,
    isNotNull,
    isNull,
    lte,
    ne,
    notExists,
    or,
    sql,
} from "drizzle-orm";
import { config, log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import { httpErrors } from "@fastify/sensible";
import {
    analysisSnapshotTable,
    conversationExportArtifactTable,
    conversationExportDisclosureTable,
    conversationExportGenerationTable,
    conversationExportRequestFileTable,
    conversationExportRequestTable,
    conversationTable,
    conversationViewSnapshotTable,
    conversationViewSnapshotCheckpointReasonTable,
    opinionModerationTable,
    opinionTable,
    userTable,
} from "@/shared-backend/schema.js";
import { currentOpinionSourceCondition } from "@/shared-backend/opinionEligibility.js";
import { scheduleAnalysisUpdate } from "@/shared-backend/analysisScheduler.js";
import { deleteFromS3 } from "../s3.js";
import type {
    GetConversationExportHistoryResponse,
    RequestConversationExportRequest,
    RequestConversationExportResponse,
} from "@/shared/types/dto.js";
import { enqueueExportStartedNotification } from "./notifications.js";
import { getConversationViewAccessLevelForConversation } from "@/service/conversationAccess.js";
import { generateRandomSlugId } from "@/crypto.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";

const MAX_EXPORTS_PER_CONVERSATION = 7;

interface ConversationExportConversationRecord {
    id: number;
    projectId: number;
    conversationType: typeof conversationTable.$inferSelect.conversationType;
}

async function findConversationRecord({
    db,
    conversationSlugId,
}: {
    db: PostgresDatabase;
    conversationSlugId: string;
}): Promise<ConversationExportConversationRecord | undefined> {
    const conversations = await db
        .select({
            id: conversationTable.id,
            projectId: conversationTable.projectId,
            conversationType: conversationTable.conversationType,
        })
        .from(conversationTable)
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
            ),
        )
        .limit(1);
    return conversations.at(0);
}

function isConversationExportSupported({
    conversation,
}: {
    conversation: ConversationExportConversationRecord;
}): boolean {
    return conversation.conversationType !== "ranking";
}

function assertConversationExportSupported({
    conversation,
}: {
    conversation: ConversationExportConversationRecord;
}): void {
    if (!isConversationExportSupported({ conversation })) {
        throw httpErrors.badRequest(
            "Conversation export is not supported for prioritization conversations",
        );
    }
}

async function hasExportableOpinion({
    db,
    conversationId,
}: {
    db: PostgresDatabase;
    conversationId: number;
}): Promise<boolean> {
    const rows = await db
        .select({ id: opinionTable.id })
        .from(opinionTable)
        .innerJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .leftJoin(
            opinionModerationTable,
            and(
                eq(opinionTable.id, opinionModerationTable.opinionId),
                isNull(opinionModerationTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(opinionTable.conversationId, conversationId),
                currentOpinionSourceCondition(),
                or(
                    isNull(opinionModerationTable.moderationAction),
                    ne(opinionModerationTable.moderationAction, "hide"),
                ),
            ),
        )
        .limit(1);

    if (rows.length !== 0) return true;
    const checkpoints = await db
        .select({
            opinions: conversationViewSnapshotTable.opinionCount,
            votes: conversationViewSnapshotTable.voteCount,
        })
        .from(conversationViewSnapshotTable)
        .where(
            and(
                eq(
                    conversationViewSnapshotTable.conversationId,
                    conversationId,
                ),
                isNotNull(conversationViewSnapshotTable.activatedAt),
                isNotNull(conversationViewSnapshotTable.analysisSnapshotId),
            ),
        )
        .orderBy(
            desc(conversationViewSnapshotTable.createdAt),
            desc(conversationViewSnapshotTable.id),
        )
        .limit(1);
    return checkpoints.some(({ opinions, votes }) => opinions > 0 || votes > 0);
}

async function lockConversationForExport({
    db,
    conversationId,
}: {
    db: PostgresDatabase;
    conversationId: number;
}): Promise<void> {
    await db.execute(sql`SELECT pg_advisory_xact_lock(${conversationId})`);
}

async function createGeneration({
    db,
    conversationId,
    now,
    options,
}: {
    db: PostgresDatabase;
    conversationId: number;
    now: Date;
    options: RequestConversationExportRequest["options"];
}): Promise<number> {
    const view = conversationViewSnapshotTable;
    const checkpoint = conversationViewSnapshotCheckpointReasonTable;
    const [target] = await db
        .select({
            isClosed: conversationTable.isClosed,
            epoch: conversationTable.voteBufferEpoch,
            finalizedAt: conversationTable.closedFinalizedAt,
            closingRevision: conversationTable.closingTargetRevision,
        })
        .from(conversationTable)
        .where(eq(conversationTable.id, conversationId))
        .for("no key update");
    const waitingForClose = target.isClosed && target.finalizedAt === null;
    await db
        .select({ id: conversationExportDisclosureTable.conversationId })
        .from(conversationExportDisclosureTable)
        .where(
            eq(
                conversationExportDisclosureTable.conversationId,
                conversationId,
            ),
        )
        .for("share");
    const closingMarker = exists(
        db
            .select({ id: checkpoint.id })
            .from(checkpoint)
            .where(
                and(
                    eq(checkpoint.conversationViewSnapshotId, view.id),
                    eq(checkpoint.reason, "conversation_closed"),
                ),
            ),
    );
    const closingFilter =
        target.isClosed &&
        target.finalizedAt !== null &&
        target.closingRevision !== null
            ? and(
                  eq(
                      analysisSnapshotTable.dataGeneration,
                      target.closingRevision,
                  ),
                  or(closingMarker, lte(view.activatedAt, target.finalizedAt)),
              )
            : undefined;
    const checkpoints = waitingForClose
        ? []
        : await db
              .select({
                  id: view.id,
                  captured: analysisSnapshotTable.exportInputsCaptured,
                  hasMetadata: isNotNull(view.exportActivityMetadata).mapWith(
                      Boolean,
                  ),
                  revokedAt: view.exportRevokedAt,
              })
              .from(view)
              .innerJoin(
                  analysisSnapshotTable,
                  eq(analysisSnapshotTable.id, view.analysisSnapshotId),
              )
              .where(
                  and(
                      eq(view.conversationId, conversationId),
                      isNotNull(view.activatedAt),
                      closingFilter,
                  ),
              )
              .orderBy(
                  ...(target.isClosed ? [desc(closingMarker)] : []),
                  desc(view.createdAt),
                  desc(view.id),
              )
              .limit(1)
              .for("key share", { of: view });
    const snapshot = checkpoints.find(
        (latest) =>
            target.isClosed ||
            latest.revokedAt !== null ||
            (latest.captured && latest.hasMetadata),
    );
    if (!target.isClosed && snapshot === undefined) {
        const waiting = await db
            .select({ id: conversationExportGenerationTable.id })
            .from(conversationExportGenerationTable)
            .where(
                and(
                    eq(
                        conversationExportGenerationTable.conversationId,
                        conversationId,
                    ),
                    eq(conversationExportGenerationTable.snapshotPinned, false),
                    isNotNull(conversationExportGenerationTable.format),
                    eq(conversationExportGenerationTable.status, "queued"),
                ),
            )
            .limit(1);
        if (waiting.length === 0) {
            await scheduleAnalysisUpdate({ db, conversationId, log });
        }
    }
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const slugId = generateRandomSlugId();
        const inserted = await db
            .insert(conversationExportGenerationTable)
            .values({
                slugId,
                conversationId,
                status: "queued",
                format: options.format,
                includeVotes: options.includeVotes,
                viewSnapshotId: snapshot?.id,
                snapshotPinned:
                    snapshot !== undefined ||
                    (target.isClosed && !waitingForClose),
                waitingClosingEpoch: waitingForClose ? target.epoch : undefined,
                nextAttemptAt: waitingForClose ? getExpiresAt({ now }) : now,
                collectingEndsAt: now,
                createdAt: now,
                updatedAt: now,
            })
            .onConflictDoNothing({
                target: conversationExportGenerationTable.slugId,
            })
            .returning({ id: conversationExportGenerationTable.id });

        if (inserted.length === 1) {
            return inserted[0].id;
        }
    }

    throw new Error("Failed to allocate a unique export generation");
}

interface RequestConversationExportParams extends RequestConversationExportRequest {
    db: PostgresDatabase;
    userId: string;
}

interface CreateRequestResult {
    requestId: number;
    exportSlugId: string;
    createdAt: Date;
    expiresAt: Date;
}

function getExpiresAt({ now }: { now: Date }): Date {
    return new Date(
        now.getTime() + config.EXPORT_CONVOS_EXPIRY_DAYS * 24 * 60 * 60 * 1000,
    );
}

async function findActiveRequest({
    db,
    conversationId,
    userId,
}: {
    db: PostgresDatabase;
    conversationId: number;
    userId: string;
}) {
    const activeRequests = await db
        .select({
            exportSlugId: conversationExportRequestTable.slugId,
            createdAt: conversationExportRequestTable.createdAt,
            expiresAt: conversationExportRequestTable.expiresAt,
            format: conversationExportGenerationTable.format,
            includeVotes: conversationExportGenerationTable.includeVotes,
            audience: conversationExportRequestFileTable.audience,
        })
        .from(conversationExportRequestTable)
        .innerJoin(
            conversationExportGenerationTable,
            eq(
                conversationExportGenerationTable.id,
                conversationExportRequestTable.generationId,
            ),
        )
        .leftJoin(
            conversationExportRequestFileTable,
            and(
                eq(
                    conversationExportRequestFileTable.requestId,
                    conversationExportRequestTable.id,
                ),
                eq(conversationExportRequestFileTable.fileType, "bundle"),
            ),
        )
        .where(
            and(
                eq(
                    conversationExportRequestTable.conversationId,
                    conversationId,
                ),
                eq(conversationExportRequestTable.userId, userId),
                eq(conversationExportRequestTable.status, "processing"),
                isNull(conversationExportRequestTable.deletedAt),
            ),
        )
        .orderBy(desc(conversationExportRequestTable.createdAt))
        .limit(1);

    return activeRequests.at(0);
}

async function findCooldownEnd({
    db,
    conversationId,
    userId,
    now,
}: {
    db: PostgresDatabase;
    conversationId: number;
    userId: string;
    now: Date;
}): Promise<Date | undefined> {
    if (config.EXPORT_CONVOS_COOLDOWN_SECONDS <= 0) {
        return undefined;
    }

    const cooldownStart = new Date(
        now.getTime() - config.EXPORT_CONVOS_COOLDOWN_SECONDS * 1000,
    );
    const lastRequests = await db
        .select({
            createdAt: conversationExportRequestTable.createdAt,
        })
        .from(conversationExportRequestTable)
        .innerJoin(
            conversationExportGenerationTable,
            and(
                eq(
                    conversationExportGenerationTable.id,
                    conversationExportRequestTable.generationId,
                ),
                isNotNull(conversationExportGenerationTable.format),
            ),
        )
        .where(
            and(
                eq(
                    conversationExportRequestTable.conversationId,
                    conversationId,
                ),
                eq(conversationExportRequestTable.userId, userId),
                eq(conversationExportRequestTable.status, "completed"),
                isNull(conversationExportRequestTable.deletedAt),
                gt(conversationExportRequestTable.expiresAt, now),
                gt(conversationExportRequestTable.createdAt, cooldownStart),
            ),
        )
        .orderBy(desc(conversationExportRequestTable.createdAt))
        .limit(1);

    const lastRequest = lastRequests.at(0);
    return lastRequest === undefined
        ? undefined
        : new Date(
              lastRequest.createdAt.getTime() +
                  config.EXPORT_CONVOS_COOLDOWN_SECONDS * 1000,
          );
}

async function createRequest({
    db,
    conversationId,
    generationId,
    userId,
    now,
}: {
    db: PostgresDatabase;
    conversationId: number;
    generationId: number;
    userId: string;
    now: Date;
}): Promise<CreateRequestResult> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const slugId = generateRandomSlugId();
        const expiresAt = getExpiresAt({ now });
        const inserted = await db
            .insert(conversationExportRequestTable)
            .values({
                slugId,
                conversationId,
                generationId,
                userId,
                status: "processing",
                expiresAt,
                createdAt: now,
                updatedAt: now,
            })
            .onConflictDoNothing({
                target: conversationExportRequestTable.slugId,
            })
            .returning({
                requestId: conversationExportRequestTable.id,
                exportSlugId: conversationExportRequestTable.slugId,
                createdAt: conversationExportRequestTable.createdAt,
                expiresAt: conversationExportRequestTable.expiresAt,
            });

        if (inserted.length === 1) {
            return inserted[0];
        }
    }

    throw new Error("Failed to allocate a unique export request");
}

export async function requestConversationExport({
    db,
    conversationSlugId,
    userId,
    options,
}: RequestConversationExportParams): Promise<RequestConversationExportResponse> {
    return await db.transaction(
        async (tx): Promise<RequestConversationExportResponse> => {
            // This advisory lock coordinates only exports. Cleanup takes it exclusively
            // after activity deletion; native submissions can enter concurrently.
            // Read eligibility in the next statement to see a deletion that won the lock.
            const scope = await tx
                .select({
                    lock: sql`pg_advisory_xact_lock_shared(${conversationTable.id}::bigint)`,
                })
                .from(conversationTable)
                .where(eq(conversationTable.slugId, conversationSlugId));
            if (scope.length === 0) {
                return { success: false, reason: "conversation_not_found" };
            }
            const conversation = await findConversationRecord({
                db: tx,
                conversationSlugId,
            });
            if (conversation === undefined) {
                return { success: false, reason: "conversation_not_found" };
            }

            if (!isConversationExportSupported({ conversation })) {
                return {
                    success: false,
                    reason: "unsupported_conversation_type",
                };
            }

            const hasOpinion = await hasExportableOpinion({
                db: tx,
                conversationId: conversation.id,
            });
            if (!hasOpinion) {
                return { success: false, reason: "no_opinions" };
            }

            // Serialize submissions by the same requester for this conversation.
            await tx.execute(
                sql`SELECT pg_advisory_xact_lock(${conversation.id}::integer, hashtext(${userId}::text))`,
            );

            const exportAccessLevel =
                await getConversationViewAccessLevelForConversation({
                    db: tx,
                    userId,
                    projectId: conversation.projectId,
                });
            const audience =
                exportAccessLevel === "owner" ? "owner" : "redacted";
            if (options.includeVotes && exportAccessLevel !== "owner") {
                throw httpErrors.forbidden(
                    "Individual votes require owner access",
                );
            }
            const now = new Date();
            const activeRequest = await findActiveRequest({
                db: tx,
                conversationId: conversation.id,
                userId,
            });
            if (
                activeRequest !== undefined &&
                (activeRequest.expiresAt <= now ||
                    activeRequest.format === null)
            ) {
                // Release the partial unique slot even when the expiry sweep hasn't run.
                await tx
                    .update(conversationExportRequestTable)
                    .set({ deletedAt: now, updatedAt: now })
                    .where(
                        and(
                            eq(
                                conversationExportRequestTable.slugId,
                                activeRequest.exportSlugId,
                            ),
                            isNull(conversationExportRequestTable.deletedAt),
                        ),
                    );
            } else if (activeRequest !== undefined) {
                if (
                    options.format === activeRequest.format &&
                    options.includeVotes === activeRequest.includeVotes &&
                    activeRequest.audience === audience
                ) {
                    return {
                        success: true,
                        status: "queued",
                        exportSlugId: activeRequest.exportSlugId,
                        createdAt: activeRequest.createdAt,
                        expiresAt: activeRequest.expiresAt,
                    };
                }
                return { success: false, reason: "active_export_in_progress" };
            }

            const cooldownEndsAt = await findCooldownEnd({
                db: tx,
                conversationId: conversation.id,
                userId,
                now,
            });
            if (cooldownEndsAt !== undefined) {
                return {
                    success: true,
                    status: "cooldown_active",
                    cooldownEndsAt,
                };
            }

            const generationId = await createGeneration({
                db: tx,
                conversationId: conversation.id,
                now,
                options,
            });
            const [artifact] = await tx
                .insert(conversationExportArtifactTable)
                .values({
                    generationId,
                    fileType: "bundle",
                    audience,
                    fileName:
                        options.format === "xlsx"
                            ? "activity.xlsx"
                            : "activity-data.zip",
                })
                .returning({ id: conversationExportArtifactTable.id });
            const request = await createRequest({
                db: tx,
                conversationId: conversation.id,
                generationId,
                userId,
                now,
            });
            await tx.insert(conversationExportRequestFileTable).values({
                requestId: request.requestId,
                artifactId: artifact.id,
                fileType: "bundle",
                audience,
            });
            await enqueueExportStartedNotification({
                tx,
                userId,
                exportRequestId: request.requestId,
                conversationId: conversation.id,
                exportSlugId: request.exportSlugId,
            });

            return {
                status: "queued",
                success: true,
                exportSlugId: request.exportSlugId,
                createdAt: request.createdAt,
                expiresAt: request.expiresAt,
            };
        },
    );
}

interface GetConversationExportHistoryParams {
    db: PostgresDatabase;
    conversationSlugId: string;
    userId: string;
}

export async function getConversationExportHistory({
    db,
    conversationSlugId,
    userId,
}: GetConversationExportHistoryParams): Promise<GetConversationExportHistoryResponse> {
    return await db.transaction(async (tx) => {
        const conversation = await findConversationRecord({
            db: tx,
            conversationSlugId,
        });
        if (conversation === undefined) {
            return [];
        }

        assertConversationExportSupported({ conversation });

        return await tx
            .select({
                exportSlugId: conversationExportRequestTable.slugId,
                status: conversationExportRequestTable.status,
                createdAt: conversationExportRequestTable.createdAt,
            })
            .from(conversationExportRequestTable)
            .innerJoin(
                conversationExportGenerationTable,
                and(
                    eq(
                        conversationExportGenerationTable.id,
                        conversationExportRequestTable.generationId,
                    ),
                    isNotNull(conversationExportGenerationTable.format),
                ),
            )
            .where(
                and(
                    eq(
                        conversationExportRequestTable.conversationId,
                        conversation.id,
                    ),
                    eq(conversationExportRequestTable.userId, userId),
                    gt(conversationExportRequestTable.expiresAt, new Date()),
                    isNull(conversationExportRequestTable.deletedAt),
                ),
            )
            .orderBy(desc(conversationExportRequestTable.createdAt))
            .limit(MAX_EXPORTS_PER_CONVERSATION);
    });
}

interface DeleteConversationExportParams {
    db: PostgresDatabase;
    exportSlugId: string;
}

async function deleteUnreferencedArtifactsForGenerations({
    db,
    generationIds,
}: {
    db: PostgresDatabase;
    generationIds: number[];
}): Promise<void> {
    if (
        generationIds.length === 0 ||
        !config.EXPORT_CONVOS_AWS_S3_BUCKET_NAME
    ) {
        return;
    }

    // The requests may have been deleted in the immediately preceding transaction.
    const primary = getPrimaryDatabase(db);
    const activeReference = primary
        .select({ id: conversationExportRequestTable.id })
        .from(conversationExportRequestTable)
        .where(
            and(
                eq(
                    conversationExportRequestTable.generationId,
                    conversationExportArtifactTable.generationId,
                ),
                isNull(conversationExportRequestTable.deletedAt),
            ),
        );
    const uniqueGenerationIds = [...new Set(generationIds)];
    const batchSize = 500;
    for (
        let offset = 0;
        offset < uniqueGenerationIds.length;
        offset += batchSize
    ) {
        const artifacts = await primary
            .select({
                id: conversationExportArtifactTable.id,
                s3Key: conversationExportArtifactTable.s3Key,
            })
            .from(conversationExportArtifactTable)
            .where(
                and(
                    inArray(
                        conversationExportArtifactTable.generationId,
                        uniqueGenerationIds.slice(offset, offset + batchSize),
                    ),
                    isNotNull(conversationExportArtifactTable.s3Key),
                    notExists(activeReference),
                ),
            );

        const deletedIds: number[] = [];
        for (const artifact of artifacts) {
            if (artifact.s3Key === null) {
                continue;
            }

            try {
                await deleteFromS3({
                    s3Key: artifact.s3Key,
                    bucketName: config.EXPORT_CONVOS_AWS_S3_BUCKET_NAME,
                });
                deletedIds.push(artifact.id);
            } catch (error) {
                logApiError({
                    logger: log,
                    level: "error",
                    event: { event: "application_error" },
                    error,
                });
            }
        }

        if (deletedIds.length === 0) continue;
        await db
            .update(conversationExportArtifactTable)
            .set({ s3Key: null, fileSize: null, updatedAt: new Date() })
            .where(inArray(conversationExportArtifactTable.id, deletedIds));
    }
}

export async function deleteConversationExport({
    db,
    exportSlugId,
}: DeleteConversationExportParams): Promise<void> {
    const generationId = await db.transaction(async (tx) => {
        const requests = await tx
            .select({
                id: conversationExportRequestTable.id,
                generationId: conversationExportRequestTable.generationId,
                status: conversationExportRequestTable.status,
                deletedAt: conversationExportRequestTable.deletedAt,
            })
            .from(conversationExportRequestTable)
            .where(eq(conversationExportRequestTable.slugId, exportSlugId))
            .limit(1);

        if (requests.length === 0) {
            throw httpErrors.notFound("Export not found");
        }

        const request = requests[0];
        if (request.deletedAt !== null) {
            throw httpErrors.badRequest("Export already deleted");
        }

        if (request.status === "processing") {
            throw httpErrors.badRequest(
                "Cannot delete export while it is still processing",
            );
        }

        await tx
            .update(conversationExportRequestTable)
            .set({ deletedAt: new Date(), updatedAt: new Date() })
            .where(eq(conversationExportRequestTable.id, request.id));
        return request.generationId;
    });

    await deleteUnreferencedArtifactsForGenerations({
        db,
        generationIds: [generationId],
    });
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
    const requests = await db.transaction(async (tx) => {
        await lockConversationForExport({ db: tx, conversationId });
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
        return await tx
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
            )
            .returning({
                generationId: conversationExportRequestTable.generationId,
            });
    });

    await deleteUnreferencedArtifactsForGenerations({
        db,
        generationIds: requests.map((r) => r.generationId),
    });

    return requests.length;
}
