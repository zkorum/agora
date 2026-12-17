import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Dto } from "@/shared/types/dto.js";
import { getRequestDisplayLanguage } from "./request.js";
import type { RequestAuthenticator } from "./requestAuthentication.js";
import type { createContentTranslationAvailabilityService } from "@/service/contentTranslationAvailability.js";
import type { createLocalizedReader } from "./participationReader.js";
import { getPersonalizationUserId } from "@/service/authUtil.js";
import {
    loadQvSession,
    saveQvResponse,
    withdrawQvResponse,
} from "@/service/qvResponses.js";
import {
    fetchManagedQvResults,
    fetchParticipantQvResults,
    fetchQvResults,
} from "@/service/qvResults.js";
import { manageQvPlural } from "@/service/qvPluralManagement.js";
import type { VoteBuffer } from "@/service/voteBuffer.js";
import { manageQvResultsVisibility } from "@/service/communityResultsVisibility.js";

interface QvOptions {
    db: PostgresJsDatabase;
    voteBuffer: VoteBuffer;
    auth: Pick<
        RequestAuthenticator,
        "requireAuthenticatedUserId" | "verifyUcan" | "optionalDevice"
    >;
    localizedReader: ReturnType<typeof createLocalizedReader>;
    getContentDisplayLanguagePreferences: ReturnType<
        typeof createContentTranslationAvailabilityService
    >["getContentDisplayLanguagePreferences"];
    getDisplayContentPreferencesForConversation: ReturnType<
        typeof createContentTranslationAvailabilityService
    >["getDisplayContentPreferencesForConversation"];
}

export const qvRoutes: FastifyPluginCallbackZod<QvOptions> = (
    api,
    {
        db,
        voteBuffer,
        auth,
        getDisplayContentPreferencesForConversation,
        getContentDisplayLanguagePreferences,
        localizedReader,
    },
    done,
) => {
    api.route({
        method: "POST",
        url: "/conversation/participant/qv/read",
        schema: {
            body: Dto.qvBallotReadRequest,
            response: { 200: Dto.qvBallotReadResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { didWrite, deviceStatus } =
                await auth.optionalDevice(request);
            const { conversationSlugId } = request.body;
            return await loadQvSession({
                db,
                didWrite,
                conversationSlugId,
                ballot: request.body,
                now: new Date(),
                displayPreferences:
                    await getDisplayContentPreferencesForConversation({
                        conversationSlugId,
                        displayLanguageSource: "request",
                        personalizationUserId:
                            getPersonalizationUserId(deviceStatus),
                        headerDisplayLanguage:
                            getRequestDisplayLanguage(request),
                    }),
            });
        },
    });
    api.route({
        method: "POST",
        url: "/prioritization/qv/load",
        schema: {
            body: Dto.qvLoadRequest,
            response: { 200: Dto.qvLoadResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { didWrite, deviceStatus } =
                await auth.optionalDevice(request);
            const displayPreferences =
                await getDisplayContentPreferencesForConversation({
                    conversationSlugId: request.body.conversationSlugId,
                    personalizationUserId:
                        getPersonalizationUserId(deviceStatus),
                    headerDisplayLanguage: getRequestDisplayLanguage(request),
                });
            const { linkedGathering: _linkedGathering, ...session } =
                await loadQvSession({
                    db,
                    conversationSlugId: request.body.conversationSlugId,
                    didWrite,
                    now: new Date(),
                    displayPreferences,
                });
            return session;
        },
    });
    api.route({
        method: "POST",
        url: "/prioritization/qv/save",
        schema: {
            body: Dto.qvSaveRequest,
            response: { 200: Dto.qvMutationResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { didWrite } = await auth.verifyUcan(request);
            return await saveQvResponse({
                db,
                request: request.body,
                didWrite,
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                now: new Date(),
                currentDisplayLanguage: getRequestDisplayLanguage(request),
            });
        },
    });
    api.route({
        method: "POST",
        url: "/prioritization/qv/withdraw",
        schema: {
            body: Dto.qvWithdrawRequest,
            response: { 200: Dto.qvMutationResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { didWrite } = await auth.verifyUcan(request);
            return await withdrawQvResponse({
                db,
                request: request.body,
                didWrite,
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                now: new Date(),
                currentDisplayLanguage: getRequestDisplayLanguage(request),
            });
        },
    });

    api.route({
        method: "POST",
        url: "/prioritization/qv/results",
        schema: {
            deprecated: true,
            body: Dto.qvResultsRequest,
            response: { 200: Dto.qvResultsResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await fetchQvResults({
                db,
                conversationSlugId: request.body.conversationSlugId,
                displayPreferences: (await localizedReader(request))
                    .displayPreferences,
            });
        },
    });

    api.post(
        "/conversation/participant/qv/results",
        {
            schema: {
                body: Dto.qvResultsRequest,
                response: { 200: Dto.participantQvResultsResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { deviceStatus } = await auth.optionalDevice(request);
            return await fetchParticipantQvResults({
                db,
                ...request.body,
                displayPreferences: {
                    kind: "localized",
                    ...(await getContentDisplayLanguagePreferences({
                        personalizationUserId:
                            getPersonalizationUserId(deviceStatus),
                        headerDisplayLanguage:
                            getRequestDisplayLanguage(request),
                        displayLanguageSource: "request",
                    })),
                },
            });
        },
    );

    api.post(
        "/conversation/management/qv/results",
        {
            schema: {
                body: Dto.qvResultsRequest,
                response: { 200: Dto.participantQvResultsResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const userId = await auth.requireAuthenticatedUserId(request);
            return await fetchManagedQvResults({
                db,
                userId,
                ...request.body,
                displayPreferences: {
                    kind: "localized",
                    ...(await getContentDisplayLanguagePreferences({
                        personalizationUserId: userId,
                        displayLanguageSource: "request",
                        headerDisplayLanguage:
                            getRequestDisplayLanguage(request),
                    })),
                },
            });
        },
    );

    api.post(
        "/conversation/management/qv/plural/get",
        {
            schema: {
                body: Dto.qvResultsRequest,
                response: { 200: Dto.qvPluralConfiguration },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await manageQvPlural({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                conversationSlugId: request.body.conversationSlugId,
                action: { kind: "read" },
            });
        },
    );
    api.post(
        "/conversation/management/qv/plural/save",
        {
            schema: {
                body: Dto.saveQvPluralConfiguration,
                response: { 200: Dto.qvPluralConfiguration },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await manageQvPlural({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                conversationSlugId: request.body.conversationSlugId,
                action: { kind: "save", request: request.body, voteBuffer },
            });
        },
    );
    api.post(
        "/conversation/management/qv/plural/submit",
        {
            schema: {
                body: Dto.submitQvPluralCalculation,
                response: { 200: Dto.qvPluralConfiguration },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await manageQvPlural({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                conversationSlugId: request.body.conversationSlugId,
                action: { kind: "submit", request: request.body },
            });
        },
    );
    api.post(
        "/conversation/management/qv/results-visibility/get",
        {
            schema: {
                body: Dto.qvResultsRequest,
                response: { 200: Dto.qvResultsVisibilityResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await manageQvResultsVisibility({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
        },
    );

    api.post(
        "/conversation/management/qv/results-visibility/save",
        {
            schema: {
                body: Dto.saveQvResultsVisibilityRequest,
                response: { 200: Dto.qvResultsVisibilityResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { conversationSlugId, ...change } = request.body;
            return await manageQvResultsVisibility({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                conversationSlugId,
                change,
            });
        },
    );

    done();
};
