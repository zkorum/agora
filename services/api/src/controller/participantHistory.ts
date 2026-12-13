import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { resolveHistory } from "@/service/historyPresentation.js";
import {
    accountVisits,
    saveAccountVisit,
} from "@/service/participantHistory.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";
import { Dto } from "@/shared/types/dto.js";
import type { RequestAuthentication } from "./request.js";

interface ParticipantHistoryOptions {
    db: PostgresJsDatabase;
    auth: Pick<
        RequestAuthentication,
        "requireAuthenticatedUserId" | "getOptionalReaderId"
    >;
    queueValkeyRef: ValkeyRef;
}

export const participantHistoryRoutes: FastifyPluginCallbackZod<
    ParticipantHistoryOptions
> = (api, { db, auth, queueValkeyRef }, done) => {
    api.addHook("preHandler", (_request, reply, next) => {
        reply.header("Cache-Control", "no-store");
        next();
    });

    api.post(
        "/record",
        {
            schema: {
                body: Dto.participantVisit,
                response: { 200: z.strictObject({ confirmed: z.boolean() }) },
            },
        },
        async (request) =>
            await saveAccountVisit({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                valkey: queueValkeyRef.current,
                target: request.body,
            }),
    );
    api.post(
        "/list",
        {
            schema: {
                body: Dto.participantHistoryRequest,
                response: { 200: Dto.participantHistoryResponse },
            },
        },
        async (request) =>
            await accountVisits({
                request: request.body,
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                valkey: queueValkeyRef.current,
            }),
    );
    api.post(
        "/resolve",
        {
            schema: {
                body: Dto.guestHistoryRequest,
                response: { 200: Dto.participantHistoryResponse },
            },
        },
        async (request) => ({
            visits: await resolveHistory({
                db,
                userId: await auth.getOptionalReaderId(request),
                language: request.body.language,
                destinations: request.body.visits,
            }),
        }),
    );
    done();
};
