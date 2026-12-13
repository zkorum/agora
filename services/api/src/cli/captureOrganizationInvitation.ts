import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { drizzle } from "drizzle-orm/postgres-js";
import { z } from "zod";
import { config, log, server } from "../app.js";
import { organizationInvitationSlugId } from "../shared/types/organization-roster.js";
import { logApiError } from "../logging/privacy.js";
import { deliverNextOrganizationInvitation } from "../service/organizationInvitationEmail.js";
import { createPostgresClient } from "../shared-backend/db.js";

async function capture(): Promise<void> {
    const origin = config.ORGANIZATION_INVITATION_FRONTEND_ORIGIN;
    if (
        config.ORGANIZATION_INVITATION_EMAIL_MODE !== "mock" ||
        origin === undefined
    )
        throw new Error(
            "Explicit mock invitation delivery configuration is required",
        );

    const { values } = parseArgs({
        options: { invitation: { type: "string" }, output: { type: "string" } },
    });
    const invitationSlugId = organizationInvitationSlugId.parse(
        values.invitation,
    );
    const output = z.string().min(1).parse(values.output);
    const client = await createPostgresClient(config, log);
    try {
        const outcome = await deliverNextOrganizationInvitation({
            db: drizzle({ client }),
            frontendOrigin: new URL(origin),
            invitationSlugId,
            deliver: async (message) => {
                await writeFile(output, JSON.stringify(message, null, 2), {
                    flag: "wx",
                    mode: 0o600,
                });
            },
        });
        if (outcome !== "sent") process.exitCode = 2;
    } finally {
        await client.end({ timeout: 5 });
    }
}

try {
    await capture();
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
