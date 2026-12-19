import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { currentOpinionSourceCondition } from "@/shared-backend/opinionEligibility.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    opinionModerationTable,
    opinionTable,
    userTable,
    voteContentTable,
    voteTable,
} from "@/shared-backend/schema.js";
import { getEligibleParticipantIdsForAnalysis } from "@/shared-backend/surveyAnalysis.js";
import { alias } from "drizzle-orm/pg-core";

export async function getAnalysisEligibleOpinionVotes({
    db,
    conversationId,
    opinionIds,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    opinionIds: readonly number[];
}) {
    // Current participant eligibility determines validity. Editing preserves old
    // vote-content links rather than invalidating votes on previous wording.
    const voter = alias(userTable, "eligible_voter");
    const activeVotes = db
        .select({
            opinionId: opinionTable.id,
            authorId: voteTable.authorId,
            vote: voteContentTable.vote,
        })
        .from(voteTable)
        .innerJoin(opinionTable, eq(opinionTable.id, voteTable.opinionId))
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .innerJoin(
            voter,
            and(eq(voter.id, voteTable.authorId), eq(voter.isDeleted, false)),
        )
        .innerJoin(
            voteContentTable,
            eq(voteContentTable.id, voteTable.currentContentId),
        )
        .leftJoin(
            opinionModerationTable,
            and(
                eq(opinionModerationTable.opinionId, opinionTable.id),
                isNull(opinionModerationTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(opinionTable.conversationId, conversationId),
                inArray(opinionTable.id, [...opinionIds]),
                currentOpinionSourceCondition(),
                isNull(opinionModerationTable.id),
            ),
        )
        .as("activeOpinionVotes");
    const eligibleParticipantIds = await getEligibleParticipantIdsForAnalysis({
        db,
        conversationId,
        candidateParticipantIds: async () => {
            const voters = await db
                .selectDistinct({ authorId: activeVotes.authorId })
                .from(activeVotes);
            return voters.map((voter) => voter.authorId);
        },
    });
    return db
        .select()
        .from(activeVotes)
        .where(
            eligibleParticipantIds === undefined
                ? undefined
                : // Bind the full eligible set once, including an empty set.
                  sql`${activeVotes.authorId} = ANY(${sql.param([...eligibleParticipantIds])}::uuid[])`,
        )
        .as("analysisEligibleOpinionVotes");
}

export async function getOpinionIdsWithBlockingVotes({
    db,
    conversationId,
    opinionIds,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    opinionIds: readonly number[];
}): Promise<ReadonlySet<number>> {
    if (opinionIds.length === 0) return new Set();
    const votes = await getAnalysisEligibleOpinionVotes({
        db,
        conversationId,
        opinionIds,
    });
    const rows = await db
        .selectDistinct({ opinionId: votes.opinionId })
        .from(votes)
        .innerJoin(opinionTable, eq(opinionTable.id, votes.opinionId))
        .where(
            or(
                eq(opinionTable.isSeed, true),
                ne(votes.authorId, opinionTable.authorId),
            ),
        );
    return new Set(rows.map((row) => row.opinionId));
}
