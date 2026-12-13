import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { ConversationEmailUpdateService } from "@/service/conversationEmailUpdate.js";
import {
    getConversationEmailUpdateActor,
    getOwnedEmailUpdateReviewId,
    getOwnedEmailUpdateTestId,
} from "@/service/conversationEmailUpdateAuthorization.js";
import { saveConversationOnboardingPreference } from "@/service/conversationOnboarding.js";
import {
    hasScopedProjectCapability,
    requireConversationCapabilityBySlug,
    requireProjectCapabilityBySlug,
} from "@/service/organizationAuthorization.js";
import { Dto } from "@/shared/types/dto.js";
import type { RequestAuthentication } from "./request.js";

interface ConversationEmailUpdateOptions {
    db: PostgresJsDatabase;
    auth: Pick<
        RequestAuthentication,
        "requireAuthenticatedUserId" | "requireRegisteredDevice"
    >;
    service: ConversationEmailUpdateService;
    emailUpdateOptions: Parameters<
        typeof saveConversationOnboardingPreference
    >[0]["emailUpdateOptions"];
    devPreviewsEnabled: boolean;
}

export const conversationEmailUpdateRoutes: FastifyPluginCallbackZod<
    ConversationEmailUpdateOptions
> = (
    api,
    { db, auth, service, emailUpdateOptions, devPreviewsEnabled },
    done,
) => {
    async function requireActor(request: FastifyRequest) {
        return await getConversationEmailUpdateActor({
            db,
            userId: await auth.requireAuthenticatedUserId(request),
        });
    }

    async function getReviewAccess({
        request,
        updateId,
    }: {
        request: FastifyRequest;
        updateId: string;
    }) {
        const actor = await requireActor(request);
        return {
            ...actor,
            ownedReviewId: await getOwnedEmailUpdateReviewId({
                db,
                userId: actor.userId,
                updateId,
            }),
        };
    }

    api.post(
        "/conversation/email-update/draft/prepare",
        {
            schema: {
                body: Dto.conversationEmailUpdatePrepareDraftOpenApiRequest,
                response: {
                    200: Dto.conversationEmailUpdatePrepareDraftResponse,
                },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await service.prepareDraft({
                ...(await requireActor(request)),
                request: Dto.conversationEmailUpdatePrepareDraftRequest.parse(
                    request.body,
                ),
            });
        },
    );
    api.post(
        "/conversation/email-update/draft/cancel",
        {
            schema: {
                body: Dto.conversationEmailUpdateCancelDraftRequest,
                response: {
                    200: Dto.conversationEmailUpdateCancelDraftResponse,
                },
            },
        },
        async (request) =>
            await service.cancelDraft({
                ownedReviewId: await getOwnedEmailUpdateReviewId({
                    db,
                    userId: await auth.requireAuthenticatedUserId(request),
                    updateId: request.body.updateId,
                }),
            }),
    );
    api.post(
        "/conversation/email-update/history/preview",
        {
            schema: {
                body: Dto.conversationEmailUpdatePreviewRequest,
                response: { 200: Dto.conversationEmailUpdatePreviewResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await service.previewHistory({
                ...(await requireActor(request)),
                request: request.body,
            });
        },
    );

    if (devPreviewsEnabled) {
        api.post(
            "/conversation/email-update/dev/compare",
            {
                config: { rateLimit: { max: 30, timeWindow: 60_000 } },
                schema: {
                    body: Dto.conversationEmailUpdateDevComparisonOpenApiRequest,
                    response: {
                        200: Dto.conversationEmailUpdateDevComparisonResponse,
                    },
                },
            },
            async (request, reply) => {
                reply.header("Cache-Control", "no-store");
                return await service.compareDev({
                    ...(await requireActor(request)),
                    request:
                        Dto.conversationEmailUpdateDevComparisonRequest.parse(
                            request.body,
                        ),
                });
            },
        );
        api.post(
            "/conversation/email-update/dev/preview",
            {
                config: { rateLimit: { max: 30, timeWindow: 60_000 } },
                schema: {
                    body: Dto.conversationEmailUpdateDevPreviewRequest,
                    response: {
                        200: Dto.conversationEmailUpdatePreviewResponse,
                    },
                },
            },
            async (request, reply) => {
                reply.header("Cache-Control", "no-store");
                return await service.previewDev(request.body);
            },
        );
    }

    api.post(
        "/conversation/email-update/workspace/get",
        {
            schema: {
                body: Dto.conversationEmailUpdateWorkspaceRequest,
                response: {
                    200: Dto.conversationEmailUpdateWorkspaceOpenApiResponse,
                },
            },
        },
        async (request) =>
            await service.getWorkspace({
                ...(await requireActor(request)),
                request: request.body,
            }),
    );
    api.post(
        "/conversation/email-update/history/list",
        {
            schema: {
                body: Dto.conversationEmailUpdateHistoryListRequest,
                response: {
                    200: Dto.conversationEmailUpdateHistoryListResponse,
                },
            },
        },
        async (request) =>
            await service.listHistory({
                ...(await requireActor(request)),
                request: request.body,
            }),
    );
    api.post(
        "/conversation/email-update/history/detail",
        {
            schema: {
                body: Dto.conversationEmailUpdateHistoryDetailRequest,
                response: {
                    200: Dto.conversationEmailUpdateHistoryDetailResponse,
                },
            },
        },
        async (request) =>
            await service.getHistoryDetail({
                ...(await requireActor(request)),
                request: request.body,
            }),
    );
    api.post(
        "/conversation/email-update/audience/estimate",
        {
            schema: {
                body: Dto.conversationEmailUpdateAudienceEstimateOpenApiRequest,
                response: {
                    200: Dto.conversationEmailUpdateAudienceEstimateResponse,
                },
            },
        },
        async (request) =>
            await service.estimateAudience({
                ...(await requireActor(request)),
                request:
                    Dto.conversationEmailUpdateAudienceEstimateRequest.parse(
                        request.body,
                    ),
            }),
    );
    api.post(
        "/conversation/email-update/test/send",
        {
            schema: {
                body: Dto.conversationEmailUpdateSendTestOpenApiRequest,
                response: { 200: Dto.conversationEmailUpdateSendTestResponse },
            },
        },
        async (request) =>
            await service.sendTest({
                ...(await getReviewAccess({
                    request,
                    updateId: request.body.updateId,
                })),
                request: Dto.conversationEmailUpdateSendTestRequest.parse(
                    request.body,
                ),
            }),
    );
    api.post(
        "/conversation/email-update/test/status",
        {
            schema: {
                body: Dto.conversationEmailUpdateTestStatusRequest,
                response: {
                    200: Dto.conversationEmailUpdateTestStatusResponse,
                },
            },
        },
        async (request) =>
            await service.getTestStatus({
                ownedTestId: await getOwnedEmailUpdateTestId({
                    db,
                    userId: await auth.requireAuthenticatedUserId(request),
                    testAttemptId: request.body.testAttemptId,
                }),
            }),
    );
    api.post(
        "/conversation/email-update/send",
        {
            schema: {
                body: Dto.conversationEmailUpdateSendRequest,
                response: { 200: Dto.conversationEmailUpdateSendResponse },
            },
        },
        async (request) =>
            await service.send({
                ...(await getReviewAccess({
                    request,
                    updateId: request.body.updateId,
                })),
                request: request.body,
            }),
    );

    api.post(
        "/conversation/email-update/preferences/get",
        {
            schema: {
                body: Dto.conversationEmailUpdatePreferencesRequest,
                response: {
                    200: Dto.conversationEmailUpdatePreferencesResponse,
                },
            },
        },
        async (request) =>
            await service.getPreferences({
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );
    api.post(
        "/conversation/onboarding/preference/save",
        {
            schema: {
                body: Dto.conversationOnboardingPreferenceSaveRequest,
                response: {
                    200: Dto.conversationOnboardingPreferenceSaveResponse,
                },
            },
        },
        async (request) => {
            const { deviceStatus } =
                await auth.requireRegisteredDevice(request);
            return await saveConversationOnboardingPreference({
                db,
                deviceStatus,
                request: request.body,
                emailUpdateOptions,
            });
        },
    );
    api.post(
        "/conversation/email-update/preferences/update",
        {
            schema: {
                body: Dto.conversationEmailUpdatePreferenceUpdateRequest,
                response: {
                    200: Dto.conversationEmailUpdatePreferenceUpdateResponse,
                },
            },
        },
        async (request) =>
            await service.updatePreference({
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );
    api.post(
        "/conversation/email-update/preferences/conversations/get",
        {
            schema: {
                body: Dto.conversationEmailUpdatePreferenceConversationsRequest,
                response: {
                    200: Dto.conversationEmailUpdatePreferenceConversationsResponse,
                },
            },
        },
        async (request) =>
            await service.getPreferenceConversations({
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );

    api.post(
        "/conversation/email-update/configuration/get",
        {
            schema: {
                body: Dto.conversationEmailUpdateConfigurationRequest,
                response: {
                    200: Dto.conversationEmailUpdateConfigurationResponse,
                },
            },
        },
        async (request) => {
            const userId = await auth.requireAuthenticatedUserId(request);
            const { body } = request;
            return await service.getConfiguration({
                canConfigure: await hasScopedProjectCapability({
                    db,
                    userId,
                    capability: "conversation_email_update",
                    target:
                        body.target === "project"
                            ? { kind: "project", projectSlug: body.projectSlug }
                            : {
                                  kind: "conversation",
                                  conversationSlugId: body.conversationSlugId,
                              },
                }),
                request: body,
            });
        },
    );
    api.post(
        "/conversation/email-update/configuration/update",
        {
            schema: {
                body: Dto.conversationEmailUpdateConfigurationUpdateRequest,
                response: {
                    200: Dto.conversationEmailUpdateConfigurationUpdateResponse,
                },
            },
        },
        async (request) => {
            const userId = await auth.requireAuthenticatedUserId(request);
            if (request.body.target === "project") {
                await requireProjectCapabilityBySlug({
                    db,
                    userId,
                    projectSlug: request.body.projectSlug,
                    capability: "conversation_email_update",
                });
            } else {
                await requireConversationCapabilityBySlug({
                    db,
                    userId,
                    conversationSlugId: request.body.conversationSlugId,
                    capability: "conversation_email_update",
                });
            }
            return await service.updateConfiguration({
                userId,
                request: request.body,
            });
        },
    );

    api.post(
        "/conversation/email-update/summary/get",
        {
            schema: {
                body: Dto.conversationEmailUpdateConversationSummaryRequest,
                response: {
                    200: Dto.conversationEmailUpdateConversationSummaryResponse,
                },
            },
        },
        async (request) =>
            await service.getConversationSummary({
                ...(await requireActor(request)),
                request: request.body,
            }),
    );
    api.post(
        "/project/email-update/summary/get",
        {
            schema: {
                body: Dto.conversationEmailUpdateProjectSummaryRequest,
                response: {
                    200: Dto.conversationEmailUpdateProjectSummaryResponse,
                },
            },
        },
        async (request) =>
            await service.getProjectSummary({
                ...(await requireActor(request)),
                request: request.body,
            }),
    );
    done();
};
