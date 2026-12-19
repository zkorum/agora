import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Dto } from "@/shared/types/dto.js";
import { getRequestDisplayLanguage } from "./request.js";
import type { RequestAuthenticator } from "./requestAuthentication.js";
import type { createLocalizedReader } from "./participationReader.js";
import * as gatheringService from "@/service/gathering.js";
import { checkPublicGatheringWindow } from "@/service/gatheringWindow.js";

interface GatheringOptions {
    db: PostgresJsDatabase;
    auth: Pick<
        RequestAuthenticator,
        "requireAuthenticatedUserId" | "requireGuestOrLoggedIn" | "verifyUcan"
    >;
    localizedReader: ReturnType<typeof createLocalizedReader>;
}

export const gatheringRoutes: FastifyPluginCallbackZod<GatheringOptions> = (
    api,
    { db, auth, localizedReader },
    done,
) => {
    api.route({
        method: "POST",
        url: "/gathering/load",
        schema: {
            body: Dto.gatheringLoadRequest,
            response: { 200: Dto.gatheringLoadResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await gatheringService.loadGathering({
                db,
                ...request.body,
                ...(await localizedReader(request)),
            });
        },
    });
    api.route({
        method: "POST",
        url: "/gathering/responses/list",
        schema: {
            body: Dto.gatheringListRequest,
            response: { 200: Dto.gatheringListResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await gatheringService.listGatheringResponses({
                db,
                request: request.body,
                ...(await localizedReader(request)),
            });
        },
    });
    api.post(
        "/conversation/participant/gathering/responses/check",
        {
            schema: {
                body: Dto.publicGatheringWindowRequest,
                response: { 200: Dto.publicGatheringWindowResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await checkPublicGatheringWindow({
                db,
                ...request.body,
                displayPreferences: (await localizedReader(request))
                    .displayPreferences,
            });
        },
    );
    api.post(
        "/conversation/participant/gathering/report",
        {
            schema: {
                body: Dto.gatheringLoadRequest,
                response: { 200: Dto.publicGatheringReport },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await gatheringService.loadPublicGatheringReport({
                db,
                ...request.body,
                displayPreferences: (await localizedReader(request))
                    .displayPreferences,
            });
        },
    );
    api.post(
        "/conversation/management/gathering/results-visibility/get",
        {
            schema: {
                body: Dto.gatheringLoadRequest,
                response: { 200: Dto.gatheringResultsVisibilityResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await gatheringService.manageGatheringResultsVisibility({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
        },
    );
    api.post(
        "/conversation/management/gathering/results-visibility/save",
        {
            schema: {
                body: Dto.saveGatheringResultsVisibilityRequest,
                response: { 200: Dto.gatheringResultsVisibilityResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { conversationSlugId, ...change } = request.body;
            return await gatheringService.manageGatheringResultsVisibility({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                conversationSlugId,
                change,
            });
        },
    );
    api.route({
        method: "POST",
        url: "/gathering/responses/read",
        schema: {
            body: Dto.gatheringReadRequest,
            response: { 200: Dto.gatheringResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await gatheringService.readGatheringResponse({
                db,
                request: request.body,
                ...(await localizedReader(request)),
            });
        },
    });
    api.route({
        method: "POST",
        url: "/gathering/responses/history",
        schema: {
            body: Dto.gatheringHistoryRequest,
            response: { 200: Dto.gatheringHistoryResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await gatheringService.readGatheringResponseHistory({
                db,
                request: request.body,
                ...(await localizedReader(request)),
            });
        },
    });
    api.post(
        "/conversation/participant/gathering/read",
        {
            schema: {
                body: Dto.participantGatheringRead,
                response: { 200: Dto.participantGatheringState },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            return await gatheringService.readParticipantGathering({
                db,
                userId: deviceStatus.userId,
                request: request.body,
            });
        },
    );
    api.post(
        "/conversation/participant/gathering/save",
        {
            schema: {
                body: Dto.participantGatheringSave,
                response: { 200: Dto.gatheringResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite } = await auth.verifyUcan(request);
            return await gatheringService.saveGatheringResponse({
                db,
                didWrite,
                request: request.body,
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                currentDisplayLanguage: getRequestDisplayLanguage(request),
            });
        },
    );
    api.route({
        method: "POST",
        url: "/gathering/responses/save",
        schema: {
            body: Dto.gatheringSaveRequest,
            response: { 200: Dto.gatheringResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { didWrite } = await auth.verifyUcan(request);
            return await gatheringService.saveGatheringResponse({
                db,
                didWrite,
                request: request.body,
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                currentDisplayLanguage: getRequestDisplayLanguage(request),
            });
        },
    });
    api.route({
        method: "POST",
        url: "/gathering/responses/delete",
        schema: {
            body: Dto.gatheringDeleteRequest,
            response: { 200: Dto.gatheringSuccessResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { didWrite } = await auth.verifyUcan(request);
            return await gatheringService.deleteGatheringResponse({
                db,
                didWrite,
                request: request.body,
            });
        },
    });
    api.route({
        method: "POST",
        url: "/gathering/responses/moderate",
        schema: {
            body: Dto.gatheringModerateRequest,
            response: { 200: Dto.gatheringSuccessResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { didWrite } = await auth.verifyUcan(request);
            return await gatheringService.moderateGatheringResponse({
                db,
                didWrite,
                request: request.body,
            });
        },
    });
    api.route({
        method: "POST",
        url: "/gathering/settings/update",
        schema: {
            body: Dto.gatheringSettingsRequest,
            response: { 200: Dto.gatheringSuccessResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { didWrite } = await auth.verifyUcan(request);
            return await gatheringService.updateGatheringSettings({
                db,
                didWrite,
                request: request.body,
            });
        },
    });

    done();
};
