import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    deleteConversationExport,
    getConversationExportHistory,
    getConversationExportStatus,
    getExportReadinessForConversation,
    requestConversationExport,
} from "@/service/conversationExport/index.js";
import { Dto } from "@/shared/types/dto.js";
import { requireSiteModerator } from "./participationReader.js";
import type { RequestAuthenticator } from "./requestAuthentication.js";

interface ConversationExportOptions {
    db: PostgresJsDatabase;
    auth: Pick<
        RequestAuthenticator,
        "requireGuestOrLoggedIn" | "requireAuthenticatedUserId"
    >;
    enabled: boolean;
    cooldownSeconds: number;
}

export const conversationExportRoutes: FastifyPluginCallbackZod<
    ConversationExportOptions
> = (api, { db, auth, enabled, cooldownSeconds }, done) => {
    function checkConversationExportEnabled() {
        if (!enabled) {
            throw httpErrors.serviceUnavailable(
                "Conversation export feature is currently disabled",
            );
        }
    }

    async function requireExporter({
        request,
        reply,
    }: {
        request: FastifyRequest;
        reply: FastifyReply;
    }) {
        reply.header("Cache-Control", "private, no-store");
        checkConversationExportEnabled();
        const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
        return deviceStatus.userId;
    }

    api.post(
        "/request",
        {
            schema: {
                body: Dto.requestConversationExportRequest,
                response: { 200: Dto.requestConversationExportResponse },
            },
        },
        async (request, reply) =>
            await requestConversationExport({
                db,
                ...request.body,
                userId: await requireExporter({ request, reply }),
            }),
    );

    api.post(
        "/status",
        {
            schema: {
                body: Dto.getConversationExportStatusRequest,
                response: { 200: Dto.getConversationExportStatusResponse },
            },
        },
        async (request, reply) =>
            await getConversationExportStatus({
                db,
                ...request.body,
                userId: await requireExporter({ request, reply }),
            }),
    );

    api.post(
        "/history",
        {
            schema: {
                body: Dto.getConversationExportHistoryRequest,
                response: { 200: Dto.getConversationExportHistoryResponse },
            },
        },
        async (request, reply) =>
            await getConversationExportHistory({
                db,
                ...request.body,
                userId: await requireExporter({ request, reply }),
            }),
    );

    api.post(
        "/readiness",
        {
            schema: {
                body: Dto.getExportReadinessRequest,
                response: { 200: Dto.getExportReadinessResponse },
            },
        },
        async (request, reply) =>
            await getExportReadinessForConversation({
                db,
                ...request.body,
                userId: await requireExporter({ request, reply }),
                cooldownSeconds,
            }),
    );

    api.post(
        "/delete",
        { schema: { body: Dto.deleteConversationExportRequest } },
        async (request) => {
            checkConversationExportEnabled();
            const userId = await auth.requireAuthenticatedUserId(request);
            await requireSiteModerator({ db, userId });
            await deleteConversationExport({
                db,
                exportSlugId: request.body.exportSlugId,
            });
        },
    );
    done();
};
