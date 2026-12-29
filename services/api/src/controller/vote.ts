import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Dto } from "@/shared/types/dto.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";
import { nowZeroMs } from "@/shared/util.js";
import type { VoteBuffer } from "@/service/voteBuffer.js";
import {
    readMappingBallot,
    readMappingVotes,
} from "@/service/mappingParticipation.js";
import { castVoteForOpinionSlugId } from "@/service/voting.js";
import {
    getClosedVoteWithdrawalStatus,
    readClosedVoteWithdrawalOutcome,
    withdrawClosedVotes,
} from "@/service/closedVoteWithdrawal.js";

interface VoteOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "requireGuestOrLoggedIn" | "verifyUcan">;
    voteBuffer: VoteBuffer;
}

export const voteRoutes: FastifyPluginCallbackZod<VoteOptions> = (
    api,
    { db, auth, voteBuffer },
    done,
) => {
    api.post(
        "/conversation/participant/mapping/ballot",
        {
            schema: {
                body: Dto.mappingBallotRequest,
                response: { 200: Dto.mappingBallotResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const userId = request.body.includeVotes
                ? (await auth.requireGuestOrLoggedIn(request)).deviceStatus
                      .userId
                : undefined;
            return await readMappingBallot({
                db,
                userId,
                conversationSlugId: request.body.conversationSlugId,
                opinionSlugIds: request.body.opinionSlugIds,
            });
        },
    );
    api.post(
        "/conversation/participant/mapping/votes",
        {
            schema: {
                body: Dto.mappingVotesRequest,
                response: { 200: Dto.mappingVotesResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            return await readMappingVotes({
                db,
                userId: deviceStatus.userId,
                request: request.body,
            });
        },
    );

    api.route({
        method: "POST",
        url: "/vote/cast",
        schema: {
            body: Dto.castVoteRequest,
            response: {
                200: Dto.castVoteResponse,
            },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite } = await auth.verifyUcan(request);

            return await castVoteForOpinionSlugId({
                db,
                voteBuffer,
                opinionSlugId: request.body.opinionSlugId,
                didWrite,
                votingAction: request.body.chosenOption,
                sourceVersion: request.body.sourceVersion,
                userAgent: request.headers["user-agent"] ?? "Unknown device",
                now: nowZeroMs(),
                currentDisplayLanguage: getRequestDisplayLanguage(request),
                returnIsUserClustered: request.body.returnIsUserClustered,
                clientAction: request.body.clientAction,
            });
        },
    });

    api.route({
        method: "POST",
        url: "/vote/withdraw/status",
        schema: {
            body: Dto.closedVoteWithdrawalStatusRequest,
            response: { 200: Dto.closedVoteWithdrawalStatusResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            return await getClosedVoteWithdrawalStatus({
                db,
                conversationSlugId: request.body.conversationSlugId,
                userId: deviceStatus.userId,
            });
        },
    });
    api.route({
        method: "POST",
        url: "/vote/withdraw/outcome",
        schema: {
            body: Dto.closedVoteWithdrawalOutcomeRequest,
            response: { 200: Dto.closedVoteWithdrawalOutcome },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { didWrite } = await auth.verifyUcan(request);
            return await readClosedVoteWithdrawalOutcome({
                db,
                didWrite,
                request: request.body,
            });
        },
    });
    api.route({
        method: "POST",
        url: "/vote/withdraw",
        schema: {
            body: Dto.closedVoteWithdrawalRequest,
            response: { 200: Dto.closedVoteWithdrawalResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const { didWrite, deviceStatus } =
                await auth.requireGuestOrLoggedIn(request);
            return await withdrawClosedVotes({
                db,
                didWrite,
                userId: deviceStatus.userId,
                request: request.body,
                now: new Date(),
            });
        },
    });

    done();
};
