import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Dto } from "@/shared/types/dto.js";
import * as participant from "@/shared/types/participant-moderation.js";
import {
    applyModeration,
    liftRestriction,
    listRestrictions,
    moderationOutcome,
    previewModeration,
} from "@/service/participantModeration.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";
import { requireSiteModerator } from "./participationReader.js";
import {
    approveContributionSubmission,
    changeContributionSubmission,
} from "@/service/contributionSubmissions.js";
import type { VoteBuffer } from "@/service/voteBuffer.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";
import type { RealtimeSSEManager } from "@/service/realtimeSSE.js";
import type { z } from "zod";
import {
    fetchModerationReportByPostSlugId as getConversationModerationStatus,
    fetchModerationReportByCommentSlugId as getOpinionModerationStatus,
    moderateByCommentSlugId,
    moderateByPostSlugId,
    withdrawModerationReportByCommentSlugId,
    withdrawModerationReportByPostSlugId,
} from "@/service/moderation.js";
import {
    changeManagedMappingOpinion,
    listManagedMappingOpinions,
    readManagedMappingOpinion,
} from "@/service/mappingModeration.js";
import {
    readModerationFeed,
    newSubmissionCount,
} from "@/service/moderationFeed.js";

interface ModerationOptions {
    db: PostgresJsDatabase;
    voteBuffer: VoteBuffer;
    queueValkeyRef: ValkeyRef;
    realtimeSSEManager: RealtimeSSEManager;
    auth: Pick<
        RequestAuthentication,
        "requireRegisteredDevice" | "verifyUcan" | "requireAuthenticatedUserId"
    >;
}

