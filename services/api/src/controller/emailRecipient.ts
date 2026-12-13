import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Dto } from "@/shared/types/dto.js";
import { readEmailReceipt } from "@/service/emailPreferenceReceipt.js";
import {
    readEmailSettings,
    saveEmailSettings,
} from "@/service/emailSettings.js";
import type { RequestAuthentication } from "./request.js";

interface EmailRecipientOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    sendingEnabled: boolean;
}

export const emailRecipientRoutes: FastifyPluginCallbackZod<
    EmailRecipientOptions
> = (api, { db, auth, sendingEnabled }, done) => {
    api.post(
        "/email-settings/read",
        {
            schema: {
                body: Dto.emailSettingsReadRequest,
                response: { 200: Dto.emailSettingsReadResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await readEmailSettings({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
                sendingEnabled,
            });
        },
    );
    api.post(
        "/email-settings/save",
        {
            schema: {
                body: Dto.emailSettingsSaveRequest,
                response: { 200: Dto.emailConfirmation },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await saveEmailSettings({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
                sendingEnabled,
            });
        },
    );
    api.post(
        "/email-settings/outcome",
        {
            schema: {
                body: Dto.emailSettingsOutcomeRequest,
                response: { 200: Dto.emailConfirmation },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await readEmailReceipt({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                reference: request.body.reference,
            });
        },
    );
    api.post(
        "/conversation/email-update/action/outcome",
        {
            schema: {
                body: Dto.emailActionOutcomeRequest,
                response: { 200: Dto.emailConfirmation },
            },
        },
        async (request, reply) => {
            reply.headers({
                "Cache-Control": "no-store",
                "Referrer-Policy": "no-referrer",
            });
            return await readEmailReceipt({ db, ...request.body });
        },
    );
    done();
};
