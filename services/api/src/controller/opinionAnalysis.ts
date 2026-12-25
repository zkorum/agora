import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Dto } from "@/shared/types/dto.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";
import type { FastifyRequest } from "fastify";
import type { createContentTranslationAvailabilityService } from "@/service/contentTranslationAvailability.js";
import {
    readMappingReport,
    readMappingReportLabels,
} from "@/service/mappingReport.js";
import { requirePublicCommunityResults } from "@/service/communityResultsVisibility.js";
import { fetchAnalysisCheckpointsByConversationSlugId } from "@/service/conversationViewSnapshot.js";
import {
    fetchAnalysisFrameGroupLabelsByFrameKey,
    fetchAnalysisFrameContentByFrameKey,
    fetchAnalysisFrameGroupsByFrameKey,
    fetchAnalysisFrameManifestByConversationSlugId,
    fetchAnalysisFrameOpinionListByFrameKey,
    type ResolveOpinionDisplayContentPreferences,
} from "@/service/comment.js";

interface OpinionAnalysisOptions {
    db: PostgresJsDatabase;
    auth: Pick<
        RequestAuthentication,
        "getOptionalReaderId" | "requireAuthenticatedUserId"
    >;
    getDisplayContentPreferencesForConversation: ReturnType<
        typeof createContentTranslationAvailabilityService
    >["getDisplayContentPreferencesForConversation"];
}

export const opinionAnalysisRoutes: FastifyPluginCallbackZod<
    OpinionAnalysisOptions
> = (api, { db, auth, getDisplayContentPreferencesForConversation }, done) => {
    const audiences: ("participant" | "management")[] = [
        "participant",
        "management",
    ];
    for (const kind of audiences) {
        async function mappingReader(request: FastifyRequest) {
            const audience =
                kind === "management"
                    ? {
                          kind,
                          userId: await auth.requireAuthenticatedUserId(
                              request,
                          ),
                      }
                    : {
                          kind,
                          userId: await auth.getOptionalReaderId(request),
                      };
            return {
                audience,
                displayLanguage: getRequestDisplayLanguage(request),
            };
        }

        api.post(
            `/conversation/${kind}/mapping/report/labels`,
            {
                schema: {
                    body: Dto.mappingReportLabelsRequest,
                    response: { 200: Dto.mappingReportLabelsResponse },
                },
            },
            async (request, reply) => {
                reply.header("Cache-Control", "private, no-store");
                return await readMappingReportLabels({
                    db,
                    ...request.body,
                    ...(await mappingReader(request)),
                });
            },
        );

        api.post(
            `/conversation/${kind}/mapping/report`,
            {
                schema: {
                    body: Dto.mappingReportRequest,
                    response: { 200: Dto.mappingReportResponse },
                },
            },
            async (request, reply) => {
                reply.header("Cache-Control", "private, no-store");
                const { audience, displayLanguage } =
                    await mappingReader(request);
                return await readMappingReport({
                    db,
                    ...request.body,
                    audience,
                    displayLanguage,
                    resolveDisplayContentPreferences: async ({
                        db: database,
                    }) =>
                        await getDisplayContentPreferencesForConversation({
                            database,
                            conversationSlugId: request.body.conversationSlugId,
                            personalizationUserId: audience.userId,
                            headerDisplayLanguage: displayLanguage,
                            displayLanguageSource: "request",
                        }),
                });
            },
        );
    }

    async function publicFrameReader({
        request,
        conversationSlugId,
    }: {
        request: FastifyRequest;
        conversationSlugId: string;
    }) {
        await requirePublicCommunityResults({ db, conversationSlugId });
        const personalizationUserId = await auth.getOptionalReaderId(request);
        const headerDisplayLanguage = getRequestDisplayLanguage(request);
        // Resolve preferences on the same database handle as the frame read.
        const resolveDisplayContentPreferences: ResolveOpinionDisplayContentPreferences =
            ({ db: database }) =>
                getDisplayContentPreferencesForConversation({
                    database,
                    conversationSlugId,
                    personalizationUserId,
                    headerDisplayLanguage,
                });
        return {
            db,
            conversationSlugId,
            personalizationUserId,
            resolveDisplayContentPreferences,
        };
    }

    api.route({
        method: "POST",
        url: "/opinion/fetch-analysis-frame-manifest-by-conversation",
        schema: {
            body: Dto.fetchAnalysisFrameManifestRequest,
            response: {
                200: Dto.analysisFrameManifest,
            },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            await requirePublicCommunityResults({
                db,
                conversationSlugId: request.body.conversationSlugId,
            });
            const personalizationUserId =
                await auth.getOptionalReaderId(request);

            return await fetchAnalysisFrameManifestByConversationSlugId({
                db,
                includeDescriptionAction: request.body.includeDescriptionAction,
                conversationSlugId: request.body.conversationSlugId,
                personalizationUserId,
                displayLanguage: getRequestDisplayLanguage(request),
                analysisView: request.body.analysisView,
                checkpointViewSnapshotId: request.body.checkpointViewSnapshotId,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/opinion/fetch-analysis-frame-content-by-frame",
        schema: {
            body: Dto.fetchAnalysisFrameContentRequest,
            response: { 200: Dto.analysisFrameContent },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { conversationSlugId, frameKey } = request.body;
            return await fetchAnalysisFrameContentByFrameKey({
                ...(await publicFrameReader({ request, conversationSlugId })),
                frameKey,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/opinion/fetch-analysis-frame-groups-by-frame",
        schema: {
            body: Dto.fetchAnalysisFrameSectionRequest,
            response: {
                200: Dto.analysisFrameGroups,
            },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { conversationSlugId, frameKey } = request.body;
            return await fetchAnalysisFrameGroupsByFrameKey({
                ...(await publicFrameReader({ request, conversationSlugId })),
                frameKey,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/opinion/fetch-analysis-frame-group-labels-by-frame",
        schema: {
            body: Dto.fetchAnalysisFrameGroupLabelsRequest,
            response: {
                200: Dto.analysisFrameGroupLabels,
            },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            await requirePublicCommunityResults({
                db,
                conversationSlugId: request.body.conversationSlugId,
            });
            await auth.getOptionalReaderId(request);
            const displayLanguage = getRequestDisplayLanguage(request);

            return await fetchAnalysisFrameGroupLabelsByFrameKey({
                db,
                includeFallbackLanguage: request.body.includeFallbackLanguage,
                conversationSlugId: request.body.conversationSlugId,
                frameKey: request.body.frameKey,
                displayLanguage,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/opinion/fetch-analysis-frame-opinion-list-by-frame",
        schema: {
            body: Dto.fetchAnalysisFrameOpinionListRequest,
            response: {
                200: Dto.analysisFrameOpinionList,
            },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { conversationSlugId, frameKey, kind } = request.body;
            return await fetchAnalysisFrameOpinionListByFrameKey({
                ...(await publicFrameReader({ request, conversationSlugId })),
                frameKey,
                kind,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/opinion/fetch-analysis-checkpoints-by-conversation",
        schema: {
            body: Dto.fetchAnalysisCheckpointsRequest,
            response: {
                200: Dto.fetchAnalysisCheckpointsResponse,
            },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            await requirePublicCommunityResults({
                db,
                conversationSlugId: request.body.conversationSlugId,
            });
            return await fetchAnalysisCheckpointsByConversationSlugId({
                db,
                conversationSlugId: request.body.conversationSlugId,
            });
        },
    });

    done();
};
