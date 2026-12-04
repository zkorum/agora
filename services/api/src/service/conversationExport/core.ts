import type { PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import {
    and,
    asc,
    desc,
    eq,
    gt,
    inArray,
    isNotNull,
    isNull,
    lt,
    lte,
    ne,
    notExists,
    or,
    sql,
} from "drizzle-orm";
import JSZip from "jszip";
import { config, log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import { httpErrors } from "@fastify/sensible";
import {
    conversationContentTable,
    conversationExportArtifactTable,
    conversationExportGenerationTable,
    conversationExportRequestFileTable,
    conversationExportRequestTable,
    conversationTable,
    opinionModerationTable,
    opinionTable,
    surveyConfigTable,
    userTable,
} from "@/shared-backend/schema.js";
import { currentOpinionSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    deleteFromS3,
    downloadFromS3,
    generatePresignedUrl,
    uploadToS3,
} from "../s3.js";
import type {
    GetConversationExportHistoryResponse,
    GetConversationExportStatusResponse,
    RequestConversationExportRequest,
    RequestConversationExportResponse,
} from "@/shared/types/dto.js";
import type {
    ExportBundleInfo,
    ExportFailureReason,
    ExportFileAudience,
    ExportFileType,
} from "@/shared/types/zod.js";
import {
    getExportFileAudience,
    getExportGeneratorByFileType,
    getExportGenerators,
} from "./generators/factory.js";
import { createExportParticipantMap } from "./generators/participantMap.js";
import {
    generateArtifactBundleS3Key,
    generateArtifactS3Key,
    generateDownloadBundleFileName,
    generateDownloadFileName,
    generateFileName,
} from "./utils.js";
import {
    createExportNotification,
    enqueueExportStartedNotification,
} from "./notifications.js";
import type { ExportAccessLevel } from "./generators/base.js";
import { getConversationViewAccessLevelForConversation } from "@/service/conversationAccess.js";
import { generateRandomSlugId } from "@/crypto.js";
import type { RealtimeSSEManager } from "../realtimeSSE.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";

const MAX_EXPORTS_PER_CONVERSATION = 7;
const EXPORT_COLLECTION_WINDOW_MS = 2_000;
const EXPORT_WORKER_POLL_INTERVAL_MS = 1_000;
const EXPORT_WORKER_MAX_GENERATIONS_PER_TICK = 5;
const EXPORT_WORKER_MAX_ATTEMPTS = 3;

type ExportArtifactStatus =
    (typeof conversationExportArtifactTable.$inferSelect)["status"];

interface ExportWorker {
    shutdown: () => Promise<void>;
}

interface FileRequirement {
    fileType: ExportFileType;
    audience: ExportFileAudience;
    subjectUserId: string | null;
}

interface ArtifactRecord {
    id: number;
    fileType: ExportFileType;
    audience: ExportFileAudience;
    subjectUserId: string | null;
    status: ExportArtifactStatus;
    fileName: string;
    fileSize: number | null;
    recordCount: number | null;
    s3Key: string | null;
}

interface CompletedArtifactRecord extends ArtifactRecord {
    status: "completed";
    fileSize: number;
    recordCount: number;
    s3Key: string;
}

interface CsvFile {
    fileName: string;
    csvBuffer: Buffer;
}

type CsvArtifactRecord = ArtifactRecord & {
    fileType: Exclude<ExportFileType, "bundle">;
};
type BundleArtifactRecord = ArtifactRecord & { fileType: "bundle" };

function isCsvArtifact(
    artifact: ArtifactRecord,
): artifact is CsvArtifactRecord {
    return artifact.fileType !== "bundle";
}

function isBundleArtifact(
    artifact: ArtifactRecord,
): artifact is BundleArtifactRecord {
    return artifact.fileType === "bundle";
}

function getBundleAudience({
    exportAccessLevel,
}: {
    exportAccessLevel: ExportAccessLevel;
}): ExportFileAudience {
    return exportAccessLevel === "owner" ? "owner" : "redacted";
}

function getExportAccessLevelForAudience({
    audience,
}: {
    audience: ExportFileAudience;
}): ExportAccessLevel {
    return audience === "owner" ? "owner" : "public";
}

function canAccessArtifactAudience({
    audience,
    subjectUserId,
    userId,
    exportAccessLevel,
}: {
    audience: ExportFileAudience;
    subjectUserId: string | null;
    userId: string;
    exportAccessLevel: ExportAccessLevel;
}): boolean {
    if (audience === "redacted") {
        return true;
    }

    if (audience === "owner") {
        return exportAccessLevel === "owner";
    }

    return subjectUserId === userId;
}

function getBackoffMs({ attempts }: { attempts: number }): number {
    return Math.min(60_000, 5_000 * 2 ** Math.max(0, attempts - 1));
}

function getArtifactFileName({
    fileType,
}: {
    fileType: ExportFileType;
}): string {
    return fileType === "bundle" ? "bundle.zip" : generateFileName(fileType);
}

async function generateExportBundleZip({
    files,
}: {
    files: {
        fileName: string;
        csvBuffer: Buffer;
    }[];
}): Promise<Buffer> {
    const zip = new JSZip();
    for (const file of files) {
        zip.file(file.fileName, file.csvBuffer);
    }

    return await zip.generateAsync({ type: "nodebuffer" });
}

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

    return rows.length !== 0;
}

async function buildFileRequirements({
    db,
    conversationId,
    userId,
    exportAccessLevel,
}: {
    db: PostgresDatabase;
    conversationId: number;
    userId: string;
    exportAccessLevel: ExportAccessLevel;
}): Promise<FileRequirement[]> {
    const activeSurvey = await db
        .select({ id: surveyConfigTable.id })
        .from(surveyConfigTable)
        .where(
            and(
                eq(surveyConfigTable.conversationId, conversationId),
                isNull(surveyConfigTable.deletedAt),
            ),
        )
        .limit(1);
    const hasSurvey = activeSurvey.length !== 0;
    const generators = getExportGenerators({ exportAccessLevel, hasSurvey });
    const requirements: FileRequirement[] = [];

    for (const generator of generators) {
        const audience = getExportFileAudience({
            fileType: generator.fileType,
        });
        if (audience === undefined) {
            continue;
        }

        requirements.push({
            fileType: generator.fileType,
            audience,
            subjectUserId: audience === "requester" ? userId : null,
        });
    }

    requirements.push({
        fileType: "bundle",
        audience: getBundleAudience({ exportAccessLevel }),
        subjectUserId: null,
    });

    return requirements;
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

async function findJoinableGeneration({
    db,
    conversationId,
}: {
    db: PostgresDatabase;
    conversationId: number;
}): Promise<{ generationId: number; createdAt: Date } | undefined> {
    const collectingGenerations = await db
        .select({
            generationId: conversationExportGenerationTable.id,
            createdAt: conversationExportGenerationTable.createdAt,
        })
        .from(conversationExportGenerationTable)
        .where(
            and(
                eq(
                    conversationExportGenerationTable.conversationId,
                    conversationId,
                ),
                eq(conversationExportGenerationTable.status, "collecting"),
            ),
        )
        .orderBy(desc(conversationExportGenerationTable.createdAt))
        .limit(1);

    // Processing work may already have captured a pre-deletion view. Only
    // collecting work, serialized by the generation lock, can accept new requests.
    return collectingGenerations.at(0);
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
    options: RequestConversationExportParams["options"];
}): Promise<number> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const slugId = generateRandomSlugId();
        const collectingEndsAt = new Date(
            now.getTime() + EXPORT_COLLECTION_WINDOW_MS,
        );
        const inserted = await db
            .insert(conversationExportGenerationTable)
            .values({
                slugId,
                conversationId,
                status: options === undefined ? "collecting" : "queued",
                format: options?.format,
                includeVotes: options?.includeVotes,
                nextAttemptAt: options === undefined ? null : now,
                collectingEndsAt,
                createdAt: now,
                updatedAt: now,
            })
            .onConflictDoNothing()
            .returning({ id: conversationExportGenerationTable.id });

        if (inserted.length === 1) {
            return inserted[0].id;
        }
    }

    throw new Error("Failed to allocate a unique export generation");
}

