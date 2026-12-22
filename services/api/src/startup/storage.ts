import { type PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { config, log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import * as projectDocumentService from "@/service/projectDocument.js";
import * as conversationExportService from "@/service/conversationExport/index.js";
import { validateS3Access } from "@/service/s3.js";
import type { FastifyInstance } from "fastify";

export async function configureStorage({
    server,
    db,
}: {
    server: FastifyInstance;
    db: PostgresDatabase;
}) {
    let stopExportCleanup: (() => Promise<void>) | undefined;
    if (config.EXPORT_CONVOS_ENABLED) {
        if (
            !config.EXPORT_CONVOS_AWS_S3_BUCKET_NAME ||
            !config.EXPORT_CONVOS_AWS_S3_REGION
        ) {
            log.error(
                "[API] S3 configuration missing but export feature is enabled",
            );
            throw new Error("Cannot initialize API storage");
        }
        try {
            await validateS3Access({
                bucketName: config.EXPORT_CONVOS_AWS_S3_BUCKET_NAME,
            });
            stopExportCleanup =
                conversationExportService.startExportCleanup(db);
        } catch (error) {
            logApiError({
                logger: log,
                level: "error",
                event: {
                    event: "dependency_failed",
                    failure: "exportValidation",
                },
                error,
            });
            throw new Error("Cannot initialize API storage");
        }
    }

    const hasProjectDocumentBucket =
        config.PROJECT_DOCUMENTS_AWS_S3_BUCKET_NAME !== undefined;
    const hasProjectDocumentRegion =
        config.PROJECT_DOCUMENTS_AWS_S3_REGION !== undefined;
    let projectDocumentCleanupInterval: NodeJS.Timeout | undefined;
    let projectDocumentCleanup: Promise<void> | undefined;

    async function cleanupProjectDocuments(): Promise<void> {
        try {
            await projectDocumentService.cleanupProjectDocumentStorage({ db });
        } catch (error: unknown) {
            logApiError({
                logger: log,
                level: "error",
                event: {
                    event: "application_error",
                    failure: "documentCleanup",
                },
                error,
            });
        } finally {
            projectDocumentCleanup = undefined;
        }
    }

    function runProjectDocumentCleanup(): void {
        projectDocumentCleanup ??= cleanupProjectDocuments();
    }
    if (hasProjectDocumentBucket !== hasProjectDocumentRegion) {
        log.error(
            "[API] Both project document S3 bucket and region must be configured",
        );
        throw new Error("Cannot initialize API storage");
    }
    if (
        config.PROJECT_DOCUMENTS_AWS_S3_BUCKET_NAME !== undefined &&
        config.PROJECT_DOCUMENTS_AWS_S3_REGION !== undefined
    ) {
        try {
            await validateS3Access({
                bucketName: config.PROJECT_DOCUMENTS_AWS_S3_BUCKET_NAME,
                region: config.PROJECT_DOCUMENTS_AWS_S3_REGION,
            });
            runProjectDocumentCleanup();
            projectDocumentCleanupInterval = setInterval(
                runProjectDocumentCleanup,
                15 * 60 * 1000,
            );
            projectDocumentCleanupInterval.unref();
        } catch (error: unknown) {
            logApiError({
                logger: log,
                level: "error",
                event: {
                    event: "dependency_failed",
                    failure: "documentValidation",
                },
                error,
            });
            throw new Error("Cannot initialize API storage");
        }
    }

    server.addHook("onClose", async () => {
        clearInterval(projectDocumentCleanupInterval);
        await Promise.all([projectDocumentCleanup, stopExportCleanup?.()]);
    });
}
