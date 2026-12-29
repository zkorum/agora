import { parseArgs } from "node:util";
import { openAsBlob } from "node:fs";
import { readFile } from "node:fs/promises";
import { drizzle } from "drizzle-orm/postgres-js";
import { z } from "zod";
import { config, log, server } from "../app.js";
import { logApiError } from "../logging/privacy.js";
import { createManagedMedia } from "../service/managedMedia.js";
import { importLegacyImage } from "../service/importLegacyImage.js";
import { readOrganizationHandleRequest } from "../shared/types/organization-handles.js";
import { readProjectBannerRequest } from "../shared/types/project-banner.js";
import { createPostgresClient } from "../shared-backend/db.js";

const legacyImage = z.strictObject({
    userId: z.uuid(),
    expectedUrl: z.url(),
    file: z.string().min(1),
    target: z.union([
        readOrganizationHandleRequest,
        readProjectBannerRequest.extend({
            attributionSlugId: z
                .string()
                .regex(/^[A-Za-z0-9_-]{22}$/)
                .optional(),
        }),
    ]),
});

async function main() {
    const { values } = parseArgs({
        options: {
            apply: { type: "boolean", default: false },
            legacy: { type: "string" },
        },
    });
    const client = await createPostgresClient(config, log);
    try {
        const db = drizzle({ client });
        const media = createManagedMedia({ db, settings: config.managedMedia });
        if (values.legacy !== undefined) {
            const input = legacyImage.parse(
                JSON.parse(await readFile(values.legacy, "utf8")),
            );
            await importLegacyImage({
                ...input,
                editors: {
                    db,
                    media,
                    mediaOrigin: config.serverUrl,
                    baseImageServiceUrl: config.IMAGES_SERVICE_BASE_URL,
                },
                file: new File([await openAsBlob(input.file)], "image"),
                apply: values.apply,
            });
            return;
        }
        const count = await media.backfill({ apply: values.apply });
        log.info({ count }, "Published managed images scanned");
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