async function ensureArtifacts({
    db,
    generationId,
    requirements,
}: {
    db: PostgresDatabase;
    generationId: number;
    requirements: FileRequirement[];
}) {
    const projection = {
        id: conversationExportArtifactTable.id,
        fileType: conversationExportArtifactTable.fileType,
        audience: conversationExportArtifactTable.audience,
        subjectUserId: conversationExportArtifactTable.subjectUserId,
    };
    const inserted = await db
        .insert(conversationExportArtifactTable)
        .values(
            requirements.map((requirement) => ({
                generationId,
                fileType: requirement.fileType,
                audience: requirement.audience,
                subjectUserId: requirement.subjectUserId,
                fileName: getArtifactFileName({
                    fileType: requirement.fileType,
                }),
            })),
        )
        .onConflictDoNothing()
        .returning(projection);
    if (inserted.length === requirements.length) return inserted;
    // Only the shared legacy collecting generation can already have artifacts.
    const artifacts = await db
        .select(projection)
        .from(conversationExportArtifactTable)
        .where(eq(conversationExportArtifactTable.generationId, generationId));

    return requirements.map((requirement) => {
        const artifact = artifacts.find(
            (candidate) =>
                candidate.fileType === requirement.fileType &&
                candidate.audience === requirement.audience &&
                candidate.subjectUserId === requirement.subjectUserId,
        );
        if (artifact === undefined) {
            throw new Error(
                `Missing export artifact ${requirement.fileType}/${requirement.audience} for generation ${String(generationId)}`,
            );
        }
        return artifact;
    });
}

interface ExportRequestNotificationRecord {
    id: number;
    slugId: string;
    userId: string;
    conversationId: number;
    conversationSlugId: string;
    conversationTitle: string;
    failureReason: ExportFailureReason | null;
}

