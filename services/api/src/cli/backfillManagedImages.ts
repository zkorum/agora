import { parseArgs } from "node:util";
import { drizzle } from "drizzle-orm/postgres-js";
import { config, log, server } from "../app.js";
import { logApiError } from "../logging/privacy.js";
import { createManagedMedia } from "../service/managedMedia.js";
import { importLegacyImages } from "../service/importLegacyImages.js";
import { createPostgresClient } from "../shared-backend/db.js";

async function main() {
    const { values } = parseArgs({
        options: {
            apply: { type: "boolean", default: false },
            repair: { type: "boolean", default: false },
        },
    });
    const client = await createPostgresClient(config, log);
    try {
        const db = drizzle({ client });
        const media = createManagedMedia({ db, settings: config.managedMedia });
        const managed = await media.backfill(values);
        log.info({ count: managed.count }, "Published managed images scanned");
        const legacy = await importLegacyImages({
            db,
            storage: media,
            baseImageServiceUrl: config.IMAGES_SERVICE_BASE_URL,
            apply: values.apply,
        });
        log.info({ count: legacy.eligible }, "Eligible legacy images");
        log.info({ count: legacy.skipped }, "Skipped legacy images");
        if (values.apply)
            log.info({ count: legacy.imported }, "Imported legacy images");
        const count = managed.failed + legacy.failed;
        if (count) {
            log.warn({ count }, "Image backfill failures");
            process.exitCode = 1;
        }
    } finally {
        await client.end({ timeout: 5 });
    }
}

try {
    await main();
} catch (error) {
    logApiError({
        logger: log,
        level: "error",
        event: { event: "application_error" },
        error,
    });
    process.exitCode = 1;
} finally {
    await server.close();
}
