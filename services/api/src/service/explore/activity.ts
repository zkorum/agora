import { and, between, eq, isNotNull, isNull, notExists } from "drizzle-orm";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import { currentOpinionSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    comparisonAnswerTable,
    comparisonResponseTable,
    conversationModerationTable,
    conversationParticipantTable,
    conversationTable,
    gatheringResponseContentTable,
    gatheringResponseTable,
    opinionContentTable,
    opinionModerationTable,
    opinionTable,
    qvResponseTable,
    qvResponseVersionTable,
    rankingItemTable,
    surveyAnswerTable,
    surveyResponseTable,
    userTable,
    voteContentTable,
    voteTable,
} from "@/shared-backend/schema.js";

/** Project listing is applied by the caller. A link-only or locked conversation
 * must not affect a public card's counts or its position on a shelf. */
export function discoverableProjectConversation(db: ReplicaDatabase) {
    return and(
        eq(conversationTable.isIndexed, true),
        eq(conversationTable.isImporting, false),
        isNotNull(conversationTable.currentContentId),
        isNull(conversationTable.deletedAt),
        notExists(
            db
                .select({ id: conversationModerationTable.id })
                .from(conversationModerationTable)
                .where(
                    and(
                        eq(
                            conversationModerationTable.conversationId,
                            conversationTable.id,
                        ),
                        eq(
                            conversationModerationTable.moderationAction,
                            "lock",
                        ),
                        isNull(conversationModerationTable.deletedAt),
                    ),
                ),
        ),
    );
}

/** Aggregate in Postgres: never return accounts, ballot contents or answer text.
 * Use accepted activity inputs rather than visits or mutable project timestamps.
 * Project-level survey answers have no submission timestamp. */
export function weeklyContributors({
    db,
    asOf,
}: {
    db: ReplicaDatabase;
    asOf: Date;
}) {
    const since = new Date(asOf.getTime() - 7 * 24 * 60 * 60 * 1000);
    const notModerated = notExists(
        db
            .select({ id: opinionModerationTable.id })
            .from(opinionModerationTable)
            .where(
                and(
                    eq(opinionModerationTable.opinionId, opinionTable.id),
                    isNull(opinionModerationTable.deletedAt),
                ),
            ),
    );
    const opinionContribution = {
        conversationId: opinionTable.conversationId,
        userId: opinionTable.authorId,
    };
    const participantOpinion = and(
        notModerated,
        isNotNull(opinionTable.currentContentId),
        isNull(opinionTable.deletedAt),
        isNull(opinionTable.accountHiddenAt),
        eq(opinionTable.isSeed, false),
    );
    const opinions = db
        .select(opinionContribution)
        .from(opinionTable)
        .where(
            and(
                participantOpinion,
                between(opinionTable.createdAt, since, asOf),
            ),
        );
    // A later facilitator edit must neither create nor erase the author's earlier contribution.
    const authorEdits = db
        .select(opinionContribution)
        .from(opinionContentTable)
        .innerJoin(
            opinionTable,
            eq(opinionTable.id, opinionContentTable.opinionId),
        )
        .where(
            and(
                participantOpinion,
                eq(opinionContentTable.editedByUserId, opinionTable.authorId),
                between(opinionContentTable.createdAt, since, asOf),
            ),
        );
    const votes = db
        .select({
            conversationId: opinionTable.conversationId,
            userId: voteTable.authorId,
        })
        .from(voteTable)
        .innerJoin(opinionTable, eq(opinionTable.id, voteTable.opinionId))
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .innerJoin(
            voteContentTable,
            and(
                eq(voteContentTable.voteId, voteTable.id),
                eq(voteContentTable.id, voteTable.currentContentId),
            ),
        )
        .where(
            and(
                notModerated,
                currentOpinionSourceCondition(),
                between(voteContentTable.createdAt, since, asOf),
            ),
        );
    const gathering = db
        .select({
            conversationId: gatheringResponseTable.conversationId,
            userId: gatheringResponseTable.authorId,
        })
        .from(gatheringResponseTable)
        .innerJoin(
            gatheringResponseContentTable,
            eq(
                gatheringResponseContentTable.id,
                gatheringResponseTable.currentContentId,
            ),
        )
        .where(
            and(
                eq(gatheringResponseTable.isSeed, false),
                isNull(gatheringResponseTable.accountHiddenAt),
                isNull(gatheringResponseTable.deletedAt),
                isNull(gatheringResponseTable.moderation),
                between(gatheringResponseContentTable.createdAt, since, asOf),
            ),
        );
    const rankingItems = db
        .select({
            conversationId: rankingItemTable.conversationId,
            userId: rankingItemTable.authorId,
        })
        .from(rankingItemTable)
        .where(
            and(
                eq(rankingItemTable.isSeed, false),
                isNotNull(rankingItemTable.currentContentId),
                isNull(rankingItemTable.deletedAt),
                isNull(rankingItemTable.accountHiddenAt),
                isNull(rankingItemTable.moderation),
                between(rankingItemTable.createdAt, since, asOf),
            ),
        );
    const comparisons = db
        .select({
            conversationId: comparisonResponseTable.conversationId,
            userId: comparisonResponseTable.participantId,
        })
        .from(comparisonAnswerTable)
        .innerJoin(
            comparisonResponseTable,
            eq(
                comparisonResponseTable.id,
                comparisonAnswerTable.comparisonResponseId,
            ),
        )
        .where(
            and(
                isNull(comparisonAnswerTable.deletedAt),
                between(comparisonAnswerTable.createdAt, since, asOf),
            ),
        );
    const allocations = db
        .select({
            conversationId: qvResponseTable.conversationId,
            userId: conversationParticipantTable.userId,
        })
        .from(qvResponseTable)
        .innerJoin(
            conversationParticipantTable,
            eq(conversationParticipantTable.id, qvResponseTable.participantId),
        )
        .innerJoin(
            qvResponseVersionTable,
            eq(qvResponseVersionTable.id, qvResponseTable.currentVersionId),
        )
        .where(
            and(
                isNull(qvResponseTable.accountHiddenAt),
                isNull(qvResponseTable.deletedAt),
                isNull(qvResponseVersionTable.deletedAt),
                between(qvResponseVersionTable.createdAt, since, asOf),
            ),
        );
    const surveys = db
        .select({
            conversationId: surveyResponseTable.conversationId,
            userId: surveyResponseTable.participantId,
        })
        .from(surveyAnswerTable)
        .innerJoin(
            surveyResponseTable,
            eq(surveyResponseTable.id, surveyAnswerTable.surveyResponseId),
        )
        .where(
            and(
                isNull(surveyResponseTable.withdrawnAt),
                isNull(surveyAnswerTable.deletedAt),
                between(surveyAnswerTable.updatedAt, since, asOf),
            ),
        );
    // Collapse repeat contributions before joining the directory. UNION ALL lets
    // PostgreSQL rescan every contribution source for each eligible conversation.
    const contributions = opinions
        .union(authorEdits)
        .union(votes)
        .union(gathering)
        .union(rankingItems)
        .union(comparisons)
        .union(allocations)
        .union(surveys)
        .as("contributions");
    return db
        .select({
            projectId: conversationTable.projectId,
            userId: userTable.id,
        })
        .from(contributions)
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, contributions.conversationId),
        )
        .innerJoin(userTable, eq(userTable.id, contributions.userId))
        .where(
            and(
                discoverableProjectConversation(db),
                eq(userTable.isDeleted, false),
                isNull(userTable.authRestrictedAt),
                eq(userTable.isImported, false),
            ),
        )
        .as("weekly_contributors");
}
