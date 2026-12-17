import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { createContentTranslationAvailabilityService } from "@/service/contentTranslationAvailability.js";
import type { createConversationWriteService } from "@/service/conversationWrite.js";
import {
    listManagedGatheringResponses,
    moderateManagedGatheringResponse,
    readManagedGatheringResponseHistory,
    readManagedGatheringSeed,
    readOwnGatheringResponse,
    saveManagedGatheringSeed,
} from "@/service/gathering.js";
import {
    readPublishedComparisonSetup,
    readPublishedGatheringSetup,
    readPublishedMappingSetup,
    readPublishedQvSetup,
    resolveManagementConversation,
    savePublishedQvItems,
} from "@/service/managementLinks.js";
import {
    getProjectConversationOrder,
    saveProjectConversationOrder,
} from "@/service/projectConversationOrder.js";
import {
    changeManagedProjectListing,
    readManagedProjectShare,
} from "@/service/projectLinks.js";
import {
    getProjectManagementNavigation,
    getProjectManagementOverview,
} from "@/service/projectManagement.js";
import {
    readPublishedMappingResultPreference,
    savePublishedMappingResultPreference,
} from "@/service/publishedMappingResultPreference.js";
import { getPublishedParticipationSettings } from "@/service/publishedParticipationSettings.js";
import { Dto } from "@/shared/types/dto.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

interface ProjectManagementOverviewOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    saveSettings: ReturnType<
        typeof createConversationWriteService
    >["saveSettings"];
    seedSuggestionsEnabled: boolean;
    getContentDisplayLanguagePreferences: ReturnType<
        typeof createContentTranslationAvailabilityService
    >["getContentDisplayLanguagePreferences"];
}

export const projectManagementOverviewRoutes: FastifyPluginCallbackZod<
    ProjectManagementOverviewOptions
