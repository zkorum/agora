import { httpErrors } from "@fastify/sensible";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { config } from "@/app.js";
import {
    conversationExportArtifactTable,
    conversationExportGenerationTable,
    conversationExportObjectTable,
    conversationExportRequestFileTable,
    conversationExportRequestTable,
    conversationTable,
    projectTable,
    userTable,
} from "@/shared-backend/schema.js";
import type { GetConversationExportStatusResponse } from "@/shared/types/dto.js";
import type { ExportBundleInfo } from "@/shared/types/zod.js";
import { getConversationViewAccessLevelForConversation } from "../conversationAccess.js";
import { generatePresignedUrl } from "../s3.js";
import { getCommunityResultsRestriction } from "../communityResultsVisibility.js";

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
            generationId: conversationExportGenerationTable.id,
            exportSlugId: conversationExportRequestTable.slugId,
            status: conversationExportRequestTable.status,
            conversationSlugId: conversationTable.slugId,
            conversationProjectId: conversationTable.projectId,
            visibility: conversationTable.communityResultsVisibility,
            isClosed: conversationTable.isClosed,
            failureReason: conversationExportRequestTable.failureReason,
            cancellationReason:
                conversationExportRequestTable.cancellationReason,
            createdAt: conversationExportRequestTable.createdAt,
            expiresAt:
                sql`least(${conversationExportRequestTable.expiresAt}, ${conversationExportGenerationTable.createdAt} + interval '30 days')`.mapWith(
                    conversationExportRequestTable.expiresAt,
                ),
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
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .where(
            and(
                isNotNull(conversationExportGenerationTable.format),
                eq(
                    conversationExportGenerationTable.conversationId,
                    conversationTable.id,
                ),
                eq(conversationExportRequestTable.slugId, exportSlugId),
                eq(conversationExportRequestTable.userId, userId),
                isNotNull(conversationTable.currentContentId),
                eq(conversationTable.isImporting, false),
                isNull(conversationTable.deletedAt),
                eq(conversationTable.conversationType, "polis"),
                isNull(projectTable.deletedAt),
            ),
        )
        .limit(1);

    const request = requests.at(0);
    if (request === undefined) throw httpErrors.notFound("Export not found");
    return request;
}

async function getRequestBundle({
    db,
    requestId,
    generationId,
}: {
    db: PostgresDatabase;
    requestId: number;
    generationId: number;
}) {
    const artifacts = await db
        .select({
            fileName: conversationExportArtifactTable.fileName,
            fileSize: conversationExportArtifactTable.fileSize,
            s3Key: conversationExportObjectTable.s3Key,
            audience: conversationExportArtifactTable.audience,
            bucketName: conversationExportObjectTable.bucketName,
            region: conversationExportObjectTable.region,
        })
        .from(conversationExportRequestFileTable)
        .innerJoin(
            conversationExportArtifactTable,
            and(
                eq(
                    conversationExportRequestFileTable.artifactId,
                    conversationExportArtifactTable.id,
                ),
                eq(conversationExportArtifactTable.generationId, generationId),
                eq(
                    conversationExportRequestFileTable.audience,
                    conversationExportArtifactTable.audience,
                ),
            ),
        )
        .innerJoin(
            conversationExportObjectTable,
            and(
                eq(
                    conversationExportObjectTable.artifactId,
                    conversationExportArtifactTable.id,
                ),
                eq(
                    conversationExportObjectTable.s3Key,
                    conversationExportArtifactTable.s3Key,
                ),
            ),
        )
        .where(
            and(
                eq(conversationExportRequestFileTable.requestId, requestId),
                eq(conversationExportRequestFileTable.fileType, "bundle"),
                eq(conversationExportArtifactTable.fileType, "bundle"),
                eq(conversationExportArtifactTable.status, "completed"),
                eq(conversationExportArtifactTable.subjectPurged, false),
                isNotNull(conversationExportObjectTable.uploadFinishedAt),
                isNull(conversationExportObjectTable.cleanupRequestedAt),
                isNull(conversationExportObjectTable.objectDeletedAt),
            ),
        )
        .limit(1);
    const artifact = artifacts.at(0);
    if (artifact?.fileSize == null) {
        return undefined;
    }
    return { ...artifact, fileSize: artifact.fileSize };
}

type ExportStatusSnapshot =
    | Exclude<GetConversationExportStatusResponse, { status: "completed" }>
    | (Omit<
          Extract<GetConversationExportStatusResponse, { status: "completed" }>,
          "bundle"
      > & {
          artifact?: Awaited<ReturnType<typeof getRequestBundle>>;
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
            if (request.deletedAt !== null || request.expiresAt <= new Date()) {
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
                    const artifact = await getRequestBundle({
                        db: tx,
                        requestId: request.id,
                        generationId: request.generationId,
                    });
                    if (artifact === undefined)
                        return { ...baseResponse, status: "completed" };
                    const permitted =
                        (artifact.audience === "redacted" &&
                            getCommunityResultsRestriction(request) ===
                                undefined) ||
                        (await getConversationViewAccessLevelForConversation({
                            db: tx,
                            userId,
                            projectId: request.conversationProjectId,
                        })) === "owner";
                    return {
                        ...baseResponse,
                        status: "completed",
                        artifact: permitted ? artifact : undefined,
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
    const { artifact, ...baseResponse } = snapshot;
    const signingDate = new Date();
    const secondsRemaining = Math.floor(
        (snapshot.expiresAt.getTime() - signingDate.getTime()) / 1000,
    );
    if (secondsRemaining <= 0)
        return {
            ...baseResponse,
            status: "expired",
            deletedAt: snapshot.expiresAt,
        };

    if (artifact === undefined) return baseResponse;
    const { url, expiresAt } = await generatePresignedUrl({
        s3Key: artifact.s3Key,
        bucketName: artifact.bucketName,
        region: artifact.region,
        signingDate,
        responseCacheControl: "private, no-store",
        expiresIn: Math.min(
            config.EXPORT_CONVOS_S3_PRESIGNED_URL_EXPIRY_SECONDS,
            secondsRemaining,
        ),
    });
    const bundle: ExportBundleInfo = {
        fileName: artifact.fileName,
        fileSize: artifact.fileSize,
        downloadUrl: url,
        urlExpiresAt: expiresAt,
    };
    return { ...baseResponse, bundle };
}
