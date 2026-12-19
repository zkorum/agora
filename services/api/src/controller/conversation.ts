import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { setClosedAnalysisInputMode } from "@/service/closedAnalysisSelection.js";
import type { createConversationWriteService } from "@/service/conversationWrite.js";
import { requireConversationCapabilityBySlug } from "@/service/organizationAuthorization.js";
import { closeConversation, openConversation } from "@/service/post.js";
import { getConversationForEdit } from "@/service/postEdit.js";
import { publishedActivitySaveOutcome } from "@/service/publishedActivitySave.js";
import { confirmPublishedMappingSetup } from "@/service/publishedMappingSetup.js";
import { readPublishedPreviewContext } from "@/service/publishedParticipationSettings.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";
import type { VoteBuffer } from "@/service/voteBuffer.js";
import { Dto } from "@/shared/types/dto.js";
import { acceptsSurveyWriteIns, legacySurveyConfig } from "./legacySurvey.js";
import { getRequestDisplayLanguage } from "./request.js";
import type { RequestAuthenticator } from "./requestAuthentication.js";

interface ConversationOptions {
    db: PostgresJsDatabase;
    auth: Pick<
        RequestAuthenticator,
        "requireRegisteredDevice" | "requireAuthenticatedUserId"
    >;
    refuseUnreviewedDeletion: (request: FastifyRequest) => Promise<never>;
    conversationWriteService: Pick<
        ReturnType<typeof createConversationWriteService>,
        "create" | "update" | "saveMappingSetup" | "savePublishedActivity"
    >;
    baseImageServiceUrl: string;
    mediaOrigin: string;
    queueValkeyRef: ValkeyRef;
    voteBuffer: VoteBuffer;
}

export const conversationRoutes: FastifyPluginCallbackZod<
    ConversationOptions
> = (
    api,
    {
        db,
        auth,
        refuseUnreviewedDeletion,
        conversationWriteService,
        baseImageServiceUrl,
        mediaOrigin,
        queueValkeyRef,
        voteBuffer,
    },
    done,
) => {
    async function requireEditor({
        request,
        conversationSlugId,
    }: {
        request: FastifyRequest;
        conversationSlugId: string;
    }) {
        const { deviceStatus } = await auth.requireRegisteredDevice(request);
        await requireConversationCapabilityBySlug({
            db,
            userId: deviceStatus.userId,
            conversationSlugId,
            capability: "conversation_edit",
        });
        return deviceStatus.userId;
    }

    api.post(
        "/create",
        {
            schema: {
                body: Dto.createNewConversationRequest,
                response: { 200: Dto.createNewConversationResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await conversationWriteService.create({
                request: request.body,
                userId: await auth.requireAuthenticatedUserId(request),
                displayLanguage: getRequestDisplayLanguage(request),
            });
        },
    );

    api.post(
        "/get-for-edit",
        {
            schema: {
                body: Dto.getConversationEditorRequest,
                response: { 200: Dto.getConversationForEditResponse },
            },
        },
        async (request) => {
            const { conversationSlugId } = request.body;
            const userId = await requireEditor({ request, conversationSlugId });
            const result = await getConversationForEdit({
                db,
                conversationSlugId,
                includeSeedRemovalPermission: request.body.includeSeedRemovalPermission,
                userId,
            });
            if (
                !result.success ||
                !result.surveyConfig ||
                acceptsSurveyWriteIns(request)
            )
                return result;
            return {
                ...result,
                surveyConfig: legacySurveyConfig(result.surveyConfig),
            };
        },
    );

    api.post(
        "/update",
        {
            schema: {
                body: Dto.updateConversationRequest,
                response: { 200: Dto.updateConversationResponse },
            },
        },
        async (request) =>
            await conversationWriteService.update({
                request: request.body,
                userId: await auth.requireAuthenticatedUserId(request),
                displayLanguage: getRequestDisplayLanguage(request),
            }),
    );

    api.post(
        "/delete",
        { schema: { body: Dto.deleteConversationRequest } },
        refuseUnreviewedDeletion,
    );

    api.post(
        "/close",
        {
            schema: {
                body: Dto.closeConversationRequest,
                response: { 200: Dto.closeConversationResponse },
            },
        },
        async (request) => {
            const { conversationSlugId } = request.body;
            await requireEditor({ request, conversationSlugId });
            return await closeConversation({
                db,
                conversationSlugId,
                voteBuffer,
                valkey: queueValkeyRef.current,
            });
        },
    );

    api.post(
        "/open",
        {
            schema: {
                body: Dto.openConversationRequest,
                response: { 200: Dto.openConversationResponse },
            },
        },
        async (request) => {
            const { conversationSlugId } = request.body;
            await requireEditor({ request, conversationSlugId });
            return await openConversation({
                db,
                conversationSlugId,
                valkey: queueValkeyRef.current,
            });
        },
    );

    api.post(
        "/analysis/input-mode/set",
        {
            schema: {
                body: Dto.setClosedAnalysisInputModeRequest,
                response: { 200: Dto.setClosedAnalysisInputModeResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await setClosedAnalysisInputMode({
                db,
                request: request.body,
                userId: await auth.requireAuthenticatedUserId(request),
            });
        },
    );

    api.post(
        "/management/preview/context",
        {
            schema: {
                tags: ["conversation"],
                body: Dto.getConversationForEditRequest,
                response: { 200: Dto.publishedPreviewContext },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await readPublishedPreviewContext({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
                displayLanguage: getRequestDisplayLanguage(request),
                baseImageServiceUrl,
                mediaOrigin,
            });
        },
    );

    api.post(
        "/management/activity/save",
        {
            schema: {
                tags: ["conversation"],
                body: Dto.savePublishedActivity,
                response: { 200: z.strictObject({ saved: z.literal(true) }) },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await conversationWriteService.savePublishedActivity({
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            });
        },
    );

    api.post(
        "/management/activity/outcome",
        {
            schema: {
                tags: ["conversation"],
                body: Dto.publishedActivitySaveOutcome,
                response: { 200: z.strictObject({ saved: z.boolean() }) },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await publishedActivitySaveOutcome({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            });
        },
    );

    api.post(
        "/management/mapping/setup/save",
        {
            schema: {
                body: Dto.savePublishedMappingSetup,
                response: { 200: z.strictObject({ kind: z.literal("saved") }) },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await conversationWriteService.saveMappingSetup({
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            });
        },
    );

    api.post(
        "/management/mapping/setup/confirm",
        {
            schema: {
                body: Dto.confirmPublishedMappingSetup,
                response: { 200: z.strictObject({ saved: z.boolean() }) },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await confirmPublishedMappingSetup({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            });
        },
    );
    done();
};
