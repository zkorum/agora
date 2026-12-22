import type { PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import type { ImportBuffer, ImportSource } from "../importBuffer.js";
import type { ImportRequest } from "../importQueueContract.js";
import type {
    GetConversationImportStatusResponse,
    GetActiveImportResponse,
} from "@/shared/types/dto.js";
import type { RealtimeSSEManager } from "../realtimeSSE.js";
import * as database from "./database.js";
import { createImportStartedNotification } from "./notifications.js";
import { parseImportCsvFiles, type CsvFiles } from "../csvImport.js";
import { httpErrors } from "@fastify/sensible";
import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";

interface ImportParams {
    db: PostgresDatabase;
    userId: string;
    projectId: number;
    formData: Required<ImportRequest["formData"]>;
    didWrite: string;
    importBuffer: ImportBuffer;
    realtimeSSEManager: RealtimeSSEManager;
}

interface RequestConversationImportResult {
    importSlugId: string;
}

export async function requestConversationImport({
    files,
    ...params
}: ImportParams & {
    files: CsvFiles;
}): Promise<RequestConversationImportResult> {
    const checked = await parseImportCsvFiles(files);
    return enqueueImport({
        ...params,
        source: { type: "csv", files: checked },
    });
}

export function requestUrlImport({
    polisUrl,
    ...params
}: ImportParams & {
    polisUrl: string;
}): Promise<RequestConversationImportResult> {
    return enqueueImport({ ...params, source: { type: "url", polisUrl } });
}

async function enqueueImport({
    db,
    userId,
    projectId,
    source,
    formData,
    didWrite,
    importBuffer,
    realtimeSSEManager,
}: ImportParams & {
    source: ImportSource;
}): Promise<RequestConversationImportResult> {
    const record = await database.createImportRecord({ db, userId });

    if (record.status === "active_import_exists") {
        throw httpErrors.conflict(
            "You already have an import in progress. Please wait for it to complete before starting a new one.",
        );
    }

    const { importId, importSlugId } = record;
    try {
        await importBuffer.addImport({
            ...source,
            importSlugId,
            userId,
            actorUserId: userId,
            projectId,
            formData,
            didWrite,
        });
    } catch (error) {
        try {
            await database.markImportFailed({
                db,
                importSlugId,
                failureReason: "processing_error",
            });
        } catch (markFailedError) {
            logApiError({
                logger: log,
                level: "error",
                event: {
                    event: "application_error",
                    failure: "importFailureStatus",
                },
                error: markFailedError,
            });
        }
        throw error;
    }

    await createImportStartedNotification({
        db,
        userId,
        importId,
        notification: {
            type: "import_started",
            routeTarget: { type: "import", importSlugId },
        },
        realtimeSSEManager,
    });

    return { importSlugId };
}

export const getConversationImportAccessState =
    database.getConversationImportAccessState;

interface GetConversationImportStatusParams {
    db: PostgresDatabase;
    importSlugId: string;
    userId: string;
}

/**
 * Get the status of a CSV import
 */
export async function getConversationImportStatus(
    params: GetConversationImportStatusParams,
): Promise<GetConversationImportStatusResponse | null> {
    const result = await database.getImportStatus(params);
    if (result === null) {
        return null;
    }

    const importSlugId = params.importSlugId;
    const { status, conversationSlugId, failureReason, createdAt, updatedAt } =
        result;

    // Return discriminated union based on status
    if (status === "processing") {
        return {
            status: "processing",
            importSlugId,
            createdAt,
            updatedAt,
        };
    } else if (status === "completed") {
        if (conversationSlugId === null) {
            throw new Error(
                "conversationSlugId should not be null for completed status",
            );
        }
        return {
            status: "completed",
            importSlugId,
            conversationSlugId,
            createdAt,
            updatedAt,
        };
    } else {
        // status === "failed"
        return {
            status: "failed",
            importSlugId,
            failureReason: failureReason ?? undefined,
            createdAt,
            updatedAt,
        };
    }
}

interface GetActiveImportForUserParams {
    db: PostgresDatabase;
    userId: string;
}

/**
 * Get the active (processing) import for a user, if any
 * Returns null if no active import exists
 */
export async function getActiveImportForUser(
    params: GetActiveImportForUserParams,
): Promise<GetActiveImportResponse> {
    const result = await database.getActiveImportForUser(params);

    if (result === null) {
        return { hasActiveImport: false };
    }

    return {
        hasActiveImport: true,
        importSlugId: result.importSlugId,
        createdAt: result.createdAt,
    };
}
