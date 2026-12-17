import { httpErrors } from "@fastify/sensible";
import { randomUUID } from "node:crypto";
import {
    and,
    asc,
    desc,
    eq,
    inArray,
    isNotNull,
    isNull,
    lt,
    or,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import pLimit from "p-limit";
import { config, log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import {
    projectDocumentFileTable,
    projectDocumentLocalizationTable,
    projectDocumentRepresentationTable,
    projectDocumentTable,
    projectTable,
    userTable,
} from "@/shared-backend/schema.js";
import {
    getDisplayLanguageFallbackChain,
    type SupportedDisplayLanguageCodes,
} from "@/shared/languages.js";
import {
    getProjectDocumentDownloadFileName,
    isInlineProjectDocumentContentType,
} from "@/shared/projectDocument.js";
import type {
    AccessProjectDocumentRequest,
    AccessProjectDocumentResponse,
    AdminProjectDocument,
    ListProjectDocumentsResponse,
    ProjectDocumentUploadMetadata,
    ProjectPageDocument,
    UploadProjectDocumentResponse,
} from "@/shared/types/dto.js";
import { hasProjectCapability } from "./projectAccess.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { authorizeProjectManagement } from "./organizationAuthorization.js";
import { lockActor } from "./projectOwnership.js";
import type { ProjectDocumentEncoding } from "./projectDocumentCompression.js";
import {
    cleanupProjectDocumentRepresentations,
    publishProjectDocumentRepresentations,
    type ProjectDocumentStorage,
} from "./projectDocumentStorage.js";
import {
    PROJECT_DOCUMENT_MAX_URL_EXPIRY_SECONDS,
    createProjectDocumentUploadDeadline,
    STALE_PENDING_UPLOAD_AGE_MS,
} from "./projectDocumentPolicy.js";
import {
    buildProjectDocumentContentDisposition,
    normalizeProjectDocumentLocalizations,
    normalizeProjectDocumentUploadFile,
    type ProjectDocumentFileUpload,
} from "./projectDocumentFile.js";
import { deleteFromS3, generatePresignedUrl, uploadToS3 } from "./s3.js";
export type { ProjectDocumentFileUpload } from "./projectDocumentFile.js";

const originalDeletionLimit = pLimit(5);

function getStorageConfig(): ProjectDocumentStorage {
    const bucketName = config.PROJECT_DOCUMENTS_AWS_S3_BUCKET_NAME;
    const region = config.PROJECT_DOCUMENTS_AWS_S3_REGION;
    if (bucketName === undefined || region === undefined) {
        throw httpErrors.serviceUnavailable(
            "Project document storage is not configured",
        );
    }
    return { bucketName, region };
}

async function fetchActiveProjectId({
    db,
    projectSlug,
    lock,
}: {
    db: PostgresJsDatabase;
    projectSlug: string;
    lock: boolean;
}): Promise<number> {
    const query = db
        .select({ projectId: projectTable.id })
        .from(projectTable)
        .where(
            and(
                eq(projectTable.slug, projectSlug),
                eq(projectTable.directoryVisibility, "listed"),
                isNotNull(projectTable.currentContentId),
                isNull(projectTable.deletedAt),
            ),
        )
        .limit(1);
    const projects = await (lock ? query.for("share") : query);
    const project = projects.at(0);
    if (project === undefined) {
        throw httpErrors.notFound("Project not found");
    }
    return project.projectId;
}

async function fetchAdminDocuments({
    db,
    projectId,
}: {
    db: PostgresJsDatabase;
    projectId: number;
}): Promise<AdminProjectDocument[]> {
    const documentRows = await db
        .select({
            id: projectDocumentTable.id,
            documentId: projectDocumentTable.publicId,
            defaultLanguageCode: projectDocumentTable.defaultLanguageCode,
            createdByUsername: projectDocumentTable.createdByUsername,
            createdAt: projectDocumentTable.createdAt,
            publishedAt: projectDocumentTable.publishedAt,
        })
        .from(projectDocumentTable)
        .where(
            and(
                eq(projectDocumentTable.projectId, projectId),
                isNull(projectDocumentTable.deletedAt),
                isNotNull(projectDocumentTable.publishedAt),
            ),
        )
        .orderBy(
            desc(projectDocumentTable.createdAt),
            desc(projectDocumentTable.id),
        );
    const documentIds = documentRows.map((document) => document.id);
    if (documentIds.length === 0) {
        return [];
    }
    const [localizationRows, fileRows] = await Promise.all([
        db
            .select({
                projectDocumentId:
                    projectDocumentLocalizationTable.projectDocumentId,
                languageCode: projectDocumentLocalizationTable.languageCode,
                name: projectDocumentLocalizationTable.name,
                downloadFileName:
                    projectDocumentLocalizationTable.downloadFileName,
            })
            .from(projectDocumentLocalizationTable)
            .where(
                and(
                    inArray(
                        projectDocumentLocalizationTable.projectDocumentId,
                        documentIds,
                    ),
                    isNull(projectDocumentLocalizationTable.deletedAt),
                ),
            ),
        db
            .select({
                projectDocumentId: projectDocumentFileTable.projectDocumentId,
                audience: projectDocumentFileTable.audience,
                originalFileName: projectDocumentFileTable.originalFileName,
                contentType: projectDocumentFileTable.contentType,
                byteSize: projectDocumentFileTable.byteSize,
            })
            .from(projectDocumentFileTable)
            .where(
                and(
                    inArray(
                        projectDocumentFileTable.projectDocumentId,
                        documentIds,
                    ),
                    eq(projectDocumentFileTable.status, "available"),
                    isNull(projectDocumentFileTable.deletedAt),
                ),
            ),
    ]);
    const localizationsByDocumentId = new Map<
        number,
        AdminProjectDocument["localizations"]
    >();
    for (const localization of localizationRows) {
        const localizations =
            localizationsByDocumentId.get(localization.projectDocumentId) ?? [];
        localizations.push({
            languageCode: localization.languageCode,
            name: localization.name,
            downloadFileName: localization.downloadFileName,
        });
        localizationsByDocumentId.set(
            localization.projectDocumentId,
            localizations,
        );
    }
    const filesByDocumentId = new Map<
        number,
        Partial<Pick<AdminProjectDocument, "participantFile" | "ownerFile">>
    >();
    for (const file of fileRows) {
        const files = filesByDocumentId.get(file.projectDocumentId) ?? {};
        const metadata = {
            originalFileName: file.originalFileName,
            contentType: file.contentType,
            byteSize: file.byteSize,
        };
        if (file.audience === "participant") {
            files.participantFile = metadata;
        } else {
            files.ownerFile = metadata;
        }
        filesByDocumentId.set(file.projectDocumentId, files);
    }
    return documentRows.flatMap((document) => {
        const localizations = localizationsByDocumentId.get(document.id) ?? [];
        const files = filesByDocumentId.get(document.id);
        if (
            document.publishedAt === null ||
            localizations.length === 0 ||
            files?.participantFile === undefined
        ) {
            return [];
        }
        return [
            {
                documentId: document.documentId,
                defaultLanguageCode: document.defaultLanguageCode,
                localizations,
                participantFile: files.participantFile,
                ownerFile: files.ownerFile,
                createdByUsername: document.createdByUsername,
                createdAt: document.createdAt,
                publishedAt: document.publishedAt,
            },
        ];
    });
}

export async function uploadProjectDocument({
    db,
    metadata,
    createdByUserId,
    participantFile: rawParticipantFile,
    ownerFile: rawOwnerFile,
}: {
    db: PostgresJsDatabase;
    metadata: ProjectDocumentUploadMetadata;
    createdByUserId: string;
    participantFile: ProjectDocumentFileUpload;
    ownerFile: ProjectDocumentFileUpload | undefined;
}): Promise<UploadProjectDocumentResponse> {
    const { bucketName, region } = getStorageConfig();
    const participantFile =
        normalizeProjectDocumentUploadFile(rawParticipantFile);
    const ownerFile =
        rawOwnerFile === undefined
            ? undefined
            : normalizeProjectDocumentUploadFile(rawOwnerFile);
    const localizations = normalizeProjectDocumentLocalizations({
        localizations: metadata.localizations,
        participantFile,
        ownerFile,
    });
    const documentId = randomUUID();
    const deadline = createProjectDocumentUploadDeadline();
    const persistedDocument = await db.transaction(async (tx) => {
        await lockActor({ db: tx, userId: createdByUserId });
        const projectId = await fetchActiveProjectId({
            db: tx,
            projectSlug: metadata.projectSlug,
            lock: true,
        });
        await authorizeProjectManagement({
            db: tx,
            userId: createdByUserId,
            projectSlug: metadata.projectSlug,
            capability: "project_update",
        });
        const uploaderRows = await tx
            .select({ username: userTable.username })
            .from(userTable)
            .where(eq(userTable.id, createdByUserId))
            .limit(1);
        const uploader = uploaderRows.at(0);
        if (uploader === undefined) {
            throw httpErrors.unauthorized("Document uploader not found");
        }
        const objectUploads = [
            {
                audience: "participant" as const,
                objectKey: `projects/${String(projectId)}/documents/${documentId}/participant`,
                file: participantFile,
            },
            ...(ownerFile === undefined
                ? []
                : [
                      {
                          audience: "owner" as const,
                          objectKey: `projects/${String(projectId)}/documents/${documentId}/owner`,
                          file: ownerFile,
                      },
                  ]),
        ];
        const insertedDocuments = await tx
            .insert(projectDocumentTable)
            .values({
                publicId: documentId,
                projectId,
                createdByUsername: uploader.username,
                defaultLanguageCode: metadata.defaultLanguageCode,
            })
            .returning({
                id: projectDocumentTable.id,
                createdAt: projectDocumentTable.createdAt,
            });
        const insertedDocument = insertedDocuments.at(0);
        if (insertedDocument === undefined) {
            throw httpErrors.internalServerError(
                "Failed to persist project document",
            );
        }
        await tx.insert(projectDocumentLocalizationTable).values(
            localizations.map((localization) => ({
                projectDocumentId: insertedDocument.id,
                languageCode: localization.languageCode,
                name: localization.name,
                downloadFileName: localization.downloadFileName,
            })),
        );
        const reservedUploads: ((typeof objectUploads)[number] & {
            fileId: number;
        })[] = [];
        for (const upload of objectUploads) {
            const rows = await tx
                .insert(projectDocumentFileTable)
                .values({
                    projectDocumentId: insertedDocument.id,
                    audience: upload.audience,
                    objectKey: upload.objectKey,
                    originalFileName: upload.file.originalFileName,
                    contentType: upload.file.contentType,
                    byteSize: upload.file.buffer.length,
                    htmlScriptsEnabled: upload.file.contentType === "text/html",
                })
                .returning({ id: projectDocumentFileTable.id });
            reservedUploads.push(
                ...rows.map(({ id }) => ({ ...upload, fileId: id })),
            );
        }
        return {
            ...insertedDocument,
            projectId,
            objectUploads: reservedUploads,
            uploaderUsername: uploader.username,
        };
    });
    const publishedAt = new Date();
    try {
        for (const upload of persistedDocument.objectUploads) {
            deadline.check();
            if (upload.file.contentType === "application/pdf") {
                await uploadToS3({
                    s3Key: upload.objectKey,
                    buffer: upload.file.buffer,
                    bucketName,
                    contentType: upload.file.contentType,
                    checksumSha256: upload.file.checksumSha256,
                    region,
                    abortSignal: deadline.abortSignal,
                });
                continue;
            }
            const published = await publishProjectDocumentRepresentations({
                db,
                file: {
                    id: upload.fileId,
                    objectKey: upload.objectKey,
                    contentType: upload.file.contentType,
                },
                storage: { bucketName, region },
                buffer: upload.file.buffer,
                deadline,
            });
            if (published !== 2)
                throw httpErrors.conflict(
                    "Project document compression was cancelled",
                );
        }
        const wasPublished = await db.transaction(async (tx) => {
            await lockActor({ db: tx, userId: createdByUserId });
            const activeProjects = await tx
                .select({ id: projectTable.id })
                .from(projectTable)
                .where(
                    and(
                        eq(projectTable.id, persistedDocument.projectId),
                        eq(projectTable.slug, metadata.projectSlug),
                        eq(projectTable.directoryVisibility, "listed"),
                        isNotNull(projectTable.currentContentId),
                        isNull(projectTable.deletedAt),
                    ),
                )
                .limit(1)
                .for("update");
            if (activeProjects.length === 0) {
                return false;
            }
            await authorizeProjectManagement({
                db: tx,
                userId: createdByUserId,
                projectSlug: metadata.projectSlug,
                capability: "project_update",
            });
            deadline.check();
            const publishedDocuments = await tx
                .update(projectDocumentTable)
                .set({ publishedAt })
                .where(
                    and(
                        eq(projectDocumentTable.id, persistedDocument.id),
                        isNull(projectDocumentTable.deletedAt),
                        isNull(projectDocumentTable.publishedAt),
                    ),
                )
                .returning({ id: projectDocumentTable.id });
            if (publishedDocuments.length === 0) {
                return false;
            }
            const publishedFiles = await tx
                .update(projectDocumentFileTable)
                .set({ status: "available" })
                .where(
                    and(
                        eq(
                            projectDocumentFileTable.projectDocumentId,
                            persistedDocument.id,
                        ),
                        eq(projectDocumentFileTable.status, "pending"),
                        isNull(projectDocumentFileTable.deletedAt),
                    ),
                )
                .returning({ id: projectDocumentFileTable.id });
            if (
                publishedFiles.length !== persistedDocument.objectUploads.length
            ) {
                throw httpErrors.conflict(
                    "Project document files changed during publication",
                );
            }
            return true;
        });
        if (!wasPublished) {
            throw httpErrors.conflict("Project document upload was cancelled");
        }
    } catch (error: unknown) {
        const deletedAt = new Date();
        let publicationRecovered = false;
        try {
            publicationRecovered = await db.transaction(async (tx) => {
                const documents = await tx
                    .select({
                        publishedAt: projectDocumentTable.publishedAt,
                        deletedAt: projectDocumentTable.deletedAt,
                    })
                    .from(projectDocumentTable)
                    .where(eq(projectDocumentTable.id, persistedDocument.id))
                    .for("update");
                const document = documents.at(0);
                // Final publication may commit even when its acknowledgement is
                // lost. Do not delete a document that readers can already open.
                if (
                    document?.deletedAt === null &&
                    document.publishedAt !== null
                )
                    return true;
                await tx
                    .update(projectDocumentTable)
                    .set({ deletedAt })
                    .where(eq(projectDocumentTable.id, persistedDocument.id));
                await tx
                    .update(projectDocumentFileTable)
                    .set({ deletedAt })
                    .where(
                        eq(
                            projectDocumentFileTable.projectDocumentId,
                            persistedDocument.id,
                        ),
                    );
                return false;
            });
        } catch (recoveryError: unknown) {
            logApiError({
                logger: log,
                level: "error",
                event: { event: "application_error" },
                error: recoveryError,
            });
        }
        if (!publicationRecovered) {
            try {
                await cleanupProjectDocumentStorage({
                    db,
                    documentId,
                    settledUploadDocumentId: documentId,
                });
            } catch (cleanupError: unknown) {
                logApiError({
                    logger: log,
                    level: "error",
                    event: { event: "application_error" },
                    error: cleanupError,
                });
            }
            throw error;
        }
    }
    return {
        document: {
            documentId,
            defaultLanguageCode: metadata.defaultLanguageCode,
            localizations,
            participantFile: {
                originalFileName: participantFile.originalFileName,
                contentType: participantFile.contentType,
                byteSize: participantFile.buffer.length,
            },
            ownerFile:
                ownerFile === undefined
                    ? undefined
                    : {
                          originalFileName: ownerFile.originalFileName,
                          contentType: ownerFile.contentType,
                          byteSize: ownerFile.buffer.length,
                      },
            createdByUsername: persistedDocument.uploaderUsername,
            createdAt: persistedDocument.createdAt,
            publishedAt,
        },
    };
}

export async function listProjectDocuments({
    db,
    userId,
    projectSlug,
}: {
    db: PostgresJsDatabase;
    userId: string;
    projectSlug: string;
}): Promise<ListProjectDocumentsResponse> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            await authorizeProjectManagement({
                db: tx,
                userId,
                projectSlug,
                capability: "project_update",
            });
            const projectId = await fetchActiveProjectId({
                db: tx,
                projectSlug,
                lock: false,
            });
            return {
                documents: await fetchAdminDocuments({ db: tx, projectId }),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function deleteProjectDocument({
    db,
    userId,
    projectSlug,
    documentId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    projectSlug: string;
    documentId: string;
}): Promise<void> {
    await db.transaction(async (tx) => {
        await lockActor({ db: tx, userId });
        const documentRows = await tx
            .select({ id: projectDocumentTable.id })
            .from(projectDocumentTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, projectDocumentTable.projectId),
            )
            .where(
                and(
                    eq(projectTable.slug, projectSlug),
                    isNull(projectTable.deletedAt),
                    eq(projectDocumentTable.publicId, documentId),
                    isNull(projectDocumentTable.deletedAt),
                ),
            )
            .limit(1)
            .for("update");
        const document = documentRows.at(0);
        if (document === undefined) {
            throw httpErrors.notFound("Project document not found");
        }
        await authorizeProjectManagement({
            db: tx,
            userId,
            projectSlug,
            capability: "project_update",
        });
        const now = new Date();
        await tx
            .update(projectDocumentTable)
            .set({ deletedAt: now })
            .where(eq(projectDocumentTable.id, document.id));
        await tx
            .update(projectDocumentFileTable)
            .set({ deletedAt: now })
            .where(
                and(
                    eq(projectDocumentFileTable.projectDocumentId, document.id),
                    isNull(projectDocumentFileTable.deletedAt),
                ),
            );
    });
    try {
        await cleanupProjectDocumentStorage({
            db,
            documentId,
        });
    } catch (error: unknown) {
        log.error(error, "[ProjectDocument] Immediate storage cleanup failed");
    }
}

export async function cleanupProjectDocumentStorage({
    db,
    projectSlug,
    documentId,
    settledUploadDocumentId,
}: {
    db: PostgresJsDatabase;
    projectSlug?: string;
    documentId?: string;
    // Only the uploader, after its last PUT settles, may bypass the pending grace.
    settledUploadDocumentId?: string;
}): Promise<void> {
    let storage: ProjectDocumentStorage;
    try {
        storage = getStorageConfig();
    } catch (error: unknown) {
        log.error(error, "[ProjectDocument] Storage cleanup is unavailable");
        return;
    }
    // Age DB-created timestamps with the database clock, not a skewed API host.
    // A statement-stable cutoff also allows indexed range scans.
    const stalePendingUploadCutoff = sql`(statement_timestamp() AT TIME ZONE 'UTC') - ${STALE_PENDING_UPLOAD_AGE_MS} * interval '1 millisecond'`;
    // Preserve every pre-conversion URL, including URLs issued under an older
    // configuration with the maximum permitted seven-day lifetime.
    const legacyOriginalCutoff = sql`(statement_timestamp() AT TIME ZONE 'UTC') - ${PROJECT_DOCUMENT_MAX_URL_EXPIRY_SECONDS} * interval '1 second'`;
    const fileRows = await db.transaction(async (tx) => {
        const staleDocumentRows = await tx
            .select({
                documentId: projectDocumentTable.id,
            })
            .from(projectDocumentTable)
            .innerJoin(
                projectDocumentFileTable,
                eq(
                    projectDocumentFileTable.projectDocumentId,
                    projectDocumentTable.id,
                ),
            )
            .innerJoin(
                projectTable,
                eq(projectTable.id, projectDocumentTable.projectId),
            )
            .where(
                and(
                    isNull(projectDocumentTable.deletedAt),
                    isNull(projectDocumentTable.publishedAt),
                    eq(projectDocumentFileTable.status, "pending"),
                    lt(
                        projectDocumentFileTable.createdAt,
                        stalePendingUploadCutoff,
                    ),
                    projectSlug === undefined
                        ? undefined
                        : eq(projectTable.slug, projectSlug),
                    documentId === undefined
                        ? undefined
                        : eq(projectDocumentTable.publicId, documentId),
                ),
            )
            .limit(100);
        const staleDocumentIds = [
            ...new Set(staleDocumentRows.map((row) => row.documentId)),
        ];
        const inactiveDocumentRows = await tx
            .select({ documentId: projectDocumentTable.id })
            .from(projectDocumentTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, projectDocumentTable.projectId),
            )
            .where(
                and(
                    isNull(projectDocumentTable.deletedAt),
                    or(
                        isNotNull(projectTable.deletedAt),
                        isNull(projectTable.currentContentId),
                    ),
                    projectSlug === undefined
                        ? undefined
                        : eq(projectTable.slug, projectSlug),
                    documentId === undefined
                        ? undefined
                        : eq(projectDocumentTable.publicId, documentId),
                ),
            )
            .limit(100);
        const inactiveDocumentIds = inactiveDocumentRows.map(
            (row) => row.documentId,
        );
        const deletedAt = new Date();
        const tombstonedDocumentIds: number[] = [];
        if (staleDocumentIds.length > 0) {
            const rows = await tx
                .update(projectDocumentTable)
                .set({ deletedAt })
                .where(
                    and(
                        inArray(projectDocumentTable.id, staleDocumentIds),
                        isNull(projectDocumentTable.deletedAt),
                        isNull(projectDocumentTable.publishedAt),
                    ),
                )
                .returning({ id: projectDocumentTable.id });
            tombstonedDocumentIds.push(...rows.map((row) => row.id));
        }
        if (inactiveDocumentIds.length > 0) {
            const rows = await tx
                .update(projectDocumentTable)
                .set({ deletedAt })
                .where(
                    and(
                        inArray(projectDocumentTable.id, inactiveDocumentIds),
                        isNull(projectDocumentTable.deletedAt),
                    ),
                )
                .returning({ id: projectDocumentTable.id });
            tombstonedDocumentIds.push(...rows.map((row) => row.id));
        }
        if (tombstonedDocumentIds.length > 0) {
            await tx
                .update(projectDocumentFileTable)
                .set({ deletedAt })
                .where(
                    and(
                        inArray(
                            projectDocumentFileTable.projectDocumentId,
                            tombstonedDocumentIds,
                        ),
                        isNull(projectDocumentFileTable.deletedAt),
                    ),
                );
        }
        return await tx
            .select({
                fileId: projectDocumentFileTable.id,
                objectKey: projectDocumentFileTable.objectKey,
            })
            .from(projectDocumentFileTable)
            .innerJoin(
                projectDocumentTable,
                eq(
                    projectDocumentTable.id,
                    projectDocumentFileTable.projectDocumentId,
                ),
            )
            .innerJoin(
                projectTable,
                eq(projectTable.id, projectDocumentTable.projectId),
            )
            .where(
                and(
                    isNull(projectDocumentFileTable.objectDeletedAt),
                    or(
                        and(
                            isNotNull(projectDocumentFileTable.deletedAt),
                            or(
                                settledUploadDocumentId === undefined
                                    ? undefined
                                    : eq(
                                          projectDocumentTable.publicId,
                                          settledUploadDocumentId,
                                      ),
                                eq(
                                    projectDocumentFileTable.status,
                                    "available",
                                ),
                                lt(
                                    projectDocumentFileTable.createdAt,
                                    stalePendingUploadCutoff,
                                ),
                            ),
                        ),
                        and(
                            isNull(projectDocumentFileTable.deletedAt),
                            eq(projectDocumentFileTable.status, "available"),
                            lt(
                                projectDocumentFileTable.compressedAt,
                                legacyOriginalCutoff,
                            ),
                        ),
                    ),
                    projectSlug === undefined
                        ? undefined
                        : eq(projectTable.slug, projectSlug),
                    documentId === undefined
                        ? undefined
                        : eq(projectDocumentTable.publicId, documentId),
                ),
            )
            .orderBy(asc(projectDocumentFileTable.id))
            .limit(100);
    });
    await Promise.all(
        fileRows.map((file) =>
            originalDeletionLimit(async () => {
                try {
                    await deleteFromS3({
                        s3Key: file.objectKey,
                        bucketName: storage.bucketName,
                        region: storage.region,
                    });
                    const now = new Date();
                    await db
                        .update(projectDocumentFileTable)
                        .set({ objectDeletedAt: now })
                        .where(eq(projectDocumentFileTable.id, file.fileId));
                } catch (error: unknown) {
                    logApiError({
                        logger: log,
                        level: "error",
                        event: { event: "application_error" },
                        error,
                    });
                }
            }),
        ),
    );
    await cleanupProjectDocumentRepresentations({
        db,
        storage,
        projectSlug,
        documentId,
    });
}

export async function fetchProjectPageDocuments({
    db,
    projectId,
    displayLanguageCode,
    requesterUserId,
}: {
    db: PostgresJsDatabase;
    projectId: number;
    displayLanguageCode: SupportedDisplayLanguageCodes;
    requesterUserId: string | undefined;
}): Promise<ProjectPageDocument[]> {
    const rows = await db
        .select({
            documentId: projectDocumentTable.id,
            publicId: projectDocumentTable.publicId,
            defaultLanguageCode: projectDocumentTable.defaultLanguageCode,
            contentType: projectDocumentFileTable.contentType,
            languageCode: projectDocumentLocalizationTable.languageCode,
            name: projectDocumentLocalizationTable.name,
        })
        .from(projectDocumentTable)
        .innerJoin(
            projectTable,
            and(
                eq(projectTable.id, projectDocumentTable.projectId),
                eq(projectTable.directoryVisibility, "listed"),
                isNull(projectTable.deletedAt),
            ),
        )
        .innerJoin(
            projectDocumentFileTable,
            and(
                eq(
                    projectDocumentFileTable.projectDocumentId,
                    projectDocumentTable.id,
                ),
                eq(projectDocumentFileTable.audience, "participant"),
                eq(projectDocumentFileTable.status, "available"),
                isNull(projectDocumentFileTable.deletedAt),
            ),
        )
        .innerJoin(
            projectDocumentLocalizationTable,
            and(
                eq(
                    projectDocumentLocalizationTable.projectDocumentId,
                    projectDocumentTable.id,
                ),
                isNull(projectDocumentLocalizationTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(projectDocumentTable.projectId, projectId),
                isNull(projectDocumentTable.deletedAt),
                isNotNull(projectDocumentTable.publishedAt),
            ),
        )
        .orderBy(
            desc(projectDocumentTable.createdAt),
            desc(projectDocumentTable.id),
        );
    if (rows.length === 0) return [];

    const documentsById = new Map<
        number,
        {
            documentId: string;
            defaultLanguageCode: SupportedDisplayLanguageCodes;
            contentType: (typeof projectDocumentFileTable.$inferSelect)["contentType"];
            localizations: {
                languageCode: SupportedDisplayLanguageCodes;
                name: string;
            }[];
        }
    >();
    for (const row of rows) {
        const document = documentsById.get(row.documentId) ?? {
            documentId: row.publicId,
            defaultLanguageCode: row.defaultLanguageCode,
            contentType: row.contentType,
            localizations: [],
        };
        document.localizations.push({
            languageCode: row.languageCode,
            name: row.name,
        });
        documentsById.set(row.documentId, document);
    }
    const fallbackLanguageCodes = getDisplayLanguageFallbackChain({
        languageCode: displayLanguageCode,
    });
    const canSeeOwnerVersions =
        requesterUserId !== undefined &&
        (await hasProjectCapability({
            db,
            userId: requesterUserId,
            projectId,
            capability: "project_view_restricted_documents",
        }));
    const ownerFiles =
        canSeeOwnerVersions && documentsById.size > 0
            ? await db
                  .select({
                      documentId: projectDocumentFileTable.projectDocumentId,
                      contentType: projectDocumentFileTable.contentType,
                  })
                  .from(projectDocumentFileTable)
                  .where(
                      and(
                          inArray(projectDocumentFileTable.projectDocumentId, [
                              ...documentsById.keys(),
                          ]),
                          eq(projectDocumentFileTable.audience, "owner"),
                          eq(projectDocumentFileTable.status, "available"),
                          isNull(projectDocumentFileTable.deletedAt),
                      ),
                  )
            : [];
    const ownerFilesByDocumentId = new Map(
        ownerFiles.map((file) => [file.documentId, file]),
    );
    return [...documentsById.entries()].flatMap(
        ([id, document]): ProjectPageDocument[] => {
            const ownerFile = ownerFilesByDocumentId.get(id);
            const localizationsByLanguageCode = new Map(
                document.localizations.map((localization) => [
                    localization.languageCode,
                    localization,
                ]),
            );
            const localization =
                fallbackLanguageCodes
                    .map((languageCode) =>
                        localizationsByLanguageCode.get(languageCode),
                    )
                    .find((candidate) => candidate !== undefined) ??
                localizationsByLanguageCode.get(document.defaultLanguageCode) ??
                document.localizations.at(0);
            return localization === undefined
                ? []
                : [
                      {
                          documentId: document.documentId,
                          languageCode: localization.languageCode,
                          name: localization.name,
                          versions: {
                              participant: {
                                  audience: "participant",
                                  contentType: document.contentType,
                              },
                              owner:
                                  ownerFile === undefined
                                      ? undefined
                                      : {
                                            audience: "owner",
                                            contentType: ownerFile.contentType,
                                        },
                          },
                      },
                  ];
        },
    );
}

export type ProjectDocumentAccessAuthorization =
    | { type: "public" }
    | { type: "facilitator"; userId: string };

export async function accessProjectDocument({
    db,
    request,
    authorization,
    acceptedEncodings = ["gzip", "identity"],
}: {
    db: PostgresJsDatabase;
    request: AccessProjectDocumentRequest;
    authorization: ProjectDocumentAccessAuthorization;
    acceptedEncodings?: readonly ProjectDocumentEncoding[];
}): Promise<AccessProjectDocumentResponse> {
    const access = await db.transaction(async (tx) => {
        const documentRows = await tx
            .select({
                id: projectDocumentTable.id,
                projectId: projectDocumentTable.projectId,
                defaultLanguageCode: projectDocumentTable.defaultLanguageCode,
            })
            .from(projectDocumentTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, projectDocumentTable.projectId),
            )
            .where(
                and(
                    eq(projectTable.slug, request.projectSlug),
                    eq(projectTable.directoryVisibility, "listed"),
                    isNotNull(projectTable.currentContentId),
                    isNull(projectTable.deletedAt),
                    eq(projectDocumentTable.publicId, request.documentId),
                    isNull(projectDocumentTable.deletedAt),
                    isNotNull(projectDocumentTable.publishedAt),
                ),
            )
            .limit(1)
            .for("share");
        const document = documentRows.at(0);
        if (document === undefined) {
            throw httpErrors.notFound("Project document not found");
        }
        if (
            request.audience === "owner" &&
            (authorization.type !== "facilitator" ||
                !(await hasProjectCapability({
                    db: tx,
                    userId: authorization.userId,
                    projectId: document.projectId,
                    capability: "project_view_restricted_documents",
                })))
        ) {
            throw httpErrors.forbidden(
                "Only project facilitators can access the facilitator version",
            );
        }
        const fileRows = await tx
            .select({
                id: projectDocumentFileTable.id,
                audience: projectDocumentFileTable.audience,
                objectKey: projectDocumentFileTable.objectKey,
                contentType: projectDocumentFileTable.contentType,
                htmlScriptsEnabled: projectDocumentFileTable.htmlScriptsEnabled,
                compressedAt: projectDocumentFileTable.compressedAt,
                objectDeletedAt: projectDocumentFileTable.objectDeletedAt,
                // Capture the signing instant while holding this file's lock.
                // Use the cutover/cleanup clock, not this API instance's clock.
                signingDate:
                    sql`date_trunc('second', clock_timestamp() AT TIME ZONE 'UTC')`.mapWith(
                        projectDocumentFileTable.createdAt,
                    ),
            })
            .from(projectDocumentFileTable)
            .where(
                and(
                    eq(projectDocumentFileTable.projectDocumentId, document.id),
                    eq(projectDocumentFileTable.status, "available"),
                    isNull(projectDocumentFileTable.deletedAt),
                    eq(projectDocumentFileTable.audience, request.audience),
                ),
            )
            .for("share");
        const selectedFile = fileRows.at(0);
        if (selectedFile === undefined) {
            throw httpErrors.notFound("Project document file not found");
        }
        const representations =
            selectedFile.compressedAt !== null
                ? await tx
                      .select({
                          encoding: projectDocumentRepresentationTable.encoding,
                          objectKey:
                              projectDocumentRepresentationTable.objectKey,
                      })
                      .from(projectDocumentRepresentationTable)
                      .where(
                          and(
                              eq(
                                  projectDocumentRepresentationTable.fileId,
                                  selectedFile.id,
                              ),
                              eq(
                                  projectDocumentRepresentationTable.status,
                                  "available",
                              ),
                              isNull(
                                  projectDocumentRepresentationTable.deletedAt,
                              ),
                              isNull(
                                  projectDocumentRepresentationTable.objectDeletedAt,
                              ),
                          ),
                      )
                : [];
        const selectedObjectKey = acceptedEncodings
            .map((encoding) => {
                if (encoding === "identity")
                    return selectedFile.compressedAt === null &&
                        selectedFile.objectDeletedAt === null
                        ? selectedFile.objectKey
                        : undefined;
                return representations.find(
                    (candidate) => candidate.encoding === encoding,
                )?.objectKey;
            })
            .find((objectKey) => objectKey !== undefined);
        if (selectedObjectKey === undefined) {
            throw httpErrors.notAcceptable(
                "No acceptable document encoding is available",
            );
        }
        const contentType = selectedFile.contentType;
        if (
            request.mode === "inline" &&
            !isInlineProjectDocumentContentType(contentType)
        ) {
            throw httpErrors.badRequest(
                "This document cannot be viewed inline",
            );
        }
        const localizationRows = await tx
            .select({
                languageCode: projectDocumentLocalizationTable.languageCode,
                downloadFileName:
                    projectDocumentLocalizationTable.downloadFileName,
            })
            .from(projectDocumentLocalizationTable)
            .where(
                and(
                    eq(
                        projectDocumentLocalizationTable.projectDocumentId,
                        document.id,
                    ),
                    isNull(projectDocumentLocalizationTable.deletedAt),
                ),
            );
        const filenamesByLanguageCode = new Map(
            localizationRows.map((localization) => [
                localization.languageCode,
                localization.downloadFileName,
            ]),
        );
        const downloadFileName =
            getDisplayLanguageFallbackChain({
                languageCode: request.languageCode,
            })
                .map((languageCode) =>
                    filenamesByLanguageCode.get(languageCode),
                )
                .find((candidate) => candidate !== undefined) ??
            filenamesByLanguageCode.get(document.defaultLanguageCode) ??
            localizationRows.at(0)?.downloadFileName;
        if (downloadFileName === undefined) {
            throw httpErrors.notFound(
                "Project document localization not found",
            );
        }
        return {
            selectedFile,
            selectedObjectKey,
            signingDate: selectedFile.signingDate,
            downloadFileName: getProjectDocumentDownloadFileName({
                fileName: downloadFileName,
                audience: selectedFile.audience,
                languageCode: request.languageCode,
            }),
        };
    });
    const { bucketName, region } = getStorageConfig();
    const signedUrl = await generatePresignedUrl({
        s3Key: access.selectedObjectKey,
        bucketName,
        region,
        expiresIn: config.PROJECT_DOCUMENTS_S3_PRESIGNED_URL_EXPIRY_SECONDS,
        responseContentType: access.selectedFile.contentType,
        responseContentDisposition: buildProjectDocumentContentDisposition({
            mode: request.mode,
            fileName: access.downloadFileName,
        }),
        responseCacheControl:
            access.selectedFile.audience === "owner"
                ? "private, no-store"
                : undefined,
        signingDate: access.signingDate,
    });
    return {
        ...signedUrl,
        downloadFileName: access.downloadFileName,
        contentType: access.selectedFile.contentType,
        audience: access.selectedFile.audience,
        htmlScriptsEnabled: access.selectedFile.htmlScriptsEnabled,
    };
}
