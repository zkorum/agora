import {
    conversationTable,
    userTable,
    deviceTable,
    retiredDeviceKeyTable,
    opinionTable,
    voteContentTable,
    voteTable,
} from "@/shared-backend/schema.js";
import type {
    FetchUserVotesForPostSlugIdsResponse,
    CastVoteResponse,
} from "@/shared/types/dto.js";
import type { VotingAction } from "@/shared/types/zod.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { buildVoteSourceQuery } from "./voteQueries.js";
import type { VoteBufferInput } from "./voteBufferTypes.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { isUserInSelectedOpinionGroup } from "./opinionGroupAnalysis.js";
import {
    checkConversationParticipation,
    lockMappingForVoteAdmission,
} from "./participationGate.js";
import type { VoteBuffer } from "./voteBuffer.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";

interface CastVoteForOpinionSlugIdProps {
    db: PostgresJsDatabase;
    voteBuffer: VoteBuffer;
    opinionSlugId: string;
    didWrite: string;
    votingAction: VotingAction;
    userAgent: string;
    now: Date;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
    returnIsUserClustered?: boolean;
    sourceVersion: string;
    clientAction?: VoteBufferInput["clientAction"];
}

interface GetUserVotesForPostSlugIdsProps {
    db: PostgresJsDatabase;
    postSlugIdList: string[];
    userId: string;
}

export async function getUserVotesForPostSlugIds({
    db,
    postSlugIdList,
    userId,
}: GetUserVotesForPostSlugIdsProps): Promise<FetchUserVotesForPostSlugIdsResponse> {
    const uniquePostSlugIds = Array.from(new Set(postSlugIdList));
    if (uniquePostSlugIds.length === 0) {
        return [];
    }

    const userResponses = await db
        .select({
            optionChosen: voteContentTable.vote,
            opinionSlugId: opinionTable.slugId,
        })
        .from(voteTable)
        .innerJoin(
            voteContentTable,
            eq(voteContentTable.id, voteTable.currentContentId),
        )
        .innerJoin(opinionTable, eq(opinionTable.id, voteTable.opinionId))
        .innerJoin(
            conversationTable,
            eq(opinionTable.conversationId, conversationTable.id),
        )
        .where(
            and(
                inArray(conversationTable.slugId, uniquePostSlugIds),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
                isNotNull(opinionTable.currentContentId),
                eq(voteTable.authorId, userId),
            ),
        );

    return userResponses.map((response) => ({
        opinionSlugId: response.opinionSlugId,
        votingAction: response.optionChosen,
    }));
}

interface CheckUserIsClusteredProps {
    db: PostgresJsDatabase;
    userId: string;
    conversationId: number;
}

async function checkUserIsClustered({
    db,
    userId,
    conversationId,
}: CheckUserIsClusteredProps): Promise<boolean> {
    return await isUserInSelectedOpinionGroup({
        db,
        userId,
        conversationId,
    });
}

/**
 * Cast vote using buffered processing (batched writes)
 *
 * This function validates the vote, gets userId, then adds it to the VoteBuffer
 * instead of writing directly to the database. The buffer flushes
 * votes every 1 second, reducing opinion UPDATE contention by 90-95%.
 *
 * Returns immediately after validation (does not wait for DB write).
 */
export async function castVoteForOpinionSlugId({
    db,
    voteBuffer,
    opinionSlugId,
    didWrite,
    votingAction,
    userAgent,
    now,
    currentDisplayLanguage,
    returnIsUserClustered,
    sourceVersion,
    clientAction,
}: CastVoteForOpinionSlugIdProps): Promise<CastVoteResponse> {
    const accepted = await getPrimaryDatabase(db).transaction(
        async (
            tx,
        ): Promise<
            | Extract<CastVoteResponse, { success: false }>
            | { success: true; participantId: string; conversationId: number }
        > => {
            const conversation = await lockMappingForVoteAdmission({
                db: tx,
                didWrite,
                opinionSlugId,
            });
            if (!conversation)
                return { success: false, reason: "statement_changed" };
            const { conversationSlugId, id: conversationId } = conversation;
            const participationCheck = await checkConversationParticipation({
                db: tx,
                conversationSlugId,
                didWrite,
                userAgent,
                now,
                currentDisplayLanguage,
            });
            if (!participationCheck.success) return participationCheck;
            if (
                conversation.userId !== null &&
                conversation.userId !== participationCheck.participantId
            )
                return { success: false, reason: "statement_changed" };
            const accounts = await tx
                .select({
                    contributionRevision: userTable.contributionRevision,
                })
                .from(deviceTable)
                .innerJoin(userTable, eq(userTable.id, deviceTable.userId))
                .leftJoin(
                    retiredDeviceKeyTable,
                    eq(retiredDeviceKeyTable.didWrite, deviceTable.didWrite),
                )
                .where(
                    and(
                        eq(deviceTable.didWrite, didWrite),
                        eq(userTable.id, participationCheck.participantId),
                        eq(userTable.isDeleted, false),
                        isNull(retiredDeviceKeyTable.didWrite),
                    ),
                );
            const account = accounts.at(0);
            if (account === undefined)
                return { success: false, reason: "statement_changed" };
            const contentRows = await buildVoteSourceQuery({
                db: tx,
                opinionSlugId,
                participantId: participationCheck.participantId,
            });
            const content = contentRows.at(0);
            if (content?.isClosed)
                return {
                    success: false,
                    reason: "conversation_closed",
                    participationStatus: {
                        status: "blocked",
                        reason: "conversation_closed",
                    },
                };
            if (
                content === undefined ||
                (votingAction !== "cancel" &&
                    sourceVersion !== content.sourceVersion)
            )
                return { success: false, reason: "statement_changed" };

            const admission = await voteBuffer.add({
                vote: {
                    userId: participationCheck.participantId,
                    contributionRevision: account.contributionRevision,
                    opinionId: content.commentId,
                    opinionContentId: content.contentId,
                    conversationId,
                    vote: votingAction,
                    timestamp: now,
                    scope: {
                        epoch: content.epoch,
                        minimumSequence:
                            content.previousEpoch === content.epoch
                                ? (content.sequence ?? 0)
                                : 0,
                    },
                    clientAction,
                },
            });
            if (admission === "conversation_closed")
                return {
                    success: false,
                    reason: "conversation_closed",
                    participationStatus: {
                        status: "blocked",
                        reason: "conversation_closed",
                    },
                };

            return {
                success: true,
                participantId: participationCheck.participantId,
                conversationId,
            };
        },
    );
    if (!accepted.success) return accepted;

    // Only run clustering check if frontend requests it
    let userIsClustered: boolean | undefined;
    if (returnIsUserClustered) {
        userIsClustered = await checkUserIsClustered({
            db,
            userId: accepted.participantId,
            conversationId: accepted.conversationId,
        });
    }

    return { success: true, userIsClustered };
}