export const moderationRoutes: FastifyPluginCallbackZod<ModerationOptions> = (
    api,
    { db, auth, voteBuffer, queueValkeyRef, realtimeSSEManager },
    done,
) => {
    const path = "/conversation/management/moderation/participant";
    api.post(
        `${path}/preview`,
        {
            schema: {
                body: participant.moderationTarget,
                response: { 200: participant.moderationPreview },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await previewModeration({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                target: request.body,
            });
        },
    );
    api.post(
        `${path}/apply`,
        {
            schema: {
                body: participant.moderationDecision,
                response: { 200: participant.moderationOutcome },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await applyModeration({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
                valkey: queueValkeyRef.current,
            });
        },
    );
    api.post(
        `${path}/list`,
        {
            schema: {
                body: participant.moderationContext,
                response: { 200: participant.participantRestrictions },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await listRestrictions({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
        },
    );
    api.post(
        `${path}/lift`,
        {
            schema: {
                body: participant.moderationLift,
                response: { 200: participant.moderationOutcome },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await liftRestriction({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            });
        },
    );
    api.post(
        `${path}/outcome`,
        {
            schema: {
                body: participant.moderationReference,
                response: { 200: participant.moderationOutcome },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await moderationOutcome({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
        },
    );
    api.route({
        method: "POST",
        url: "/moderation/conversation/create",
        schema: {
            body: Dto.moderateReportPostRequest,
        },
        handler: async (request) => {
            const { deviceStatus } =
                await auth.requireRegisteredDevice(request);
            await requireSiteModerator({ db, userId: deviceStatus.userId });

            await moderateByPostSlugId({
                db,
                postSlugId: request.body.conversationSlugId,
                moderationReason: request.body.moderationReason,
                moderationAction: request.body.moderationAction,
                moderationExplanation: request.body.moderationExplanation,
                userId: deviceStatus.userId,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/moderation/opinion/create",
        schema: {
            body: Dto.moderateReportCommentRequest,
        },
        handler: async (request) => {
            const { deviceStatus } =
                await auth.requireRegisteredDevice(request);
            await moderateByCommentSlugId({
                valkey: queueValkeyRef.current,
                db,
                commentSlugId: request.body.opinionSlugId,
                moderationReason: request.body.moderationReason,
                moderationAction: request.body.moderationAction,
                moderationExplanation: request.body.moderationExplanation,
                userId: deviceStatus.userId,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/moderation/conversation/withdraw",
        schema: {
            body: Dto.moderateCancelConversationReportRequest,
        },
        handler: async (request) => {
            const { deviceStatus } =
                await auth.requireRegisteredDevice(request);
            await requireSiteModerator({ db, userId: deviceStatus.userId });

            await withdrawModerationReportByPostSlugId({
                db,
                postSlugId: request.body.conversationSlugId,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/moderation/opinion/withdraw",
        schema: {
            body: Dto.moderateCancelOpinionReportRequest,
        },
        handler: async (request) => {
            const { deviceStatus } =
                await auth.requireRegisteredDevice(request);
            await withdrawModerationReportByCommentSlugId({
                valkey: queueValkeyRef.current,
                db,
                commentSlugId: request.body.opinionSlugId,
                userId: deviceStatus.userId,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/moderation/conversation/get",
        schema: {
            body: Dto.getConversationModerationStatusRequest,
            response: {
                200: Dto.getConversationModerationStatusResponse,
            },
        },
        handler: async (request) => {
            const { deviceStatus } =
                await auth.requireRegisteredDevice(request);
            await requireSiteModerator({ db, userId: deviceStatus.userId });

            return await getConversationModerationStatus({
                db,
                postSlugId: request.body.conversationSlugId,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/moderation/opinion/get",
        schema: {
            body: Dto.getOpinionModerationStatusRequest,
            response: {
                200: Dto.getOpinionModerationStatusResponse,
            },
        },
        handler: async (request) => {
            const { deviceStatus } =
                await auth.requireRegisteredDevice(request);
            return await getOpinionModerationStatus({
                db,
                userId: deviceStatus.userId,
                commentSlugId: request.body.opinionSlugId,
            });
        },
    });

    api.post(
        "/conversation/management/moderation/feed",
        {
            schema: {
                body: Dto.moderationFeedRequest,
                response: { 200: Dto.moderationFeed },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite } = await auth.verifyUcan(request);
            return await readModerationFeed({
                db,
                didWrite,
                request: request.body,
                displayLanguage: getRequestDisplayLanguage(request),
            });
        },
    );
    api.post(
        "/conversation/management/moderation/changes",
        {
            schema: {
                body: Dto.newSubmissionsRequest,
                response: { 200: Dto.newSubmissionsResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite } = await auth.verifyUcan(request);
            return await newSubmissionCount({
                db,
                didWrite,
                request: request.body,
            });
        },
    );

    api.post(
        "/conversation/submission/change",
        {
            schema: {
                body: Dto.contributionSubmissionChangeRequest,
                response: { 200: Dto.contributionSubmissionChanged },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite } = await auth.verifyUcan(request);
            const { change, ...submission } = request.body;
            if (change.action === "approve")
                return await approveContributionSubmission({
                    db,
                    didWrite,
                    request: submission,
                    voteBuffer,
                    realtimeSSEManager,
                    valkey: queueValkeyRef.current,
                });
            return await changeContributionSubmission({
                db,
                didWrite,
                request: { ...submission, change },
            });
        },
    );

    api.post(
        "/conversation/management/mapping/moderation/list",
        {
            schema: {
                body: Dto.managedMappingOpinionsRequest,
                response: { 200: Dto.managedMappingOpinions },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const userId = await auth.requireAuthenticatedUserId(request);
            return await listManagedMappingOpinions({
                db,
                userId,
                request: request.body,
                displayLanguage: getRequestDisplayLanguage(request),
            });
        },
    );
    api.post(
        "/conversation/management/mapping/moderation/status",
        {
            schema: {
                body: Dto.managedMappingOpinionRequest,
                response: { 200: Dto.getOpinionModerationStatusResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await readManagedMappingOpinion({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            });
        },
    );
    api.post(
        "/conversation/management/mapping/moderation/change",
        {
            schema: {
                body: Dto.changeManagedMappingOpinionRequest,
                response: { 200: Dto.gatheringSuccessResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            await changeManagedMappingOpinion({
                valkey: queueValkeyRef.current,
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            });
            return {
                success: true,
            } satisfies z.output<typeof Dto.gatheringSuccessResponse>;
        },
    );

    done();
};
