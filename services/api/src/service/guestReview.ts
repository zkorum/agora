import { createHash } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
    accountGatheringChoices,
    hasComparisonChoice,
    hasSurveyChoice,
} from "./guestConflicts.js";
import type { z } from "zod";
import type { guestSignInOutcome } from "@/shared/types/dto-auth.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    comparisonResponseTable as comparison,
    conversationParticipantTable as participant,
    gatheringResponseTable as gathering,
    gatheringResponseSubmissionTable as submission,
    opinionSubmissionTable,
    prioritizationItemSubmissionTable,
    opinionTable,
    rankingItemTable,
    qvResponseTable as ballot,
    surveyResponseTable as survey,
    surveyAnswerTable as answer,
    surveyAnswerOptionTable as option,
    voteTable as vote,
} from "@/shared-backend/schema.js";

type Review = Extract<z.infer<typeof guestSignInOutcome>, { kind: "review" }>;
type Category = Review["counts"][number]["category"];

// Only counts leave the service. Bind confirmation to the actual contributions
// and conflicts, not just totals (which can stay equal after a replacement).
export async function guestReview({
    db,
    guestUserId,
    userId,
    attemptId,
}: {
    db: PostgresTransaction;
    guestUserId: string;
    userId: string;
    attemptId: string;
}): Promise<Review> {
    const users = [guestUserId, userId];
    const counts: Review["counts"] = [];
    const digest = createHash("sha256")
        .update(attemptId)
        .update(guestUserId)
        .update(userId);
    function count(
        category: Category,
        rows: readonly { owner: string | null; slot: string | number }[],
        reserved: readonly { slot: number }[] = [],
    ) {
        const occupied = new Set<string | number>(
            reserved.map(({ slot }) => slot),
        );
        for (const row of rows)
            if (row.owner === userId) occupied.add(row.slot);
        const personal = rows.filter((row) => row.owner === guestUserId);
        if (!personal.length) return;
        const slots = new Set(personal.map((row) => row.slot));
        const conflict = [...slots].filter((slot) => occupied.has(slot)).length;
        counts.push({ category, transfer: slots.size - conflict, conflict });
        digest.update(category);
        for (const row of reserved)
            if (slots.has(row.slot)) digest.update(JSON.stringify(row));
        for (const row of rows)
            if (slots.has(row.slot)) digest.update(JSON.stringify(row));
        digest.update(
            JSON.stringify([...slots].filter((slot) => occupied.has(slot))),
        );
    }
    count(
        "votes",
        await db
            .select({
                owner: vote.authorId,
                slot: vote.opinionId,
                version: vote.currentContentId,
            })
            .from(vote)
            .where(
                and(
                    inArray(vote.authorId, users),
                    isNotNull(vote.currentContentId),
                ),
            )
            .orderBy(vote.id),
    );
    for (const table of [opinionTable, rankingItemTable]) {
        count(
            "statements",
            await db
                .select({
                    owner: table.authorId,
                    slot: table.id,
                    version: table.currentContentId,
                })
                .from(table)
                .where(
                    and(
                        eq(table.authorId, guestUserId),
                        eq(table.isSeed, false),
                        isNotNull(table.currentContentId),
                        isNull(table.deletedAt),
                    ),
                )
                .orderBy(table.id),
        );
    }
    for (const table of [
        opinionSubmissionTable,
        prioritizationItemSubmissionTable,
    ]) {
        count(
            "submissions",
            await db
                .select({
                    owner: table.authorId,
                    slot: table.id,
                    revision: table.revision,
                    status: table.status,
                })
                .from(table)
                .where(
                    and(
                        eq(table.authorId, guestUserId),
                        inArray(table.status, ["pending", "rejected"]),
                    ),
                )
                .orderBy(table.id),
        );
    }
    const responses = await db
        .select({
            owner: gathering.authorId,
            slot: gathering.conversationId,
            version: gathering.currentContentId,
        })
        .from(gathering)
        .where(
            and(
                eq(gathering.authorId, guestUserId),
                isNull(gathering.deletedAt),
            ),
        )
        .orderBy(gathering.id);
    const submissions = await db
        .select({
            owner: submission.authorId,
            slot: submission.conversationId,
            id: submission.id,
            revision: submission.revision,
        })
        .from(submission)
        .where(
            and(
                eq(submission.authorId, guestUserId),
                eq(submission.status, "pending"),
            ),
        )
        .orderBy(submission.id);
    const reserved = await accountGatheringChoices({
        db,
        userId,
        conversationIds: [...responses, ...submissions].map(({ slot }) => slot),
    });
    count("gathering", responses, reserved);
    count("submissions", submissions, reserved);
    // Rejected submissions are private receipts, not candidates for the
    // single current response. Keep each one even when the account participated.
    count(
        "submissions",
        await db
            .select({
                owner: submission.authorId,
                slot: submission.id,
                revision: submission.revision,
                status: submission.status,
            })
            .from(submission)
            .where(
                and(
                    eq(submission.authorId, guestUserId),
                    eq(submission.status, "rejected"),
                ),
            )
            .orderBy(submission.id),
    );
    count(
        "comparisons",
        await db
            .select({
                owner: comparison.participantId,
                slot: comparison.conversationId,
                id: comparison.id,
                progress: comparison.comparisons,
                complete: comparison.isComplete,
            })
            .from(comparison)
            .where(
                or(
                    and(
                        eq(comparison.participantId, guestUserId),
                        sql`jsonb_array_length(${comparison.comparisons}) > 0`,
                    ),
                    and(
                        eq(comparison.participantId, userId),
                        hasComparisonChoice({ db, response: comparison }),
                    ),
                ),
            )
            .orderBy(comparison.id),
    );
    count(
        "qv",
        await db
            .select({
                owner: participant.userId,
                slot: ballot.conversationId,
                version: ballot.currentVersionId,
            })
            .from(ballot)
            .innerJoin(participant, eq(participant.id, ballot.participantId))
            .where(
                or(
                    and(
                        eq(participant.userId, guestUserId),
                        isNull(ballot.deletedAt),
                        isNull(ballot.accountHiddenAt),
                        isNotNull(ballot.currentVersionId),
                    ),
                    and(
                        eq(participant.userId, userId),
                        or(
                            isNotNull(ballot.currentVersionId),
                            isNotNull(ballot.deletedAt),
                            isNotNull(ballot.accountHiddenAt),
                        ),
                    ),
                ),
            )
            .orderBy(ballot.id),
    );
    count(
        "surveys",
        await db
            .select({
                owner: survey.participantId,
                slot: sql<string>`coalesce('activity:' || ${survey.conversationId}, 'project:' || ${survey.projectId})`,
                id: survey.id,
                withdrawn: isNotNull(survey.withdrawnAt),
                completed: isNotNull(survey.completedAt),
                answer: answer.id,
                version: answer.answeredQuestionSemanticVersion,
                choice: option.surveyQuestionOptionId,
                writeInVersion: option.writeInVersion,
            })
            .from(survey)
            .leftJoin(
                answer,
                and(
                    eq(answer.surveyResponseId, survey.id),
                    isNull(answer.deletedAt),
                ),
            )
            .leftJoin(
                option,
                and(
                    eq(option.surveyAnswerId, answer.id),
                    isNull(option.deletedAt),
                ),
            )
            .where(
                and(
                    inArray(survey.participantId, users),
                    hasSurveyChoice({ db, response: survey }),
                ),
            )
            .orderBy(survey.id, answer.id, option.id),
    );
    const totals = new Map<Category, Review["counts"][number]>();
    for (const row of counts) {
        const total = totals.get(row.category);
        if (total) {
            total.transfer += row.transfer;
            total.conflict += row.conflict;
        } else totals.set(row.category, row);
    }
    return {
        kind: "review",
        review: digest.digest("hex"),
        counts: [...totals.values()],
    };
}
