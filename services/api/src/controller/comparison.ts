import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Dto } from "@/shared/types/dto.js";
import { nowZeroMs } from "@/shared/util.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";
import { requireConversationCapabilityBySlug } from "@/service/organizationAuthorization.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { createRankingPerformance } from "@/utils/rankingPerformance.js";
import {
    saveComparisonResponse,
    loadComparisonSession,
    getComparisonResults,
    fetchRankingStatsCheckpoints,
    readComparisonReport,
} from "@/service/comparison.js";
import { readComparisonBallot } from "@/service/comparisonBallot.js";
import {
    manageComparisonResultsVisibility,
    manageMappingResultsVisibility,
    requirePublicCommunityResults,
} from "@/service/communityResultsVisibility.js";
import type { createComparisonGitHubAccess } from "@/service/comparisonGitHubAccess.js";
import type { createContentTranslationAvailabilityService } from "@/service/contentTranslationAvailability.js";
import { nextComparisonCandidates } from "@/service/comparisonRouting.js";
import {
    fetchRankingItems,
    updateRankingItemLifecycle,
} from "@/service/rankingItem.js";
import {
    createGitHubClient,
    syncGitHubIssues,
} from "@/service/externalSource/github.js";

const comparisonConnectorRateLimitConfig = {
    max: 10,
    timeWindow: 60 * 1000,
    groupId: "comparison-github-connector",
};

interface ComparisonOptions {
    db: PostgresJsDatabase;
    baseImageServiceUrl: string;
    mediaOrigin: string;
    auth: Pick<
        RequestAuthentication,
        | "getOptionalReaderId"
        | "requireGuestOrLoggedIn"
        | "verifyUcan"
        | "requireAuthenticatedUserId"
    >;
    queueValkeyRef: ValkeyRef;
    performanceEnabled: boolean;
    githubAccessToken: string | undefined;
    assertComparisonGitHubAllowedForConversation: ReturnType<
        typeof createComparisonGitHubAccess
    >["assertComparisonGitHubAllowedForConversation"];
    getDisplayContentPreferencesForConversation: ReturnType<
        typeof createContentTranslationAvailabilityService
    >["getDisplayContentPreferencesForConversation"];
}

