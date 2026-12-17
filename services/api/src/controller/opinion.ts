import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { FastifyRequest } from "fastify";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Dto } from "@/shared/types/dto.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";
import { nowZeroMs } from "@/shared/util.js";
import type { VoteBuffer } from "@/service/voteBuffer.js";
import type { RealtimeSSEManager } from "@/service/realtimeSSE.js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import type { createContentTranslationAvailabilityService } from "@/service/contentTranslationAvailability.js";
import {
    publishMappingOpinion,
    readMappingOpinionOutcome,
} from "@/service/mappingParticipation.js";
import {
    countUnansweredOpinions,
    deleteOpinionBySlugId,
    fetchCommentStatsByConversationSlugId,
    fetchOpinionTargetsBySlugIdList,
    fetchOpinionsByPostId,
    fetchOpinionsByPostSlugId,
    postNewOpinion,
    requirePolisConversation,
} from "@/service/comment.js";
import { requireSiteModerator } from "./participationReader.js";
import { editOpinion } from "@/service/opinionEdit.js";
import { requireOpinionManagement } from "@/service/organizationAuthorization.js";

const pageSize = 30;

// These reads are shared with Vue, which uses the account's display language.
// Localized Svelte routes opt into the same language choice as Analysis.
function opinionLanguage(request: FastifyRequest) {
    const displayLanguageSource =
        request.headers["x-agora-display-language-source"] === "request"
            ? "request"
            : "account";
    return {
        headerDisplayLanguage: getRequestDisplayLanguage(request),
        displayLanguageSource,
    } as const;
}

function toOpinionPage(
    result: Awaited<ReturnType<typeof fetchOpinionsByPostId>>,
) {
    const allItems = Array.from(result.items.values());
    const items = allItems.slice(0, pageSize);
    const lastItem = items.at(-1);
    return {
        items,
        nextCursor:
            allItems.length > pageSize && lastItem !== undefined
                ? (result.cursorsByOpinionSlugId.get(lastItem.opinionSlugId) ??
                  null)
                : null,
    };
}

interface OpinionOptions {
    db: PostgresJsDatabase;
    auth: Pick<
        RequestAuthentication,
        | "requireGuestOrLoggedIn"
        | "verifyUcan"
        | "getOptionalReaderId"
        | "requireRegisteredDevice"
    >;
    voteBuffer: VoteBuffer;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
    realtimeSSEManager: RealtimeSSEManager;
    enqueueTranslationWork: (workIds: number[]) => Promise<void>;
    getContentDisplayLanguagePreferences: ReturnType<
        typeof createContentTranslationAvailabilityService
    >["getContentDisplayLanguagePreferences"];
    getDisplayContentPreferencesForConversation: ReturnType<
        typeof createContentTranslationAvailabilityService
    >["getDisplayContentPreferencesForConversation"];
}

