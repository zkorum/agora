import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { OrganizationInvitationSesSettings } from "@/service/organizationInvitationEmailConfig.js";
import { createOrganizationInvitationFeedbackIngress } from "@/service/organizationInvitationEmailFeedback.js";
import { confirmSubscription } from "@/service/snsFeedback.js";
import { dependencyCall } from "@/shared-backend/dependencyDiagnostics.js";

interface OrganizationInvitationEmailFeedbackOptions {
    db: PostgresJsDatabase;
    settings: OrganizationInvitationSesSettings;
}

export const organizationInvitationEmailFeedbackRoutes: FastifyPluginCallbackZod<
    OrganizationInvitationEmailFeedbackOptions
> = (api, { db, settings }, done) => {
    const ingest = createOrganizationInvitationFeedbackIngress({
        db,
        settings,
    });
    api.post(
        "/webhook/organization-invitation/sns",
        {
            bodyLimit: 256 * 1024,
            config: {
                rateLimit: {
                    max: 120,
                    timeWindow: 60_000,
                    groupId: "organization-invitation-sns",
                },
            },
            schema: { hide: true },
        },
        async (request, reply) => {
            let payload = request.body;
            if (typeof payload === "string") {
                try {
                    payload = JSON.parse(payload);
                } catch {
                    throw httpErrors.badRequest("Invalid invitation SNS JSON");
                }
            }
            const subscribeUrl = await dependencyCall({
                dependency: "sns",
                operation: "IngestNotification",
                purpose: "invitation",
                run: () => ingest(payload),
            });
            if (subscribeUrl !== undefined) {
                await confirmSubscription({
                    url: subscribeUrl,
                    purpose: "invitation",
                    log: request.log,
                });
            }
            await reply.code(204).send();
        },
    );
    done();
};
