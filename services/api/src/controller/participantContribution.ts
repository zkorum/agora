import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    readContributionSubmissions,
    saveContributionSubmission,
} from "@/service/contributionSubmissions.js";
import { readParticipantFeedback } from "@/service/participantFeedback.js";
import { participantStatementRemoval } from "@/service/participantStatementRemoval.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";
import type { VoteBuffer } from "@/service/voteBuffer.js";
import { Dto } from "@/shared/types/dto.js";
import { getRequestDisplayLanguage } from "./request.js";
import type { RequestAuthenticator } from "./requestAuthentication.js";

interface ParticipantContributionOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthenticator, "getOptionalReaderId" | "verifyUcan">;
    queueValkeyRef: ValkeyRef;
    voteBuffer: VoteBuffer;
}

export const participantContributionRoutes: FastifyPluginCallbackZod<
    ParticipantContributionOptions
> = (api, { db, auth, queueValkeyRef, voteBuffer }, done) => {
    api.addHook("preHandler", (_request, reply, next) => {
        reply.header("Cache-Control", "private, no-store");
        next();
    });

    api.post(
        "/participant/feedback",
        {
            schema: {
                body: Dto.participantFeedbackRequest,
                response: { 200: Dto.participantFeedbackResponse },
            },
        },
        async (request) =>
            await readParticipantFeedback({
                db,
                request: request.body,
                userId: await auth.getOptionalReaderId(request),
                displayLanguage: getRequestDisplayLanguage(request),
            }),
    );

    api.post(
        "/submission/save",
        {
            schema: {
                body: Dto.contributionSubmissionSaveRequest,
                response: { 200: Dto.contributionSubmissionChanged },
            },
        },
        async (request) => {
            const { didWrite } = await auth.verifyUcan(request);
            return await saveContributionSubmission({
                db,
                didWrite,
                voteBuffer,
                request: request.body,
                admission: {
                    userAgent:
                        request.headers["user-agent"] ?? "Unknown device",
                    currentDisplayLanguage: getRequestDisplayLanguage(request),
                },
            });
        },
    );

    api.post(
        "/submission/read",
        {
            schema: {
                body: Dto.contributionSubmissionReadRequest,
                response: { 200: Dto.contributionSubmissionReadResponse },
            },
        },
        async (request) => {
            const { didWrite } = await auth.verifyUcan(request);
            return await readContributionSubmissions({
                db,
                didWrite,
                request: request.body,
            });
        },
    );

    for (const action of ["remove", "removal-status"]) {
        api.post(
            `/participant/statement/${action}`,
            {
                schema: {
                    body: Dto.participantStatementRemovalRequest,
                    response: { 200: Dto.participantStatementRemovalResponse },
                },
            },
            async (request) => {
                const { didWrite } = await auth.verifyUcan(request);
                return await participantStatementRemoval({
                    db,
                    didWrite,
                    request: request.body,
                    checkOnly: action === "removal-status",
                    valkey: queueValkeyRef.current,
                });
            },
        );
    }
    done();
};