export const opinionRoutes: FastifyPluginCallbackZod<OpinionOptions> = (
    api,
    {
        db,
        auth,
        voteBuffer,
        googleCloudCredentials,
        realtimeSSEManager,
        enqueueTranslationWork,
        getContentDisplayLanguagePreferences,
        getDisplayContentPreferencesForConversation,
    },
    done,
) => {
    api.post(
        "/conversation/participant/mapping/opinion/outcome",
        {
            schema: {
                body: Dto.mappingOpinionOutcomeRequest,
                response: { 200: Dto.mappingOpinionOutcomeResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            return await readMappingOpinionOutcome({
                db,
                userId: deviceStatus.userId,
                request: request.body,
            });
        },
    );
    api.post(
        "/conversation/participant/mapping/opinion/publish",
        {
            schema: {
                body: Dto.mappingOpinionPublicationRequest,
                response: { 200: Dto.mappingOpinionPublicationResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite } = await auth.verifyUcan(request);
            return await publishMappingOpinion({
                db,
                didWrite,
                request: request.body,
                voteBuffer,
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                googleCloudCredentials,
                realtimeSSEManager,
                enqueueTranslationWork,
                displayLanguage: getRequestDisplayLanguage(request),
            });
        },
    );

    api.route({
        method: "POST",
        url: "/opinion/create",
        schema: {
            body: Dto.createOpinionRequest,
            response: {
                200: Dto.createOpinionResponse,
            },
        },
        handler: async (request) => {
            const { didWrite } = await auth.verifyUcan(request);
            return await postNewOpinion({
                db,
                commentBody: request.body.opinionBody,
                conversationSlugId: request.body.conversationSlugId,
                didWrite,
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                now: nowZeroMs(),
                currentDisplayLanguage: getRequestDisplayLanguage(request),
                isSeed: false,
                googleCloudCredentials,
                voteBuffer,
                realtimeSSEManager,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/opinion/edit",
        schema: {
            body: Dto.editOpinionRequest,
            response: { 200: Dto.editOpinionResponse },
        },
        handler: async (request) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            const preferences = await getContentDisplayLanguagePreferences({
                personalizationUserId: deviceStatus.userId,
                headerDisplayLanguage: getRequestDisplayLanguage(request),
            });
            await requireOpinionManagement({
                db,
                userId: deviceStatus.userId,
                opinionSlugId: request.body.opinionSlugId,
            });
            return await editOpinion({
                db,
                request: request.body,
                userId: deviceStatus.userId,
                voteBuffer,
                googleCloudCredentials,
                enqueueTranslationWork,
                displayLanguage: preferences.displayLanguage,
                spokenLanguages: preferences.spokenLanguages,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/opinion/delete",
        schema: {
            body: Dto.deleteOpinionRequest,
        },
        handler: async (request, reply) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            await requireOpinionManagement({
                db,
                userId: deviceStatus.userId,
                opinionSlugId: request.body.opinionSlugId,
            });
            await deleteOpinionBySlugId({
                db,
                opinionSlugId: request.body.opinionSlugId,
                userId: deviceStatus.userId,
            });
            reply.send();
        },
    });

    api.route({
        method: "POST",
        url: "/opinion/next-unanswered",
        schema: {
            body: Dto.fetchNextUnansweredOpinionRequest,
            response: { 200: Dto.fetchNextUnansweredOpinionResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const personalizationUserId =
                await auth.getOptionalReaderId(request);
            const { conversationSlugId, order, excludedOpinionSlugIds } =
                request.body;
            const postId = await requirePolisConversation({
                db,
                conversationSlugId,
            });
            const remainingCount = await countUnansweredOpinions({
                db,
                conversationSlugId,
                personalizationUserId,
                excludedOpinionSlugIds,
            });
            if (remainingCount === 0) {
                return Dto.fetchNextUnansweredOpinionResponse.parse({
                    status: "caught_up",
                    remainingCount: 0,
                });
            }

            const items = await fetchOpinionsByPostId({
                db,
                postId,
                personalizationUserId,
                filterTarget:
                    order === "discover"
                        ? "unanswered_discover"
                        : "unanswered_new",
                limit: 1,
                excludedOpinionSlugIds,
                cursor: null,
                displayContentPreferences: {
                    ...(await getDisplayContentPreferencesForConversation({
                        conversationSlugId,
                        personalizationUserId,
                        ...opinionLanguage(request),
                    })),
                    viewerUserId: personalizationUserId,
                },
            });
            const opinion = items.items.values().next().value;
            if (opinion === undefined) {
                return Dto.fetchNextUnansweredOpinionResponse.parse({
                    status: "caught_up",
                    remainingCount: 0,
                });
            }
            return Dto.fetchNextUnansweredOpinionResponse.parse({
                status: "ready",
                opinion,
                remainingCount,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/opinion/fetch-page",
        schema: {
            body: Dto.fetchOpinionPageRequest,
            response: { 200: Dto.fetchOpinionPageResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const personalizationUserId =
                await auth.getOptionalReaderId(request);
            const { conversationSlugId, filter, cursor } = request.body;
            const postId = await requirePolisConversation({
                db,
                conversationSlugId,
            });
            const result = await fetchOpinionsByPostId({
                db,
                postId,
                filterTarget: filter,
                personalizationUserId,
                limit: pageSize + 1,
                excludedOpinionSlugIds: [],
                cursor,
                displayContentPreferences: {
                    ...(await getDisplayContentPreferencesForConversation({
                        conversationSlugId,
                        personalizationUserId,
                        ...opinionLanguage(request),
                    })),
                    viewerUserId: personalizationUserId,
                },
            });
            return toOpinionPage(result);
        },
    });

    api.route({
        method: "POST",
        url: "/opinion/fetch-comment-stats-by-conversation",
        schema: {
            body: Dto.fetchCommentStatsRequest,
            response: {
                200: Dto.fetchCommentStatsResponse,
            },
        },
        handler: async (request) => {
            return await fetchCommentStatsByConversationSlugId({
                db,
                conversationSlugId: request.body.conversationSlugId,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/opinion/fetch-by-slug-id-list",
        schema: {
            body: Dto.getOpinionBySlugIdListRequest,
            response: {
                200: Dto.getOpinionBySlugIdListResponse,
            },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const viewerUserId = await auth.getOptionalReaderId(request);
            return await fetchOpinionTargetsBySlugIdList({
                db,
                opinionSlugIdList: request.body.opinionSlugIdList,
                displayContentViewerPreferences: {
                    viewerUserId,
                    ...(await getContentDisplayLanguagePreferences({
                        personalizationUserId: viewerUserId,
                        ...opinionLanguage(request),
                    })),
                },
            });
        },
    });

    api.route({
        method: "POST",
        url: "/opinion/fetch-hidden-page",
        schema: {
            body: Dto.fetchHiddenOpinionPageRequest,
            response: { 200: Dto.fetchOpinionPageResponse },
        },
        handler: async (request) => {
            const { deviceStatus } =
                await auth.requireRegisteredDevice(request);
            await requireSiteModerator({ db, userId: deviceStatus.userId });
            const { conversationSlugId, cursor } = request.body;
            const result = await fetchOpinionsByPostSlugId({
                db,
                postSlugId: conversationSlugId,
                personalizationUserId: deviceStatus.userId,
                filterTarget: "hidden",
                limit: pageSize + 1,
                excludedOpinionSlugIds: [],
                cursor,
                displayContentPreferences: {
                    ...(await getDisplayContentPreferencesForConversation({
                        conversationSlugId,
                        personalizationUserId: deviceStatus.userId,
                        headerDisplayLanguage:
                            getRequestDisplayLanguage(request),
                    })),
                    viewerUserId: deviceStatus.userId,
                },
            });
            return toOpinionPage(result);
        },
    });

    done();
};
