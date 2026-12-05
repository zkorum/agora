import { httpErrors } from "@fastify/sensible";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { config } from "@/app.js";
import {
    conversationExportArtifactTable,
    conversationExportGenerationTable,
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
        .innerJoin(projectTable, eq(projectTable.id, conversationTable.projectId))
        .where(
            and(
                isNotNull(conversationExportGenerationTable.format),
                eq(conversationExportRequestTable.slugId, exportSlugId),
                eq(conversationExportRequestTable.userId, userId),
                isNotNull(conversationTable.currentContentId),
                eq(conversationTable.isImporting, false),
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
}: {
    db: PostgresDatabase;
    requestId: number;
}) {
    const artifacts = await db
        .select({
            fileName: conversationExportArtifactTable.fileName,
            fileSize: conversationExportArtifactTable.fileSize,
            s3Key: conversationExportArtifactTable.s3Key,
            audience: conversationExportArtifactTable.audience,
        })
        .from(conversationExportRequestFileTable)
        .innerJoin(
            conversationExportArtifactTable,
            eq(
                conversationExportRequestFileTable.artifactId,
                conversationExportArtifactTable.id,
            ),
        )
        .where(
            and(
                eq(conversationExportRequestFileTable.requestId, requestId),
                eq(conversationExportArtifactTable.fileType, "bundle"),
                eq(conversationExportArtifactTable.status, "completed"),
            ),
        )
        .limit(1);
    const artifact = artifacts.at(0);
    if (artifact?.s3Key == null || artifact.fileSize === null) {
        throw new Error("Completed export is missing its download");
    }
    return { ...artifact, s3Key: artifact.s3Key, fileSize: artifact.fileSize };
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
                    });
                    const permitted =
                        artifact.audience === "redacted" ||
                        (artifact.audience === "owner" &&
                            (await getConversationViewAccessLevelForConversation(
                                {
                                    db: tx,
                                    userId,
                                    projectId: request.conversationProjectId,
                                },
                            )) === "owner");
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
    const bucketName = config.EXPORT_CONVOS_AWS_S3_BUCKET_NAME;
    if (!bucketName) throw new Error("S3 configuration is missing");
    const { url, expiresAt } = await generatePresignedUrl({
        s3Key: artifact.s3Key,
        bucketName,
        region: config.EXPORT_CONVOS_AWS_S3_REGION,
        signingDate,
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