> = (
    api,
    {
        db,
        auth,
        saveSettings,
        seedSuggestionsEnabled,
        getContentDisplayLanguagePreferences,
    },
    done,
) => {
    api.addHook("preHandler", (_request, reply, next) => {
        reply.header("Cache-Control", "private, no-store");
        next();
    });

    api.post(
        "/project/management/share/read",
        {
            schema: {
                tags: ["project"],
                body: Dto.projectShareRequest,
                response: { 200: Dto.projectShareSettings },
            },
        },
        async (request) =>
            await readManagedProjectShare({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            }),
    );
    api.post(
        "/project/management/share/listing",
        {
            schema: {
                tags: ["project"],
                body: Dto.changeProjectListingRequest,
                response: { 200: Dto.projectListingResponse },
            },
        },
        async (request) =>
            await changeManagedProjectListing({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            }),
    );
    api.post(
        "/conversation/management/mapping/result-preference/get",
        {
            schema: {
                body: Dto.getConversationForEditRequest,
                response: { 200: Dto.publishedMappingResultPreference },
            },
        },
        async (request) =>
            await readPublishedMappingResultPreference({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            }),
    );
    api.post(
        "/conversation/management/mapping/result-preference/save",
        {
            schema: {
                body: Dto.savePublishedMappingResultPreference,
                response: { 200: Dto.publishedMappingResultPreference },
            },
        },
        async (request) =>
            await savePublishedMappingResultPreference({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );
    api.post(
        "/conversation/management/participation-mode/get",
        {
            schema: {
                tags: ["conversation"],
                body: Dto.getConversationForEditRequest,
                response: { 200: Dto.conversationParticipationSettings },
            },
        },
        async (request) =>
            await getPublishedParticipationSettings({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            }),
    );
    api.post(
        "/conversation/management/participation-mode/save",
        {
            schema: {
                tags: ["conversation"],
                body: Dto.saveConversationParticipationSettings,
                response: { 200: Dto.conversationParticipationSettings },
            },
        },
        async (request) =>
            await saveSettings({
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );
    api.post(
        "/project/management/conversation-order/read",
        {
            schema: {
                tags: ["project"],
                body: Dto.getProjectConversationOrderRequest,
                response: { 200: Dto.getProjectConversationOrderResponse },
            },
        },
        async (request) =>
            await getProjectConversationOrder({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
                displayLanguage: getRequestDisplayLanguage(request),
            }),
    );
    api.post(
        "/project/management/conversation-order/save",
        {
            schema: {
                tags: ["project"],
                body: Dto.saveProjectConversationOrderRequest,
                response: { 200: Dto.getProjectConversationOrderResponse },
            },
        },
        async (request) =>
            await saveProjectConversationOrder({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
                displayLanguage: getRequestDisplayLanguage(request),
            }),
    );
    api.post(
        "/conversation/management/resolve",
        {
            schema: {
                tags: ["conversation"],
                body: Dto.resolveManagementConversationRequest,
                response: { 200: Dto.resolveManagementConversationResponse },
            },
        },
        async (request) => {
            const result = await resolveManagementConversation({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
            if (!result) throw httpErrors.notFound();
            return result;
        },
    );
    api.post(
        "/conversation/management/comparisons/setup",
        {
            schema: {
                body: Dto.publishedComparisonSetupRequest,
                response: { 200: Dto.resolvePublishedComparisonSetup },
            },
        },
        async (request) => {
            const setup = await readPublishedComparisonSetup({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
            if (!setup) throw httpErrors.notFound();
            return setup;
        },
    );
    api.post(
        "/conversation/management/qv/setup",
        {
            schema: {
                body: Dto.getConversationForEditRequest,
                response: { 200: Dto.publishedQvSetup.or(z.literal("other")) },
            },
        },
        async (request, reply) => {
            const setup = await readPublishedQvSetup({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
            if (setup === undefined) throw httpErrors.notFound();
            if (setup === "other") {
                // Fastify sends bare strings as text. The generated client expects JSON.
                reply.type("application/json").serializer(JSON.stringify);
            }
            return setup;
        },
    );
    api.post(
        "/conversation/management/qv/items/save",
        {
            schema: {
                body: Dto.savePublishedQvItems,
                response: { 200: Dto.savePublishedQvItemsResponse },
            },
        },
        async (request) =>
            await savePublishedQvItems({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );
    api.post(
        "/gathering/my-response",
        {
            schema: {
                body: Dto.gatheringLoadRequest,
                response: { 200: Dto.ownGatheringResponse },
            },
        },
        async (request) =>
            await readOwnGatheringResponse({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            }),
    );
    api.post(
        "/conversation/management/gathering/seed/read",
        {
            schema: {
                body: Dto.gatheringReadRequest,
                response: { 200: Dto.managedGatheringSeed },
            },
        },
        async (request) =>
            await readManagedGatheringSeed({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );
    api.post(
        "/conversation/management/gathering/seed/save",
        {
            schema: {
                body: Dto.saveManagedGatheringSeed,
                response: { 200: Dto.managedGatheringSeed },
            },
        },
        async (request) =>
            await saveManagedGatheringSeed({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );
    api.post(
        "/conversation/management/gathering/responses",
        {
            schema: {
                body: Dto.managedGatheringResponsesRequest,
                response: { 200: Dto.managedGatheringResponses },
            },
        },
        async (request) => {
            const userId = await auth.requireAuthenticatedUserId(request);
            return await listManagedGatheringResponses({
                db,
                userId,
                request: request.body,
                displayPreferences:
                    request.body.view === "analysis"
                        ? {
                              kind: "localized",
                              ...(await getContentDisplayLanguagePreferences({
                                  personalizationUserId: userId,
                                  displayLanguageSource: "request",
                                  headerDisplayLanguage:
                                      getRequestDisplayLanguage(request),
                              })),
                          }
                        : undefined,
            });
        },
    );
    api.post(
        "/conversation/management/gathering/response-history",
        {
            schema: {
                body: Dto.managedGatheringResponseHistoryRequest,
                response: { 200: Dto.managedGatheringResponseHistory },
            },
        },
        async (request) =>
            await readManagedGatheringResponseHistory({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );
    api.post(
        "/conversation/management/gathering/moderate",
        {
            schema: {
                body: Dto.managedGatheringModerationRequest,
                response: { 200: Dto.gatheringSuccessResponse },
            },
        },
        async (request) =>
            await moderateManagedGatheringResponse({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );
    api.post(
        "/conversation/management/gathering/setup",
        {
            schema: {
                body: Dto.getConversationForEditRequest,
                response: { 200: Dto.resolvePublishedGatheringSetup },
            },
        },
        async (request) => {
            const result = await readPublishedGatheringSetup({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
            if (!result) throw httpErrors.notFound();
            return result;
        },
    );
    api.post(
        "/conversation/management/mapping/setup",
        {
            schema: {
                body: Dto.getConversationForEditRequest,
                response: { 200: Dto.publishedMappingSetup },
            },
        },
        async (request) => {
            const result = await readPublishedMappingSetup({
                seedSuggestionsEnabled,
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
            if (!result) throw httpErrors.notFound();
            return result;
        },
    );
    api.post(
        "/project/management/navigation",
        {
            schema: {
                tags: ["project"],
                body: Dto.getProjectManagementNavigationRequest,
                response: { 200: Dto.getProjectManagementNavigationResponse },
            },
        },
        async (request) =>
            await getProjectManagementNavigation({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
                displayLanguage: getRequestDisplayLanguage(request),
            }),
    );
    api.route({
        method: "POST",
        url: "/project/management/overview",
        schema: {
            tags: ["project"],
            body: Dto.getProjectManagementOverviewRequest,
            response: { 200: Dto.getProjectManagementOverviewResponse },
        },
        handler: async (request) =>
            await getProjectManagementOverview({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
                displayLanguage: getRequestDisplayLanguage(request),
            }),
    });
    done();
};