export const comparisonRoutes: FastifyPluginCallbackZod<ComparisonOptions> = (
    api,
    {
        db,
        baseImageServiceUrl,
        mediaOrigin,
        auth,
        queueValkeyRef,
        performanceEnabled,
        githubAccessToken,
        assertComparisonGitHubAllowedForConversation,
        getDisplayContentPreferencesForConversation,
    },
    done,
) => {
    async function getConversationContentDisplayPreferences({
        request,
        conversationSlugId,
        displayLanguageSource,
    }: {
        request: FastifyRequest;
        conversationSlugId: string;
        displayLanguageSource?: "request" | "account";
    }) {
        return await getDisplayContentPreferencesForConversation({
            conversationSlugId,
            personalizationUserId: await auth.getOptionalReaderId(request),
            headerDisplayLanguage: getRequestDisplayLanguage(request),
            displayLanguageSource,
        });
    }

    api.post(
        "/conversation/participant/comparisons/read",
        {
            schema: {
                body: Dto.comparisonBallotRead,
                response: { 200: Dto.comparisonBallot },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const viewer = request.headers.authorization
                ? await auth.requireGuestOrLoggedIn(request)
                : undefined;
            return await readComparisonBallot({
                db,
                baseImageServiceUrl,
                mediaOrigin,
                request: request.body,
                userId: viewer?.deviceStatus.userId,
                displayPreferences:
                    await getDisplayContentPreferencesForConversation({
                        personalizationUserId: viewer?.deviceStatus.userId,
                        displayLanguageSource: "request",
                        headerDisplayLanguage:
                            getRequestDisplayLanguage(request),
                        conversationSlugId: request.body.conversationSlugId,
                    }),
            });
        },
    );
    api.post(
        "/conversation/participant/comparisons/change",
        {
            schema: {
                body: Dto.comparisonBallotChange,
                response: { 200: Dto.comparisonBallotChanged },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite } = await auth.verifyUcan(request);
            const saved = await saveComparisonResponse({
                db,
                request: request.body,
                didWrite,
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                now: nowZeroMs(),
                currentDisplayLanguage: getRequestDisplayLanguage(request),
                valkey: queueValkeyRef.current,
                performance: undefined,
            });
            if (!saved.success) return saved;
            return { success: true as const };
        },
    );

    function comparisonUrls(path: string) {
        return [`/ranking/bws/${path}`, `/prioritization/comparisons/${path}`];
    }
    for (const url of comparisonUrls("save")) {
        api.route({
            method: "POST",
            url,
            schema: {
                body: Dto.comparisonSaveRequest,
                deprecated: true,
                response: { 200: Dto.comparisonSaveResponse },
            },
            handler: async (request) => {
                const trace = createRankingPerformance({
                    enabled: performanceEnabled,
                    logger: request.log,
                    requestId: request.id,
                    conversationSlugId: request.body.conversationSlugId,
                    operation: "save",
                    historyLength: request.body.comparisons.length,
                });
                let outcome: "success" | "failure" | "blocked" = "failure";
                try {
                    const { didWrite } = await trace.measure({
                        phase: "authentication",
                        run: () => auth.verifyUcan(request),
                    });
                    const now = nowZeroMs();
                    const saved = await saveComparisonResponse({
                        db,
                        request: request.body,
                        didWrite,
                        userAgent:
                            request.headers["user-agent"] ?? "Unknown device",
                        now,
                        currentDisplayLanguage:
                            getRequestDisplayLanguage(request),
                        valkey: queueValkeyRef.current,
                        performance: trace,
                    });
                    if (!saved.success) {
                        outcome = "blocked";
                        return saved;
                    }
                    const { items, uncertainty, comparisonMethod } = saved;
                    const candidateSets = trace.measureSync({
                        phase: "routing",
                        run: () =>
                            nextComparisonCandidates({
                                comparisons: request.body.comparisons,
                                items,
                                uncertainty,
                                comparisonMethod,
                            }),
                    });
                    outcome = "success";
                    return {
                        success: true as const,
                        candidateSets,
                        revision: saved.revision,
                    };
                } finally {
                    trace.finish(outcome);
                }
            },
        });
    }
    for (const url of comparisonUrls("load")) {
        api.route({
            method: "POST",
            url,
            schema: {
                body: Dto.comparisonLoadRequest,
                deprecated: true,
                response: { 200: Dto.comparisonLoadResponse },
            },
            handler: async (request, reply) => {
                reply.header("Cache-Control", "private, no-store");
                const trace = createRankingPerformance({
                    enabled: performanceEnabled,
                    logger: request.log,
                    requestId: request.id,
                    conversationSlugId: request.body.conversationSlugId,
                    operation: "load",
                    historyLength: undefined,
                });
                let outcome: "success" | "failure" = "failure";
                try {
                    const userId = await trace.measure({
                        phase: "authentication",
                        run: () => auth.getOptionalReaderId(request),
                    });
                    const {
                        items,
                        uncertainty,
                        comparisonMethod,
                        ...loadData
                    } = await trace.measure({
                        phase: "load",
                        run: () =>
                            loadComparisonSession({
                                db,
                                conversationSlugId:
                                    request.body.conversationSlugId,
                                userId,
                            }),
                    });
                    const candidateSets = trace.measureSync({
                        phase: "routing",
                        run: () =>
                            nextComparisonCandidates({
                                comparisons: loadData.comparisons ?? [],
                                items,
                                uncertainty,
                                comparisonMethod,
                            }),
                    });
                    outcome = "success";
                    return { ...loadData, candidateSets };
                } finally {
                    trace.finish(outcome);
                }
            },
        });
    }
    for (const url of comparisonUrls("results")) {
        api.route({
            method: "POST",
            url,
            schema: {
                body: Dto.comparisonResultsRequest,
                deprecated: true,
                response: { 200: Dto.comparisonResultsResponse },
            },
            handler: async (request, reply) => {
                reply.header("Cache-Control", "no-store");
                await requirePublicCommunityResults({
                    db,
                    conversationSlugId: request.body.conversationSlugId,
                });
                const displayPreferences =
                    await getConversationContentDisplayPreferences({
                        request,
                        conversationSlugId: request.body.conversationSlugId,
                    });
                return await getComparisonResults({
                    db,
                    conversationSlugId: request.body.conversationSlugId,
                    displayPreferences,
                    lifecycleFilter: request.body.lifecycleFilter,
                    rankingStatsSnapshotId: request.body.rankingStatsSnapshotId,
                    requestedRankingStatsSnapshotId:
                        request.body.requestedRankingStatsSnapshotId,
                    valkey: queueValkeyRef.current,
                });
            },
        });
    }
    for (const url of comparisonUrls("stats/checkpoints")) {
        api.route({
            method: "POST",
            url,
            schema: {
                body: Dto.rankingStatsCheckpointsRequest,
                deprecated: true,
                response: { 200: Dto.rankingStatsCheckpointsResponse },
            },
            handler: async (request, reply) => {
                reply.header("Cache-Control", "no-store");
                await requirePublicCommunityResults({
                    db,
                    conversationSlugId: request.body.conversationSlugId,
                });
                return await fetchRankingStatsCheckpoints({
                    db,
                    conversationSlugId: request.body.conversationSlugId,
                    requestedRankingStatsSnapshotId:
                        request.body.requestedRankingStatsSnapshotId,
                });
            },
        });
    }
    api.post(
        "/conversation/participant/comparisons/report",
        {
            schema: {
                body: Dto.comparisonReportRequest,
                response: { 200: Dto.comparisonReportResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await readComparisonReport({
                db,
                ...request.body,
                displayPreferences:
                    await getConversationContentDisplayPreferences({
                        request,
                        conversationSlugId: request.body.conversationSlugId,
                        displayLanguageSource: "request",
                    }),
                audience: { kind: "participant" },
            });
        },
    );
    api.post(
        "/conversation/management/comparisons/report",
        {
            schema: {
                body: Dto.comparisonReportRequest,
                response: { 200: Dto.comparisonReportResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const userId = await auth.requireAuthenticatedUserId(request);
            return await readComparisonReport({
                db,
                ...request.body,
                displayPreferences:
                    await getDisplayContentPreferencesForConversation({
                        conversationSlugId: request.body.conversationSlugId,
                        personalizationUserId: userId,
                        displayLanguageSource: "request",
                        headerDisplayLanguage:
                            getRequestDisplayLanguage(request),
                    }),
                audience: { kind: "management", userId },
            });
        },
    );
    for (const [method, manageVisibility] of [
        ["comparisons", manageComparisonResultsVisibility],
        ["mapping", manageMappingResultsVisibility],
    ] as const) {
        const path = `/conversation/management/${method}/results-visibility`;
        api.post(
            `${path}/get`,
            {
                schema: {
                    body: Dto.getCommunityResultsVisibilityRequest,
                    response: { 200: Dto.communityResultsVisibilityResponse },
                },
            },
            async (request, reply) => {
                reply.header("Cache-Control", "private, no-store");
                return await manageVisibility({
                    db,
                    userId: await auth.requireAuthenticatedUserId(request),
                    ...request.body,
                });
            },
        );
        api.post(
            `${path}/save`,
            {
                schema: {
                    body: Dto.saveCommunityResultsVisibilityRequest,
                    response: { 200: Dto.communityResultsVisibilityResponse },
                },
            },
            async (request, reply) => {
                reply.header("Cache-Control", "private, no-store");
                const { conversationSlugId, ...change } = request.body;
                return await manageVisibility({
                    db,
                    userId: await auth.requireAuthenticatedUserId(request),
                    conversationSlugId,
                    change,
                });
            },
        );
    }
    // The creation/edit preview needs current translated item versions, which the
    // raw statement-maintenance response cannot reconstruct on the client.
    for (const { url, itemsDb } of [
        { url: "/ranking/bws/items/fetch", itemsDb: db },
        {
            url: "/prioritization/items/fetch",
            itemsDb: getPrimaryDatabase(db),
        },
    ]) {
        api.route({
            method: "POST",
            url,
            schema: {
                body: Dto.prioritizationItemsFetchRequest,
                response: { 200: Dto.prioritizationItemsFetchResponse },
            },
            handler: async (request) => {
                const displayPreferences =
                    await getConversationContentDisplayPreferences({
                        request,
                        conversationSlugId: request.body.conversationSlugId,
                    });
                return await fetchRankingItems({
                    db: itemsDb,
                    conversationSlugId: request.body.conversationSlugId,
                    displayPreferences,
                    lifecycleFilter: request.body.lifecycleFilter,
                });
            },
        });
    }

    api.route({
        method: "POST",
        url: "/ranking/bws/items/lifecycle/update",
        schema: {
            body: Dto.prioritizationItemLifecycleUpdateRequest,
        },
        handler: async (request, reply) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            await requireConversationCapabilityBySlug({
                db,
                userId: deviceStatus.userId,
                conversationSlugId: request.body.conversationSlugId,
                capability: "conversation_edit",
            });
            await updateRankingItemLifecycle({
                db,
                conversationSlugId: request.body.conversationSlugId,
                itemSlugId: request.body.itemSlugId,
                newStatus: request.body.newStatus,
                requestingUserId: deviceStatus.userId,
                valkey: queueValkeyRef.current,
            });
            reply.send({});
        },
    });

    api.route({
        method: "POST",
        url: "/ranking/bws/sync",
        config: {
            rateLimit: comparisonConnectorRateLimitConfig,
        },
        schema: {
            body: Dto.comparisonSyncRequest,
            response: { 200: Dto.comparisonSyncResponse },
        },
        handler: async (request) => {
            if (githubAccessToken === undefined) {
                throw httpErrors.serviceUnavailable(
                    "GitHub access token not configured",
                );
            }
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            await requireConversationCapabilityBySlug({
                db,
                userId: deviceStatus.userId,
                conversationSlugId: request.body.conversationSlugId,
                capability: "conversation_edit",
            });
            await assertComparisonGitHubAllowedForConversation({
                conversationSlugId: request.body.conversationSlugId,
                userId: deviceStatus.userId,
            });
            const githubClient = createGitHubClient({
                accessToken: githubAccessToken,
            });
            return await syncGitHubIssues({
                db,
                conversationSlugId: request.body.conversationSlugId,
                requestingUserId: deviceStatus.userId,
                githubClient,
                valkey: queueValkeyRef.current,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/ranking/bws/github/preview",
        config: {
            rateLimit: comparisonConnectorRateLimitConfig,
        },
        schema: {
            body: Dto.comparisonGitHubPreviewRequest,
            response: { 200: Dto.comparisonGitHubPreviewResponse },
        },
        handler: async (request) => {
            if (githubAccessToken === undefined) {
                throw httpErrors.serviceUnavailable(
                    "GitHub access token not configured",
                );
            }
            await auth.requireGuestOrLoggedIn(request);
            const githubClient = createGitHubClient({
                accessToken: githubAccessToken,
            });
            const issues = await githubClient.listIssues({
                repo: request.body.repository,
                label: request.body.label,
            });
            return {
                issues: issues.map((issue) => ({
                    number: issue.number,
                    title: issue.title,
                    body: issue.body,
                    state: issue.state,
                    htmlUrl: issue.htmlUrl,
                })),
            };
        },
    });
    done();
};
