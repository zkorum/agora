import { httpErrors } from "@fastify/sensible";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ConversationEmailUpdateSnsIngressService } from "@/service/conversationEmailUpdateSns.js";
import { confirmSubscription } from "@/service/snsFeedback.js";
import { dependencyCall } from "@/shared-backend/dependencyDiagnostics.js";
import type { ConversationEmailUpdateSnsSimulator } from "@/service/conversationEmailUpdateSnsSimulator.js";
import { Dto } from "@/shared/types/dto.js";

interface ConversationEmailUpdateSnsOptions {
    ingress: ConversationEmailUpdateSnsIngressService | undefined;
    simulator: ConversationEmailUpdateSnsSimulator | undefined;
    isSimulatorEnabled: () => boolean;
    simulatorRateLimitKey: (authorization: string | undefined) => string;
    requireSiteOrgAdmin: (request: FastifyRequest) => Promise<string>;
}

function parseSnsRequestBody(rawPayload: unknown): unknown {
    if (typeof rawPayload !== "string") return rawPayload;
    try {
        const parsedPayload: unknown = JSON.parse(rawPayload);
        return parsedPayload;
    } catch {
        throw httpErrors.badRequest("Invalid SNS JSON payload");
    }
}

export const conversationEmailUpdateSnsRoutes: FastifyPluginCallbackZod<
    ConversationEmailUpdateSnsOptions
> = (
    api,
    {
        ingress,
        simulator,
        isSimulatorEnabled,
        simulatorRateLimitKey,
        requireSiteOrgAdmin,
    },
    done,
) => {
    if (simulator !== undefined) {
        api.post(
            "/dev/conversation/email-update/sns/simulate",
            {
                config: {
                    rateLimit: {
                        max: 60,
                        timeWindow: 60_000,
                        groupId: "conversation-email-update-sns-simulator",
                        keyGenerator: (request) =>
                            simulatorRateLimitKey(
                                request.headers.authorization,
                            ),
                    },
                },
                schema: {
                    body: Dto.conversationEmailUpdateSnsSimulatorRequest,
                    response: {
                        200: Dto.conversationEmailUpdateSnsSimulatorResponse,
                    },
                },
            },
            async (request) => {
                if (!isSimulatorEnabled()) throw httpErrors.notFound();
                await requireSiteOrgAdmin(request);
                return await simulator.simulate(request.body);
            },
        );
    }

    api.post(
        "/webhook/conversation-email-update/sns",
        {
            config: {
                rateLimit: {
                    max: 60,
                    timeWindow: 60_000,
                    groupId: "conversation-email-update-sns",
                },
            },
            schema: { body: z.unknown(), security: [] },
        },
        async (request, reply) => {
            if (ingress === undefined) {
                throw httpErrors.serviceUnavailable(
                    "Conversation Email Updates SNS ingress is not configured",
                );
            }
            const result = await dependencyCall({
                dependency: "sns",
                operation: "IngestNotification",
                purpose: "conversation_update",
                run: () => ingress.ingest(parseSnsRequestBody(request.body)),
            });
            if (result.kind === "subscription_confirmation") {
                await confirmSubscription({
                    url: result.subscribeUrl,
                    purpose: "conversation_update",
                    log: request.log,
                });
            }
            await reply.status(204).send();
        },
    );
    done();
};
