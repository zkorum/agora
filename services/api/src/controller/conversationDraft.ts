import { httpErrors } from "@fastify/sensible";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { createConversationDraftService } from "@/service/conversationDraft.js";
import { Dto } from "@/shared/types/dto.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

const generationHeaders = z.looseObject({
    "x-turnstile-token": z
        .string()
        .max(2048)
        .optional()
        .describe("Fresh gathering_to_mapping token only after HTTP 428."),
});

interface ConversationDraftOptions {
    service: ReturnType<typeof createConversationDraftService>;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    baseImageServiceUrl: string;
    mediaOrigin: string;
}

export const conversationDraftRoutes: FastifyPluginCallbackZod<
    ConversationDraftOptions
> = (routes, { service, auth, baseImageServiceUrl, mediaOrigin }, done) => {
    const identities = new WeakMap<FastifyRequest, string>();
    function presentation(request: FastifyRequest) {
        return {
            displayLanguage: getRequestDisplayLanguage(request),
            baseImageServiceUrl,
            mediaOrigin,
        };
    }

    routes.addHook("onRequest", async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        // Authenticate before parsing potentially large draft documents.
        identities.set(request, await auth.requireAuthenticatedUserId(request));
    });

    function userId(request: FastifyRequest): string {
        const id = identities.get(request);
        if (id === undefined) throw httpErrors.unauthorized();
        return id;
    }

    routes.post(
        "/linked/create",
        {
            schema: {
                headers: generationHeaders,
                body: Dto.createLinkedDraftRequest,
                response: { 200: Dto.mappingDraftBookmark },
            },
        },
        async (request) => {
            const { draftSlugId } = await service.createWithBookmark({
                turnstileToken: request.headers["x-turnstile-token"],
                userId: userId(request),
                request: request.body,
            });
            return { draftSlugId };
        },
    );
    routes.post(
        "/linked/sources",
        {
            schema: {
                body: Dto.getProjectConversationOrderRequest,
                response: { 200: Dto.linkedSourceCatalog },
            },
        },
        async (request) =>
            await service.listWorkshopSources({
                userId: userId(request),
                request: request.body,
                displayLanguage: getRequestDisplayLanguage(request),
            }),
    );
    routes.post(
        "/linked/contributions",
        {
            schema: {
                body: Dto.linkedSourcePageRequest,
                response: { 200: Dto.linkedSourcePageResponse },
            },
        },
        async (request) =>
            await service.readWorkshopSourcePage({
                userId: userId(request),
                request: request.body,
            }),
    );
    routes.post(
        "/linked/mapping-catalogue",
        {
            schema: {
                summary:
                    "List copyable Mapping statements and their current rankings",
                body: Dto.linkedSourceRequest,
                response: { 200: Dto.linkedMappingCatalogueResponse },
            },
        },
        async (request) =>
            await service.readWorkshopMappingCatalogue({
                userId: userId(request),
                request: request.body,
            }),
    );
    routes.post(
        "/linked/review",
        {
            schema: {
                body: Dto.mappingDraftBookmark,
                response: { 200: Dto.readLinkedDraftReviewResponse },
            },
        },
        async (request) =>
            await service.readLinkedReview({
                userId: userId(request),
                request: request.body,
            }),
    );
    routes.post(
        "/linked/save",
        {
            schema: {
                headers: generationHeaders,
                body: Dto.saveLinkedDraftReviewRequest,
                response: {
                    200: Dto.readLinkedDraftReviewResponse.omit({
                        review: true,
                    }),
                },
            },
        },
        async (request) =>
            await service.saveLinkedReview({
                turnstileToken: request.headers["x-turnstile-token"],
                userId: userId(request),
                request: request.body,
            }),
    );
    routes.post(
        "/linked/retry-mapping-generation",
        {
            schema: {
                headers: generationHeaders,
                body: Dto.retryLinkedDraftGenerationRequest,
                response: { 200: Dto.gatheringToPolisGeneration },
            },
        },
        async (request) =>
            await service.retryGatheringToPolisGeneration({
                turnstileToken: request.headers["x-turnstile-token"],
                userId: userId(request),
                request: request.body,
            }),
    );

    routes.post(
        "/qv/create",
        {
            schema: {
                summary:
                    "Create a quadratic voting draft at a private bookmark",
                body: Dto.createQvDraftRequest,
                response: { 200: Dto.mappingDraftBookmark },
            },
        },
        async (request) => {
            const { draftSlugId } = await service.createWithBookmark({
                request: request.body,
                userId: userId(request),
                prioritizationType: "qv",
            });
            return { draftSlugId };
        },
    );
    routes.post(
        "/qv/resolve",
        {
            schema: {
                summary: "Read a standalone quadratic voting draft",
                body: Dto.mappingDraftBookmark,
                response: { 200: Dto.resolveQvDraftResponse },
            },
        },
        async (request) =>
            await service.resolveQv({
                userId: userId(request),
                request: request.body,
                ...presentation(request),
            }),
    );
    routes.post(
        "/qv/discard",
        {
            schema: {
                body: Dto.discardQvDraftRequest,
                response: { 200: Dto.discardConversationDraftResponse },
            },
        },
        async (request) =>
            await service.discardQv({
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/qv/duplicate",
        {
            schema: {
                body: Dto.duplicateQvDraftRequest,
                response: { 200: Dto.mappingDraftBookmark },
            },
        },
        async (request) => {
            const { draftSlugId } = await service.duplicateWithBookmark({
                request: request.body,
                userId: userId(request),
                displayLanguage: getRequestDisplayLanguage(request),
                bookmarkMethod: "qv",
            });
            return { draftSlugId };
        },
    );
    routes.post(
        "/qv/publish",
        {
            schema: {
                body: Dto.publishQvDraftRequest,
                response: { 200: Dto.publishConversationDraftResponse },
            },
        },
        async (request) =>
            await service.publish({
                request: request.body,
                userId: userId(request),
                displayLanguage: getRequestDisplayLanguage(request),
                bookmarkMethod: "qv",
            }),
    );
    routes.post(
        "/save/outcome",
        {
            schema: {
                summary: "Confirm the revision committed by a draft save",
                body: Dto.draftSaveOutcomeRequest,
                response: { 200: Dto.draftSaveOutcomeResponse },
            },
        },
        async (request) =>
            await service.readSaveOutcome({
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/settings/save",
        {
            schema: {
                body: Dto.saveConversationDraftSettingsRequest,
                response: {
                    200: Dto.qvDraftEditor.pick({ revision: true }),
                },
            },
        },
        async (request) =>
            await service.saveSettings({
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/qv/settings/save",
        {
            schema: {
                body: Dto.saveConversationDraftSettingsRequest,
                response: { 200: Dto.qvDraftEditor.pick({ revision: true }) },
            },
        },
        async (request) =>
            await service.saveSettings({
                request: request.body,
                userId: userId(request),
                requiredMethod: "qv",
            }),
    );
    routes.post(
        "/qv/save",
        {
            schema: {
                summary: "Save changed quadratic voting draft fields and items",
                body: Dto.saveQvDraftRequest,
                response: { 200: Dto.qvDraftEditor },
            },
        },
        async (request) =>
            await service.saveQv({
                userId: userId(request),
                request: request.body,
            }),
    );
    routes.post(
        "/comparisons/create",
        {
            schema: {
                summary: "Create a comparison draft at a private bookmark",
                body: Dto.createComparisonDraftRequest,
                response: { 200: Dto.mappingDraftBookmark },
            },
        },
        async (request) => {
            const { draftSlugId } = await service.createWithBookmark({
                request: request.body,
                userId: userId(request),
                prioritizationType: "comparisons",
            });
            return { draftSlugId };
        },
    );
    routes.post(
        "/comparisons/resolve",
        {
            schema: {
                summary: "Resolve a standalone comparison draft bookmark",
                body: Dto.mappingDraftBookmark,
                response: { 200: Dto.resolveComparisonDraftResponse },
            },
        },
        async (request) =>
            await service.resolveComparison({
                userId: userId(request),
                request: request.body,
                ...presentation(request),
            }),
    );
    routes.post(
        "/comparisons/duplicate",
        {
            schema: {
                body: Dto.duplicateComparisonDraftRequest,
                response: { 200: Dto.mappingDraftBookmark },
            },
        },
        async (request) => {
            const { draftSlugId } = await service.duplicateWithBookmark({
                request: request.body,
                userId: userId(request),
                displayLanguage: getRequestDisplayLanguage(request),
                bookmarkMethod: "comparisons",
            });
            return { draftSlugId };
        },
    );
    routes.post(
        "/comparisons/discard",
        {
            schema: {
                body: Dto.discardComparisonDraftRequest,
                response: { 200: Dto.discardConversationDraftResponse },
            },
        },
        async (request) =>
            await service.discardComparison({
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/comparisons/publish",
        {
            schema: {
                body: Dto.publishComparisonDraftRequest,
                response: { 200: Dto.publishConversationDraftResponse },
            },
        },
        async (request) =>
            await service.publish({
                request: request.body,
                userId: userId(request),
                displayLanguage: getRequestDisplayLanguage(request),
                bookmarkMethod: "comparisons",
            }),
    );
    routes.post(
        "/comparisons/save",
        {
            schema: {
                summary: "Save changed comparison draft fields and items",
                body: Dto.saveComparisonDraftRequest,
                response: { 200: Dto.comparisonDraftEditor },
            },
        },
        async (request) =>
            await service.saveComparison({
                userId: userId(request),
                request: request.body,
            }),
    );
    routes.post(
        "/gathering/create",
        {
            schema: {
                summary: "Create a Gathering draft at a private bookmark",
                body: Dto.createGatheringDraftRequest,
                response: { 200: Dto.mappingDraftBookmark },
            },
        },
        async (request) => {
            const { draftSlugId } = await service.createWithBookmark({
                userId: userId(request),
                request: request.body,
            });
            return { draftSlugId };
        },
    );
    routes.post(
        "/gathering/resolve",
        {
            schema: {
                summary: "Read a new-collection Gathering draft",
                body: Dto.mappingDraftBookmark,
                response: { 200: Dto.resolveGatheringDraftResponse },
            },
        },
        async (request) =>
            await service.resolveGathering({
                userId: userId(request),
                request: request.body,
                ...presentation(request),
            }),
    );
    routes.post(
        "/gathering/save",
        {
            schema: {
                summary: "Save changed Gathering draft fields",
                body: Dto.saveGatheringDraftRequest,
                response: { 200: Dto.gatheringDraftEditor },
            },
        },
        async (request) =>
            await service.saveGathering({
                userId: userId(request),
                request: request.body,
            }),
    );
    routes.post(
        "/mapping/create",
        {
            schema: {
                body: Dto.createMappingDraftRequest,
                response: { 200: Dto.mappingDraftBookmark },
            },
        },
        async (request) => {
            const { draftSlugId } = await service.createWithBookmark({
                userId: userId(request),
                request: request.body,
            });
            return { draftSlugId };
        },
    );
    routes.post(
        "/gathering/amendment/create",
        {
            schema: {
                body: Dto.createGatheringAmendmentDraftRequest,
                response: { 200: Dto.mappingDraftBookmark },
            },
        },
        async (request) => {
            const { draftSlugId } = await service.createWithBookmark({
                userId: userId(request),
                request: request.body,
            });
            return { draftSlugId };
        },
    );
    routes.post(
        "/gathering/discard",
        {
            schema: {
                body: Dto.discardGatheringDraftRequest,
                response: { 200: Dto.discardConversationDraftResponse },
            },
        },
        async (request) =>
            await service.discardGathering({
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/gathering/duplicate",
        {
            schema: {
                body: Dto.duplicateGatheringDraftRequest,
                response: { 200: Dto.mappingDraftBookmark },
            },
        },
        async (request) => {
            const { draftSlugId } = await service.duplicateWithBookmark({
                request: request.body,
                userId: userId(request),
                displayLanguage: getRequestDisplayLanguage(request),
                bookmarkMethod: "gathering",
            });
            return { draftSlugId };
        },
    );
    routes.post(
        "/gathering/publish",
        {
            schema: {
                body: Dto.publishGatheringDraftRequest,
                response: { 200: Dto.publishConversationDraftResponse },
            },
        },
        async (request) =>
            await service.publish({
                request: request.body,
                userId: userId(request),
                displayLanguage: getRequestDisplayLanguage(request),
                bookmarkMethod: "gathering",
            }),
    );
    routes.post(
        "/mapping/duplicate",
        {
            schema: {
                body: Dto.duplicateMappingDraftRequest,
                response: { 200: Dto.mappingDraftBookmark },
            },
        },
        async (request) => {
            const { draftSlugId } = await service.duplicateWithBookmark({
                request: request.body,
                userId: userId(request),
                displayLanguage: getRequestDisplayLanguage(request),
            });
            return { draftSlugId };
        },
    );
    routes.post(
        "/mapping/resolve",
        {
            schema: {
                body: Dto.mappingDraftBookmark,
                response: { 200: Dto.resolveMappingDraftResponse },
            },
        },
        async (request) =>
            await service.resolveMapping({
                userId: userId(request),
                request: request.body,
            }),
    );
    routes.post(
        "/mapping/preview",
        {
            schema: {
                body: Dto.mappingDraftBookmark,
                response: { 200: Dto.mappingDraftPreviewResponse },
            },
        },
        async (request) =>
            await service.previewMapping({
                userId: userId(request),
                request: request.body,
                ...presentation(request),
            }),
    );
    routes.post(
        "/mapping/publish",
        {
            schema: {
                body: Dto.publishMappingDraftRequest,
                response: { 200: Dto.publishConversationDraftResponse },
            },
        },
        async (request) =>
            await service.publish({
                request: request.body,
                userId: userId(request),
                displayLanguage: getRequestDisplayLanguage(request),
            }),
    );
    routes.post(
        "/mapping/save",
        {
            schema: {
                body: Dto.saveMappingDraftRequest,
                response: { 200: Dto.mappingDraftEditor },
            },
        },
        async (request) =>
            await service.saveMapping({
                userId: userId(request),
                request: request.body,
            }),
    );
    routes.post(
        "/create",
        {
            schema: {
                body: Dto.createConversationDraftRequest,
                response: { 200: Dto.conversationDraft },
            },
        },
        async (request) =>
            await service.create({
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/duplicate",
        {
            schema: {
                summary:
                    "Duplicate a draft or published conversation as an independent draft",
                body: Dto.duplicateConversationRequest,
                response: { 200: Dto.conversationDraft },
            },
        },
        async (request) =>
            await service.duplicate({
                request: request.body,
                userId: userId(request),
                displayLanguage: getRequestDisplayLanguage(request),
            }),
    );
    routes.post(
        "/list",
        {
            schema: {
                body: Dto.listConversationDraftsRequest,
                response: { 200: Dto.listConversationDraftsResponse },
            },
        },
        async (request) =>
            await service.list({
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/list-linked-conversations",
        {
            schema: {
                body: Dto.listLinkedConversationsRequest,
                summary: "List eligible source activities for this draft",
                response: { 200: Dto.listLinkedConversationsResponse },
            },
        },
        async (request) =>
            await service.listLinkedConversations({
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/list-linked-gathering-responses",
        {
            schema: {
                body: Dto.listLinkedGatheringResponsesRequest,
                summary:
                    "List Gathering responses available to copy into a Mapping or Prioritizing draft",
                response: {
                    200: Dto.listLinkedGatheringResponsesResponse,
                },
            },
        },
        async (request) =>
            await service.listLinkedGatheringResponses({
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/list-linked-mapping-opinions",
        {
            schema: {
                body: Dto.listLinkedMappingOpinionsRequest,
                summary:
                    "List Mapping opinions available to copy into a Prioritizing draft, most approved first",
                response: {
                    200: Dto.listLinkedMappingOpinionsResponse,
                },
            },
        },
        async (request) =>
            await service.listLinkedMappingOpinions({
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/set-linked-conversation",
        {
            schema: {
                headers: generationHeaders,
                body: Dto.setDraftLinkedConversationRequest,
                summary:
                    "Set, replace or clear the published source selected for a draft",
                response: { 200: Dto.conversationDraft },
            },
        },
        async (request) =>
            await service.setLinkedConversation({
                turnstileToken: request.headers["x-turnstile-token"],
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/get",
        {
            schema: {
                body: Dto.conversationDraftRequest,
                response: { 200: Dto.conversationDraft },
            },
        },
        async (request) =>
            await service.get({
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/save",
        {
            schema: {
                headers: generationHeaders,
                body: Dto.saveConversationDraftRequest,
                response: { 200: Dto.conversationDraft },
            },
        },
        async (request) =>
            await service.save({
                turnstileToken: request.headers["x-turnstile-token"],
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/retry-mapping-generation",
        {
            schema: {
                headers: generationHeaders,
                body: Dto.retryGatheringToPolisGenerationRequest,
                response: { 200: Dto.gatheringToPolisGeneration },
            },
        },
        async (request) =>
            await service.retryGatheringToPolisGeneration({
                turnstileToken: request.headers["x-turnstile-token"],
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/discard",
        {
            schema: {
                body: Dto.mutateConversationDraftRequest,
                response: { 200: Dto.discardConversationDraftResponse },
            },
        },
        async (request) =>
            await service.discard({
                request: request.body,
                userId: userId(request),
            }),
    );
    routes.post(
        "/publish",
        {
            schema: {
                body: Dto.publishConversationDraftRequest,
                response: { 200: Dto.publishConversationDraftResponse },
            },
        },
        async (request) =>
            await service.publish({
                request: request.body,
                userId: userId(request),
                displayLanguage: getRequestDisplayLanguage(request),
            }),
    );
    done();
};
