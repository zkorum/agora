import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { createManagementEmailUpdateService } from "@/service/conversationEmailUpdate.js";
import { Dto } from "@/shared/types/dto.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

interface ManagementEmailUpdateOptions {
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    service: ReturnType<typeof createManagementEmailUpdateService>;
}

export const managementEmailUpdateRoutes: FastifyPluginCallbackZod<
    ManagementEmailUpdateOptions
> = (api, { auth, service }, done) => {
    api.addHook("preHandler", (_request, reply, next) => {
        reply.header("Cache-Control", "no-store");
        next();
    });

    async function authenticatedInput<Body>(
        request: FastifyRequest & { body: Body },
    ) {
        return {
            userId: await auth.requireAuthenticatedUserId(request),
            request: request.body,
            displayLanguage: getRequestDisplayLanguage(request),
        };
    }

    api.post(
        "/workspace",
        {
            schema: {
                body: Dto.managementEmailWorkspaceRequest,
                response: { 200: Dto.managementEmailWorkspaceResponse },
            },
        },
        async (request) =>
            await service.workspace(await authenticatedInput(request)),
    );
    api.post(
        "/estimate",
        {
            schema: {
                body: Dto.managementEmailEstimateRequest,
                response: {
                    200: Dto.conversationEmailUpdateAudienceEstimateResponse,
                },
            },
        },
        async (request) =>
            await service.estimate(await authenticatedInput(request)),
    );
    api.post(
        "/prepare",
        {
            schema: {
                body: Dto.managementEmailPrepareRequest,
                response: { 200: Dto.managementEmailPrepareResponse },
            },
        },
        async (request) =>
            await service.prepare(await authenticatedInput(request)),
    );
    api.post(
        "/test",
        {
            schema: {
                body: Dto.managementEmailTestRequest,
                response: { 200: Dto.managementEmailTestResponse },
            },
        },
        async (request) =>
            await service.test(await authenticatedInput(request)),
    );
    api.post(
        "/cancel",
        {
            schema: {
                body: Dto.managementEmailCancelRequest,
                response: {
                    200: Dto.conversationEmailUpdateCancelDraftResponse,
                },
            },
        },
        async (request) =>
            await service.cancel(await authenticatedInput(request)),
    );
    api.post(
        "/send",
        {
            schema: {
                body: Dto.managementEmailSendRequest,
                response: { 200: Dto.managementEmailSendResponse },
            },
        },
        async (request) =>
            await service.send(await authenticatedInput(request)),
    );
    api.post(
        "/history/list",
        {
            schema: {
                body: Dto.managementEmailHistoryListRequest,
                response: { 200: Dto.managementEmailHistoryListResponse },
            },
        },
        async (request) =>
            await service.list(await authenticatedInput(request)),
    );
    api.post(
        "/history/detail",
        {
            schema: {
                body: Dto.managementEmailHistoryDetailRequest,
                response: { 200: Dto.managementEmailHistoryDetailResponse },
            },
        },
        async (request) =>
            await service.detail(await authenticatedInput(request)),
    );
    api.post(
        "/history/preview",
        {
            schema: {
                body: Dto.managementEmailHistoryPreviewRequest,
                response: { 200: Dto.managementEmailHistoryPreviewResponse },
            },
        },
        async (request) =>
            await service.preview(await authenticatedInput(request)),
    );
    done();
};
