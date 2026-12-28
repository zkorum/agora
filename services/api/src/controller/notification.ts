import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { Dto } from "@/shared/types/dto.js";
import {
    getInbox,
    getNotifications,
    markNotificationsAsRead,
} from "@/service/notification.js";
import { readNotificationDecision } from "@/service/notificationDecision.js";
import type { RequestAuthenticator } from "./requestAuthentication.js";

interface NotificationOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthenticator, "requireGuestOrLoggedIn">;
}

export const notificationRoutes: FastifyPluginCallbackZod<
    NotificationOptions
> = (api, { db, auth }, done) => {
    api.post(
        "/fetch",
        {
            schema: {
                body: Dto.fetchNotificationsRequest,
                response: { 200: Dto.fetchNotificationsResponse },
            },
        },
        async (request) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            return await getNotifications({
                db,
                userId: deviceStatus.userId,
                lastSlugId: request.body.lastSlugId,
            });
        },
    );

    api.post(
        "/decision",
        {
            schema: {
                body: Dto.notificationDecisionRequest,
                response: { 200: Dto.notificationDecisionResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            return await readNotificationDecision({
                db,
                userId: deviceStatus.userId,
                request: request.body,
            });
        },
    );

    api.post(
        "/inbox",
        {
            schema: {
                body: Dto.fetchInboxRequest,
                response: { 200: Dto.fetchInboxResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            return await getInbox({
                db,
                userId: deviceStatus.userId,
                ...request.body,
            });
        },
    );

    api.post(
        "/mark-read",
        { schema: { body: Dto.markNotificationsReadRequest } },
        async (request) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            await markNotificationsAsRead({
                db,
                userId: deviceStatus.userId,
                scope: "legacy",
                notificationSlugIds: request.body.notificationSlugIds,
            });
        },
    );

    api.post(
        "/inbox/mark-read",
        { schema: { body: Dto.markInboxReadRequest } },
        async (request) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            await markNotificationsAsRead({
                db,
                userId: deviceStatus.userId,
                scope: "inbox",
                row: request.body,
            });
        },
    );
    api.post(
        "/inbox/mark-all-read",
        { schema: { body: Dto.inboxSelection } },
        async (request) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            await markNotificationsAsRead({
                db,
                userId: deviceStatus.userId,
                scope: "inbox",
                selection: request.body,
            });
        },
    );
    done();
};