interface RequestConversationExportParams {
    options?: RequestConversationExportRequest["options"];
    db: PostgresDatabase;
    conversationSlugId: string;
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
    generationCreatedAt,
}: {
    db: PostgresDatabase;
    conversationId: number;
    generationId: number;
    userId: string;
    now: Date;
    generationCreatedAt: Date;
}): Promise<CreateRequestResult> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const slugId = generateRandomSlugId();
        const expiresAt = getExpiresAt({ now: generationCreatedAt });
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
                    lock:
                        options === undefined
                            ? sql`pg_advisory_xact_lock(${conversationTable.id}::bigint)`
                            : sql`pg_advisory_xact_lock_shared(${conversationTable.id}::bigint)`,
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

            // Both formats share the requester/activity active slot. Only legacy CSV generation
            // also shares mutable work across requesters. PostgreSQL's one- and two-key advisory
            // lock spaces do not overlap; a hash collision merely serializes unrelated requests.
            await tx.execute(
                sql`SELECT pg_advisory_xact_lock(${conversation.id}::integer, hashtext(${userId}::text))`,
            );

            const exportAccessLevel =
                await getConversationViewAccessLevelForConversation({
                    db: tx,
                    userId,
                    projectId: conversation.projectId,
                });
            if (options?.includeVotes && exportAccessLevel !== "owner") {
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
            if (activeRequest !== undefined && activeRequest.expiresAt <= now) {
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
                    options?.format === activeRequest.format &&
                    options.includeVotes === activeRequest.includeVotes &&
                    activeRequest.audience ===
                        getBundleAudience({ exportAccessLevel })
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

            const requirements: FileRequirement[] =
                options === undefined
                    ? await buildFileRequirements({
                          db: tx,
                          conversationId: conversation.id,
                          userId,
                          exportAccessLevel,
                      })
                    : [
                          {
                              fileType: "bundle",
                              audience: getBundleAudience({
                                  exportAccessLevel,
                              }),
                              subjectUserId: null,
                          },
                      ];
            const joinableGeneration =
                options === undefined
                    ? await findJoinableGeneration({
                          db: tx,
                          conversationId: conversation.id,
                      })
                    : undefined;
            const generationId =
                joinableGeneration?.generationId ??
                (await createGeneration({
                    db: tx,
                    conversationId: conversation.id,
                    now,
                    options,
                }));
            const artifacts = await ensureArtifacts({
                db: tx,
                generationId,
                requirements,
            });

            const request = await createRequest({
                db: tx,
                conversationId: conversation.id,
                generationId,
                userId,
                now,
                generationCreatedAt: joinableGeneration?.createdAt ?? now,
            });
            await tx.insert(conversationExportRequestFileTable).values(
                artifacts.map(({ id, fileType, audience }) => ({
                    requestId: request.requestId,
                    artifactId: id,
                    fileType,
                    audience,
                })),
            );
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

interface GetConversationExportStatusParams {
    db: PostgresDatabase;
    exportSlugId: string;
    userId: string;
}

async function getRequestStatusRecord({
    db,
    exportSlugId,
    userId,
}: GetConversationExportStatusParams) {
    const requests = await db
        .select({
            id: conversationExportRequestTable.id,
            exportSlugId: conversationExportRequestTable.slugId,
            status: conversationExportRequestTable.status,
            conversationSlugId: conversationTable.slugId,
            conversationProjectId: conversationTable.projectId,
            failureReason: conversationExportRequestTable.failureReason,
            cancellationReason:
                conversationExportRequestTable.cancellationReason,
            createdAt: conversationExportRequestTable.createdAt,
            generationCreatedAt: conversationExportGenerationTable.createdAt,
            expiresAt: conversationExportRequestTable.expiresAt,
            deletedAt: conversationExportRequestTable.deletedAt,
        })
        .from(conversationExportRequestTable)
        .innerJoin(
            userTable,
            and(
                eq(userTable.id, conversationExportRequestTable.userId),
                eq(userTable.isDeleted, false),
            ),
        )
        .innerJoin(
            conversationExportGenerationTable,
            eq(
                conversationExportGenerationTable.id,
                conversationExportRequestTable.generationId,
            ),
        )
        .innerJoin(
            conversationTable,
            eq(
                conversationExportRequestTable.conversationId,
                conversationTable.id,
            ),
        )
        .where(
            and(
                eq(conversationExportRequestTable.slugId, exportSlugId),
                eq(conversationExportRequestTable.userId, userId),
                isNotNull(conversationTable.currentContentId),
                eq(conversationTable.isImporting, false),
                ne(conversationTable.conversationType, "ranking"),
            ),
        )
        .limit(1);

    if (requests.length === 0) {
        throw httpErrors.notFound("Export not found");
    }

    const request = requests[0];
    return {
        ...request,
        expiresAt: new Date(
            Math.min(
                request.expiresAt.getTime(),
                request.generationCreatedAt.getTime() +
                    30 * 24 * 60 * 60 * 1000,
            ),
        ),
    };
}

async function getRequestArtifacts({
    db,
    requestId,
}: {
    db: PostgresDatabase;
    requestId: number;
}): Promise<ArtifactRecord[]> {
    return await db
        .select({
            id: conversationExportArtifactTable.id,
            fileType: conversationExportArtifactTable.fileType,
            audience: conversationExportArtifactTable.audience,
            subjectUserId: conversationExportArtifactTable.subjectUserId,
            status: conversationExportArtifactTable.status,
            fileName: conversationExportArtifactTable.fileName,
            fileSize: conversationExportArtifactTable.fileSize,
            recordCount: conversationExportArtifactTable.recordCount,
            s3Key: conversationExportArtifactTable.s3Key,
        })
        .from(conversationExportRequestFileTable)
        .innerJoin(
            conversationExportArtifactTable,
            eq(
                conversationExportRequestFileTable.artifactId,
                conversationExportArtifactTable.id,
            ),
        )
        .where(eq(conversationExportRequestFileTable.requestId, requestId))
        .orderBy(asc(conversationExportRequestFileTable.id));
}

function parseCompletedArtifact(
    artifact: ArtifactRecord,
): CompletedArtifactRecord {
    if (
        artifact.status !== "completed" ||
        artifact.fileSize === null ||
        artifact.recordCount === null ||
        artifact.s3Key === null
    ) {
        throw new Error(
            `Export artifact ${String(artifact.id)} is missing completed metadata`,
        );
    }

    return {
        ...artifact,
        status: "completed",
        fileSize: artifact.fileSize,
        recordCount: artifact.recordCount,
        s3Key: artifact.s3Key,
    };
}

async function signExportArtifact({
    artifact,
    bucketName,
    requestExpiresAt,
}: {
    artifact: CompletedArtifactRecord;
    bucketName: string;
    requestExpiresAt: Date;
}): Promise<ExportBundleInfo> {
    const signingDate = new Date();
    const { url, expiresAt } = await generatePresignedUrl({
        s3Key: artifact.s3Key,
        bucketName,
        region: config.EXPORT_CONVOS_AWS_S3_REGION,
        signingDate,
        expiresIn: Math.max(
            0,
            Math.min(
                config.EXPORT_CONVOS_S3_PRESIGNED_URL_EXPIRY_SECONDS,
                Math.floor(
                    (requestExpiresAt.getTime() - signingDate.getTime()) / 1000,
                ),
            ),
        ),
    });

    return {
        fileName: artifact.fileName,
        fileSize: artifact.fileSize,
        downloadUrl: url,
        urlExpiresAt: expiresAt,
    };
}

type ExportStatusSnapshot =
    | Exclude<GetConversationExportStatusResponse, { status: "completed" }>
    | (Omit<
          Extract<GetConversationExportStatusResponse, { status: "completed" }>,
          "files" | "bundle"
      > & {
          artifacts: CompletedArtifactRecord[];
      });

async function loadExportStatusSnapshot({
    db,
    exportSlugId,
    userId,
}: GetConversationExportStatusParams): Promise<ExportStatusSnapshot> {
    // A separate polling request cannot carry the worker's returned state.
    // Load request, access, and artifact metadata together in a fresh writer-side view.
    return await db.transaction(
        async (tx): Promise<ExportStatusSnapshot> => {
            const request = await getRequestStatusRecord({
                db: tx,
                exportSlugId,
                userId,
            });
            const baseResponse = {
                exportSlugId: request.exportSlugId,
                conversationSlugId: request.conversationSlugId,
                createdAt: request.createdAt,
                expiresAt: request.expiresAt,
            };
            if (request.deletedAt !== null || request.expiresAt < new Date()) {
                return {
                    ...baseResponse,
                    status: "expired",
                    failureReason: request.failureReason ?? undefined,
                    cancellationReason: request.cancellationReason ?? undefined,
                    deletedAt: request.deletedAt ?? request.expiresAt,
                };
            }
            switch (request.status) {
                case "processing":
                    return { ...baseResponse, status: "processing" };
                case "failed":
                    return {
                        ...baseResponse,
                        status: "failed",
                        failureReason: request.failureReason ?? undefined,
                    };
                case "cancelled":
                    return {
                        ...baseResponse,
                        status: "cancelled",
                        cancellationReason: request.cancellationReason ?? "",
                    };
                case "completed": {
                    const artifacts = await getRequestArtifacts({
                        db: tx,
                        requestId: request.id,
                    });
                    const exportAccessLevel = artifacts.some(
                        (artifact) => artifact.audience === "owner",
                    )
                        ? await getConversationViewAccessLevelForConversation({
                              db: tx,
                              userId,
                              projectId: request.conversationProjectId,
                          })
                        : "public";
                    return {
                        ...baseResponse,
                        status: "completed",
                        artifacts: artifacts
                            .filter((artifact) =>
                                canAccessArtifactAudience({
                                    audience: artifact.audience,
                                    subjectUserId: artifact.subjectUserId,
                                    userId,
                                    exportAccessLevel,
                                }),
                            )
                            .map(parseCompletedArtifact),
                    };
                }
            }
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function getConversationExportStatus(
    params: GetConversationExportStatusParams,
): Promise<GetConversationExportStatusResponse> {
    const snapshot = await loadExportStatusSnapshot(params);
    if (snapshot.status !== "completed") {
        return snapshot;
    }
    const { artifacts, ...baseResponse } = snapshot;
    if (snapshot.expiresAt.getTime() <= Date.now())
        return {
            ...baseResponse,
            status: "expired",
            deletedAt: snapshot.expiresAt,
        };

    if (!config.EXPORT_CONVOS_AWS_S3_BUCKET_NAME) {
        throw new Error("S3 configuration is missing");
    }

    const bucketName = config.EXPORT_CONVOS_AWS_S3_BUCKET_NAME;
    const files = await Promise.all(
        artifacts
            .filter((artifact) => artifact.fileType !== "bundle")
            .map(async (artifact) => ({
                ...(await signExportArtifact({
                    artifact,
                    bucketName,
                    requestExpiresAt: snapshot.expiresAt,
                })),
                fileType: artifact.fileType,
                recordCount: artifact.recordCount,
            })),
    );
    const bundleArtifact = artifacts.find(
        (artifact) => artifact.fileType === "bundle",
    );
    const bundle = bundleArtifact
        ? await signExportArtifact({
              artifact: bundleArtifact,
              bucketName,
              requestExpiresAt: snapshot.expiresAt,
          })
        : undefined;

    return {
        ...baseResponse,
        status: "completed",
        files,
        bundle,
    };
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

        const exports = await tx
            .select({
                exportSlugId: conversationExportRequestTable.slugId,
                status: conversationExportRequestTable.status,
                createdAt: conversationExportRequestTable.createdAt,
            })
            .from(conversationExportRequestTable)
            .where(
                and(
                    eq(
                        conversationExportRequestTable.conversationId,
                        conversation.id,
                    ),
                    eq(conversationExportRequestTable.userId, userId),
                    isNull(conversationExportRequestTable.deletedAt),
                ),
            )
            .orderBy(desc(conversationExportRequestTable.createdAt))
            .limit(MAX_EXPORTS_PER_CONVERSATION);

        return exports.map((exportRecord) => ({
            exportSlugId: exportRecord.exportSlugId,
            status: exportRecord.status,
            createdAt: exportRecord.createdAt,
        }));
    });
}

interface ClaimedGenerationRecord {
    id: number;
    slugId: string;
    conversationId: number;
    conversationSlugId: string;
    conversationTitle: string;
    attempts: number;
    createdAt: Date;
    artifacts: readonly ArtifactRecord[];
}

function readyGenerationCondition(now: Date) {
    return and(
        isNull(conversationExportGenerationTable.format),
        or(
            and(
                eq(conversationExportGenerationTable.status, "collecting"),
                lte(conversationExportGenerationTable.collectingEndsAt, now),
            ),
            and(
                eq(conversationExportGenerationTable.status, "queued"),
                or(
                    isNull(conversationExportGenerationTable.nextAttemptAt),
                    lte(conversationExportGenerationTable.nextAttemptAt, now),
                ),
            ),
        ),
    );
}

async function claimNextGeneration({
    db,
}: {
    db: PostgresDatabase;
}): Promise<ClaimedGenerationRecord | undefined> {
    const primaryDb = getPrimaryDatabase(db);
    // Most ticks are idle. Probe the indexed work table without opening a
    // transaction or joining conversation metadata; claims still recheck below.
    const pending = await primaryDb
        .select({ id: conversationExportGenerationTable.id })
        .from(conversationExportGenerationTable)
        .where(readyGenerationCondition(new Date()))
        .limit(1);
    if (pending.length === 0) return undefined;

    return await primaryDb.transaction(async (tx) => {
        const now = new Date();
        const candidates = await tx
            .select({
                id: conversationExportGenerationTable.id,
                slugId: conversationExportGenerationTable.slugId,
                conversationId:
                    conversationExportGenerationTable.conversationId,
                conversationSlugId: conversationTable.slugId,
                conversationTitle: conversationContentTable.title,
                createdAt: conversationExportGenerationTable.createdAt,
            })
            .from(conversationExportGenerationTable)
            .innerJoin(
                conversationTable,
                eq(
                    conversationExportGenerationTable.conversationId,
                    conversationTable.id,
                ),
            )
            .innerJoin(
                conversationContentTable,
                eq(
                    conversationTable.currentContentId,
                    conversationContentTable.id,
                ),
            )
            .where(readyGenerationCondition(now))
            .orderBy(asc(conversationExportGenerationTable.createdAt))
            .limit(EXPORT_WORKER_MAX_GENERATIONS_PER_TICK);

        for (const candidate of candidates) {
            await lockConversationForExport({
                db: tx,
                conversationId: candidate.conversationId,
            });

            const updated = await tx
                .update(conversationExportGenerationTable)
                .set({
                    status: "processing",
                    // Increment the locked row, not the pre-lock candidate snapshot.
                    attempts: sql`${conversationExportGenerationTable.attempts} + 1`,
                    startedAt: now,
                    heartbeatAt: now,
                    nextAttemptAt: null,
                    updatedAt: now,
                })
                .where(
                    and(
                        eq(conversationExportGenerationTable.id, candidate.id),
                        readyGenerationCondition(now),
                    ),
                )
                .returning({
                    attempts: conversationExportGenerationTable.attempts,
                });

            if (updated.length === 1) {
                return {
                    ...candidate,
                    attempts: updated[0].attempts,
                    // The conversation lock freezes this list before processing begins.
                    artifacts: await getGenerationArtifacts({
                        db: tx,
                        generationId: candidate.id,
                    }),
                };
            }
        }

        return undefined;
    });
}

async function getGenerationArtifacts({
    db,
    generationId,
}: {
    db: PostgresDatabase;
    generationId: number;
}): Promise<ArtifactRecord[]> {
    return await db
        .select({
            id: conversationExportArtifactTable.id,
            fileType: conversationExportArtifactTable.fileType,
            audience: conversationExportArtifactTable.audience,
            subjectUserId: conversationExportArtifactTable.subjectUserId,
            status: conversationExportArtifactTable.status,
            fileName: conversationExportArtifactTable.fileName,
            fileSize: conversationExportArtifactTable.fileSize,
            recordCount: conversationExportArtifactTable.recordCount,
            s3Key: conversationExportArtifactTable.s3Key,
        })
        .from(conversationExportArtifactTable)
        .where(eq(conversationExportArtifactTable.generationId, generationId))
        .orderBy(asc(conversationExportArtifactTable.id));
}

function isArtifactIncludedInBundle({
    artifact,
    bundleArtifact,
}: {
    artifact: CsvArtifactRecord;
    bundleArtifact: BundleArtifactRecord;
}): boolean {
    if (bundleArtifact.audience === "redacted") {
        return artifact.audience === "redacted";
    }

    if (bundleArtifact.audience === "owner") {
        return (
            artifact.audience === "redacted" || artifact.audience === "owner"
        );
    }

    return (
        artifact.audience === "redacted" ||
        (artifact.audience === "requester" &&
            artifact.subjectUserId === bundleArtifact.subjectUserId)
    );
}

async function generateCsvForArtifact({
    db,
    generation,
    artifact,
    participantMap,
}: {
    db: PostgresDatabase;
    generation: ClaimedGenerationRecord;
    artifact: CsvArtifactRecord;
    participantMap: ReturnType<typeof createExportParticipantMap>;
}): Promise<{ fileName: string; csvBuffer: Buffer; recordCount: number }> {
    const generator = getExportGeneratorByFileType({
        fileType: artifact.fileType,
    });
    if (generator === undefined) {
        throw new Error(`No export generator found for ${artifact.fileType}`);
    }

    const { csvBuffer, recordCount } = await generator.generate({
        db,
        conversationId: generation.conversationId,
        conversationSlugId: generation.conversationSlugId,
        participantMap,
        exportAccessLevel: getExportAccessLevelForAudience({
            audience: artifact.audience,
        }),
    });

    return {
        fileName: generateFileName(artifact.fileType),
        csvBuffer,
        recordCount,
    };
}

async function processCsvArtifact({
    db,
    generation,
    artifact,
    participantMap,
    bucketName,
}: {
    db: PostgresDatabase;
    generation: ClaimedGenerationRecord;
    artifact: CsvArtifactRecord;
    participantMap: ReturnType<typeof createExportParticipantMap>;
    bucketName: string;
}): Promise<CsvFile> {
    const now = new Date();
    await db
        .update(conversationExportArtifactTable)
        .set({ status: "processing", updatedAt: now })
        .where(eq(conversationExportArtifactTable.id, artifact.id));

    try {
        const { fileName, csvBuffer, recordCount } =
            await generateCsvForArtifact({
                db,
                generation,
                artifact,
                participantMap,
            });
        const s3Key = generateArtifactS3Key({
            conversationSlugId: generation.conversationSlugId,
            generationSlugId: generation.slugId,
            audience: artifact.audience,
            subjectUserId: artifact.subjectUserId,
            fileType: artifact.fileType,
        });
        const downloadFileName = generateDownloadFileName({
            conversationTitle: generation.conversationTitle,
            conversationSlugId: generation.conversationSlugId,
            fileType: artifact.fileType,
            createdAt: generation.createdAt,
        });

        await uploadToS3({
            s3Key,
            buffer: csvBuffer,
            bucketName,
            fileName: downloadFileName,
        });

        await db
            .update(conversationExportArtifactTable)
            .set({
                status: "completed",
                fileName,
                fileSize: csvBuffer.length,
                recordCount,
                s3Key,
                failureReason: null,
                updatedAt: new Date(),
            })
            .where(eq(conversationExportArtifactTable.id, artifact.id));

        log.info(
            `Generated ${artifact.fileType}.csv for export generation ${generation.slugId}: ${String(recordCount)} records, ${String(csvBuffer.length)} bytes`,
        );

        return { fileName, csvBuffer };
    } catch (error) {
        await db
            .update(conversationExportArtifactTable)
            .set({
                status: "failed",
                failureReason: "processing_error",
                updatedAt: new Date(),
            })
            .where(eq(conversationExportArtifactTable.id, artifact.id));
        throw error;
    }
}

async function processBundleArtifact({
    db,
    generation,
    artifact,
    loadCsv,
    bucketName,
}: {
    db: PostgresDatabase;
    generation: ClaimedGenerationRecord;
    artifact: BundleArtifactRecord;
    loadCsv: (artifact: CsvArtifactRecord) => Promise<CsvFile>;
    bucketName: string;
}): Promise<void> {
    await db
        .update(conversationExportArtifactTable)
        .set({ status: "processing", updatedAt: new Date() })
        .where(eq(conversationExportArtifactTable.id, artifact.id));

    try {
        const bundleCsvFiles: CsvFile[] = [];
        const includedArtifacts = generation.artifacts
            .filter(isCsvArtifact)
            .filter((candidate) =>
                isArtifactIncludedInBundle({
                    artifact: candidate,
                    bundleArtifact: artifact,
                }),
            );

        for (const includedArtifact of includedArtifacts) {
            bundleCsvFiles.push(await loadCsv(includedArtifact));
        }

        const zipBuffer = await generateExportBundleZip({
            files: bundleCsvFiles,
        });
        const s3Key = generateArtifactBundleS3Key({
            conversationSlugId: generation.conversationSlugId,
            generationSlugId: generation.slugId,
            audience: artifact.audience,
        });
        const downloadFileName = generateDownloadBundleFileName({
            conversationTitle: generation.conversationTitle,
            conversationSlugId: generation.conversationSlugId,
            createdAt: generation.createdAt,
            variant: artifact.audience === "owner" ? "owner" : "public",
        });

        await uploadToS3({
            s3Key,
            buffer: zipBuffer,
            bucketName,
            fileName: downloadFileName,
            contentType: "application/zip",
        });

        await db
            .update(conversationExportArtifactTable)
            .set({
                status: "completed",
                fileName: getArtifactFileName({ fileType: artifact.fileType }),
                fileSize: zipBuffer.length,
                recordCount: bundleCsvFiles.length,
                s3Key,
                failureReason: null,
                updatedAt: new Date(),
            })
            .where(eq(conversationExportArtifactTable.id, artifact.id));
    } catch (error) {
        await db
            .update(conversationExportArtifactTable)
            .set({
                status: "failed",
                failureReason: "processing_error",
                updatedAt: new Date(),
            })
            .where(eq(conversationExportArtifactTable.id, artifact.id));
        throw error;
    }
}

async function getProcessingRequestsForGeneration({
    db,
    generationId,
}: {
    db: PostgresDatabase;
    generationId: number;
}) {
    return await db
        .select({
            id: conversationExportRequestTable.id,
            slugId: conversationExportRequestTable.slugId,
            userId: conversationExportRequestTable.userId,
            conversationId: conversationExportRequestTable.conversationId,
            conversationSlugId: conversationTable.slugId,
            conversationTitle: conversationContentTable.title,
        })
        .from(conversationExportRequestTable)
        .innerJoin(
            conversationTable,
            eq(
                conversationTable.id,
                conversationExportRequestTable.conversationId,
            ),
        )
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .where(
            and(
                eq(conversationExportRequestTable.generationId, generationId),
                eq(conversationExportRequestTable.status, "processing"),
                isNull(conversationExportRequestTable.deletedAt),
            ),
        );
}

async function markGenerationCompletedAndRequests({
    db,
    generation,
}: {
    db: PostgresDatabase;
    generation: ClaimedGenerationRecord;
}): Promise<
    | { status: "completed"; requests: ExportRequestNotificationRecord[] }
    | { status: "superseded" }
> {
    return await db.transaction(async (tx) => {
        await lockConversationForExport({
            db: tx,
            conversationId: generation.conversationId,
        });

        const now = new Date();
        const completedGenerations = await tx
            .update(conversationExportGenerationTable)
            .set({
                status: "completed",
                completedAt: now,
                failureReason: null,
                failedAt: null,
                updatedAt: now,
            })
            .where(currentGenerationAttempt(generation))
            .returning({ id: conversationExportGenerationTable.id });

        if (completedGenerations.length === 0) {
            return { status: "superseded" };
        }

        const requests = await tx
            .update(conversationExportRequestTable)
            .set({
                status: "completed",
                completedNotifiedAt: now,
                updatedAt: now,
            })
            .where(
                and(
                    eq(
                        conversationExportRequestTable.generationId,
                        generation.id,
                    ),
                    eq(conversationExportRequestTable.status, "processing"),
                    isNull(conversationExportRequestTable.deletedAt),
                ),
            )
            .returning({
                id: conversationExportRequestTable.id,
                slugId: conversationExportRequestTable.slugId,
                userId: conversationExportRequestTable.userId,
                conversationId: conversationExportRequestTable.conversationId,
            });

        return {
            status: "completed",
            requests: requests.map((request) => ({
                ...request,
                conversationSlugId: generation.conversationSlugId,
                conversationTitle: generation.conversationTitle,
                failureReason: null,
            })),
        };
    });
}

async function markGenerationFailedAndRequests({
    db,
    generationId,
    conversationId,
    failure,
}: {
    db: PostgresDatabase;
    generationId: number;
    conversationId: number;
    failure:
        | { reason: "processing_error"; attempts: number }
        | { reason: "timeout"; staleBefore: Date };
}): Promise<ExportRequestNotificationRecord[]> {
    return await db.transaction(async (tx) => {
        await lockConversationForExport({ db: tx, conversationId });

        const now = new Date();
        const failedGenerations = await tx
            .update(conversationExportGenerationTable)
            .set({
                status: "failed",
                failedAt: now,
                failureReason: failure.reason,
                updatedAt: now,
            })
            .where(
                and(
                    eq(conversationExportGenerationTable.id, generationId),
                    eq(conversationExportGenerationTable.status, "processing"),
                    failure.reason === "timeout"
                        ? staleGenerationCondition(failure.staleBefore)
                        : eq(
                              conversationExportGenerationTable.attempts,
                              failure.attempts,
                          ),
                ),
            )
            .returning({ id: conversationExportGenerationTable.id });

        // A stale cleanup candidate must not overwrite a committed terminal state.
        if (failedGenerations.length === 0) {
            return [];
        }

        const requests = await getProcessingRequestsForGeneration({
            db: tx,
            generationId,
        });

        if (requests.length > 0) {
            await tx
                .update(conversationExportRequestTable)
                .set({
                    status: "failed",
                    failureReason: failure.reason,
                    failedNotifiedAt: now,
                    updatedAt: now,
                })
                .where(
                    and(
                        eq(
                            conversationExportRequestTable.generationId,
                            generationId,
                        ),
                        eq(conversationExportRequestTable.status, "processing"),
                        isNull(conversationExportRequestTable.deletedAt),
                    ),
                );
        }

        return requests.map((request) => ({
            ...request,
            failureReason: failure.reason,
        }));
    });
}

async function notifyRequests({
    db,
    requests,
    type,
    realtimeSSEManager,
}: {
    db: PostgresDatabase;
    requests: ExportRequestNotificationRecord[];
    type: "export_completed" | "export_failed";
    realtimeSSEManager?: RealtimeSSEManager;
}): Promise<void> {
    for (const request of requests) {
        await createExportNotification({
            db,
            userId: request.userId,
            exportRequestId: request.id,
            conversationId: request.conversationId,
            notification:
                type === "export_failed"
                    ? {
                          type,
                          conversationTitle: request.conversationTitle,
                          routeTarget: {
                              type: "export",
                              conversationSlugId: request.conversationSlugId,
                              exportSlugId: request.slugId,
                          },
                          failureReason: request.failureReason ?? undefined,
                      }
                    : {
                          type,
                          conversationTitle: request.conversationTitle,
                          routeTarget: {
                              type: "export",
                              conversationSlugId: request.conversationSlugId,
                              exportSlugId: request.slugId,
                          },
                      },
            realtimeSSEManager,
        });
    }
}

async function processGeneration({
    db,
    generation,
}: {
    db: PostgresDatabase;
    generation: ClaimedGenerationRecord;
}): Promise<void> {
    if (
        !config.EXPORT_CONVOS_AWS_S3_BUCKET_NAME ||
        !config.EXPORT_CONVOS_AWS_S3_REGION
    ) {
        throw new Error("S3 configuration is missing");
    }

    const bucketName = config.EXPORT_CONVOS_AWS_S3_BUCKET_NAME;
    const participantMap = createExportParticipantMap();
    const artifacts = generation.artifacts;
    // CSVs share participant IDs. A partially failed CSV pass must be rerun
    // together; a ZIP-only retry can safely reuse all published CSV bytes.
    const regenerateCsv = artifacts.some(
        (artifact) =>
            artifact.fileType !== "bundle" && artifact.status !== "completed",
    );
    const csvByArtifactId = new Map<number, CsvFile>();
    const loadCsv = async (artifact: CsvArtifactRecord): Promise<CsvFile> => {
        const cached = csvByArtifactId.get(artifact.id);
        if (cached !== undefined) {
            return cached;
        }
        let csv: CsvFile;
        if (artifact.status === "completed" && !regenerateCsv) {
            // Reuse the exact published bytes, not a new database snapshot.
            const completed = parseCompletedArtifact(artifact);
            csv = {
                fileName: completed.fileName,
                csvBuffer: await downloadFromS3({
                    s3Key: completed.s3Key,
                    bucketName,
                }),
            };
        } else {
            csv = await processCsvArtifact({
                db,
                generation,
                artifact,
                participantMap,
                bucketName,
            });
        }
        csvByArtifactId.set(artifact.id, csv);
        return csv;
    };

    for (const artifact of artifacts.filter(isCsvArtifact)) {
        if (!regenerateCsv) {
            continue;
        }

        await loadCsv(artifact);
    }

    // Claiming freezes the artifact list. Successful processing calls are the
    // completion evidence; rereading their statuses can only introduce replica lag.
    for (const artifact of artifacts.filter(isBundleArtifact)) {
        if (artifact.status === "completed" && !regenerateCsv) {
            continue;
        }

        await processBundleArtifact({
            db,
            generation,
            artifact,
            loadCsv,
            bucketName,
        });
    }
}

async function handleGenerationFailure({
    db,
    generation,
    realtimeSSEManager,
}: {
    db: PostgresDatabase;
    generation: ClaimedGenerationRecord;
    realtimeSSEManager?: RealtimeSSEManager;
}): Promise<void> {
    if (generation.attempts < EXPORT_WORKER_MAX_ATTEMPTS) {
        const now = new Date();
        const nextAttemptAt = new Date(
            now.getTime() + getBackoffMs({ attempts: generation.attempts }),
        );
        const queuedGenerations = await db
            .update(conversationExportGenerationTable)
            .set({
                status: "queued",
                nextAttemptAt,
                heartbeatAt: null,
                failureReason: "processing_error",
                updatedAt: now,
            })
            .where(currentGenerationAttempt(generation))
            .returning({ id: conversationExportGenerationTable.id });
        if (queuedGenerations.length === 0) {
            return;
        }
        log.warn(
            `Export generation ${generation.slugId} failed; retry scheduled at ${nextAttemptAt.toISOString()}`,
        );
        return;
    }

    const failedRequests = await markGenerationFailedAndRequests({
        db,
        generationId: generation.id,
        conversationId: generation.conversationId,
        failure: { reason: "processing_error", attempts: generation.attempts },
    });
    await notifyRequests({
        db,
        requests: failedRequests,
        type: "export_failed",
        realtimeSSEManager,
    });
}

async function processClaimedGeneration({
    db,
    generation,
    realtimeSSEManager,
}: {
    db: PostgresDatabase;
    generation: ClaimedGenerationRecord;
    realtimeSSEManager?: RealtimeSSEManager;
}): Promise<void> {
    try {
        await processGeneration({ db, generation });
        const completion = await markGenerationCompletedAndRequests({
            db,
            generation,
        });
        if (completion.status === "superseded") {
            return;
        }
        await notifyRequests({
            db,
            requests: completion.requests,
            type: "export_completed",
            realtimeSSEManager,
        });
        log.info(
            `Export generation ${generation.slugId} completed successfully`,
        );
    } catch (error) {
        log.error(
            error,
            `Failed to process export generation ${generation.slugId}`,
        );
        await handleGenerationFailure({ db, generation, realtimeSSEManager });
    }
}

export function createExportWorker({
    db,
    realtimeSSEManager,
}: {
    db: PostgresDatabase;
    realtimeSSEManager?: RealtimeSSEManager;
}): ExportWorker {
    let isShuttingDown = false;
    let tickInProgress: Promise<void> | undefined;

    const tick = async (): Promise<void> => {
        if (isShuttingDown || tickInProgress !== undefined) {
            return;
        }

        tickInProgress = (async () => {
            for (
                let processedCount = 0;
                processedCount < EXPORT_WORKER_MAX_GENERATIONS_PER_TICK;
                processedCount += 1
            ) {
                const generation = await claimNextGeneration({ db });
                if (generation === undefined) {
                    return;
                }

                await processClaimedGeneration({
                    db,
                    generation,
                    realtimeSSEManager,
                });
            }
        })();

        try {
            await tickInProgress;
        } finally {
            tickInProgress = undefined;
        }
    };

    const runTick = (): void => {
        void tick().catch((error: unknown) => {
            log.error(error, "[ExportWorker] Tick failed");
        });
    };

    const timer = setInterval(() => {
        runTick();
    }, EXPORT_WORKER_POLL_INTERVAL_MS);
    timer.unref();
    runTick();

    return {
        shutdown: async (): Promise<void> => {
            isShuttingDown = true;
            clearInterval(timer);
            if (tickInProgress !== undefined) {
                await tickInProgress;
            }
        },
    };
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

interface CleanupStaleExportsParams {
    db: PostgresDatabase;
    staleThresholdMs: number;
}

function currentGenerationAttempt(generation: ClaimedGenerationRecord) {
    return and(
        eq(conversationExportGenerationTable.id, generation.id),
        eq(conversationExportGenerationTable.status, "processing"),
        eq(conversationExportGenerationTable.attempts, generation.attempts),
    );
}

function staleGenerationCondition(staleBefore: Date) {
    return and(
        isNull(conversationExportGenerationTable.format),
        or(
            lt(conversationExportGenerationTable.heartbeatAt, staleBefore),
            and(
                isNull(conversationExportGenerationTable.heartbeatAt),
                lt(conversationExportGenerationTable.updatedAt, staleBefore),
            ),
        ),
    );
}

export async function cleanupStaleExports({
    db,
    staleThresholdMs,
}: CleanupStaleExportsParams): Promise<number> {
    const staleTimestamp = new Date(Date.now() - staleThresholdMs);
    const staleGenerations = await db
        .select({
            id: conversationExportGenerationTable.id,
            conversationId: conversationExportGenerationTable.conversationId,
        })
        .from(conversationExportGenerationTable)
        .where(
            and(
                eq(conversationExportGenerationTable.status, "processing"),
                staleGenerationCondition(staleTimestamp),
            ),
        );

    let failedRequestCount = 0;
    for (const generation of staleGenerations) {
        const failedRequests = await markGenerationFailedAndRequests({
            db,
            generationId: generation.id,
            conversationId: generation.conversationId,
            failure: { reason: "timeout", staleBefore: staleTimestamp },
        });
        failedRequestCount += failedRequests.length;
    }

    return failedRequestCount;
}

interface CleanupExpiredExportsParams {
    db: PostgresDatabase;
}

export async function cleanupExpiredExports({
    db,
}: CleanupExpiredExportsParams): Promise<void> {
    const now = new Date();
    const expiredRequests = await db
        .update(conversationExportRequestTable)
        .set({ deletedAt: now, updatedAt: now })
        .where(
            and(
                lt(conversationExportRequestTable.expiresAt, now),
                isNull(conversationExportRequestTable.deletedAt),
            ),
        )
        .returning({
            generationId: conversationExportRequestTable.generationId,
        });

    await deleteUnreferencedArtifactsForGenerations({
        db,
        generationIds: expiredRequests.map((request) => request.generationId),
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
