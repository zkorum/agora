import { httpErrors } from "@fastify/sensible";
import {
    and,
    desc,
    eq,
    inArray,
    isNull,
    notExists,
    or,
    sql,
    type SQL,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { requireRankingItemDocument } from "@/shared/prioritizationItemContent.js";
import type { Dto } from "@/shared/types/dto.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    currentOpinionSourceCondition,
    readableRankingItemSourceCondition,
} from "@/shared-backend/opinionEligibility.js";
import {
    comparisonItemModerationTable,
    conversationContentTable,
    conversationTable,
    gatheringModerationTable,
    gatheringResponseContentTable,
    gatheringResponseSubmissionAnswerTable,
    gatheringResponseSubmissionTable,
    gatheringResponseTable,
    notificationContributionDecisionTable as detail,
    notificationTable,
    opinionContentTable,
    opinionModerationTable,
    opinionSubmissionTable,
    opinionTable,
    prioritizationItemSubmissionTable,
    projectContentTable,
    projectTable,
    rankingItemContentTable,
    rankingItemTable,
    userTable,
} from "@/shared-backend/schema.js";
import {
    activeProjectContent,
    publishedConversation,
} from "./participantConversationAccess.js";
import { readGatheringFormat } from "./gatheringAccess.js";
import { gatheringResponseEligibility } from "./gatheringEligibility.js";
import { readGatheringAnswersByContentId } from "./gatheringPersistence.js";

type Decision = z.infer<typeof Dto.notificationDecisionResponse>;
interface Target extends Pick<
    Decision,
    "decision" | "reason" | "moderationReason"
> {
    conversationSlugId: string;
    conversationTitle: string;
}

export async function readDecisionTargets({
    tx,
    userId,
    notificationSlugIds,
}: {
    tx: PostgresTransaction;
    userId: string;
    notificationSlugIds: string[];
}) {
    const targets = new Map<
        string,
        {
            target: Target;
            kind: Decision["body"]["kind"];
            source: { submissionId: number } | { contentId: number };
        }
    >();
    if (!notificationSlugIds.length) return targets;
    const queries = decisionTargets({
        tx,
        userId,
        filter: inArray(notificationTable.slugId, notificationSlugIds),
    });
    for (const { kind, query } of queries) {
        for (const {
            slug,
            submissionId,
            contentId,
            rejectionReason,
            moveAction,
            moveReason,
            moderationReason,
            ...destination
        } of await query) {
            const moved =
                destination.decision === "moved" && moveAction === "move";
            const target = {
                ...destination,
                reason:
                    destination.decision === "rejected"
                        ? (rejectionReason ?? undefined)
                        : moved
                          ? (moveReason ?? undefined)
                          : undefined,
                moderationReason: moved
                    ? (moderationReason ?? undefined)
                    : undefined,
            };
            if (target.decision === "rejected" && submissionId !== null)
                targets.set(slug, { target, kind, source: { submissionId } });
            else if (contentId !== null)
                targets.set(slug, { target, kind, source: { contentId } });
        }
    }
    return targets;
}

export function decisionTargets({
    tx,
    userId,
    filter,
}: {
    tx: PostgresTransaction;
    userId: string;
    filter: SQL;
}) {
    const opinionMove = opinionModerationTable;
    const itemMove = comparisonItemModerationTable;
    const responseMove = gatheringModerationTable;
    const methods = [
        {
            kind: "opinion",
            move: tx
                .select({
                    action: opinionMove.moderationAction,
                    reason: opinionMove.moderationExplanation,
                    moderationReason: opinionMove.moderationReason,
                })
                .from(opinionMove)
                .where(
                    and(
                        eq(opinionMove.opinionId, opinionTable.id),
                        isNull(opinionMove.deletedAt),
                        eq(opinionMove.moderationAction, "move"),
                    ),
                )
                .as("current_move"),
            submission: opinionSubmissionTable,
            submissionId: detail.opinionSubmissionId,
            content: opinionContentTable,
            contentId: detail.opinionContentId,
            sourceId: opinionContentTable.opinionId,
            source: opinionTable,
            readable: and(
                currentOpinionSourceCondition(),
                notExists(
                    tx
                        .select({ id: opinionModerationTable.id })
                        .from(opinionModerationTable)
                        .where(
                            and(
                                eq(
                                    opinionModerationTable.opinionId,
                                    opinionTable.id,
                                ),
                                isNull(opinionModerationTable.deletedAt),
                                eq(
                                    opinionModerationTable.moderationAction,
                                    "hide",
                                ),
                            ),
                        ),
                ),
            ),
        },
        {
            kind: "prioritizationItem",
            move: tx
                .select({ action: itemMove.action, reason: itemMove.reason })
                .from(itemMove)
                .where(eq(itemMove.rankingItemId, rankingItemTable.id))
                .orderBy(desc(itemMove.id))
                .limit(1)
                .as("current_move"),
            submission: prioritizationItemSubmissionTable,
            submissionId: detail.prioritizationItemSubmissionId,
            content: rankingItemContentTable,
            contentId: detail.rankingItemContentId,
            sourceId: rankingItemContentTable.rankingItemId,
            source: rankingItemTable,
            readable: and(
                readableRankingItemSourceCondition(),
                or(
                    isNull(rankingItemTable.moderation),
                    eq(rankingItemTable.moderation, "move"),
                ),
            ),
        },
        {
            kind: "gatheringResponse",
            move: tx
                .select({
                    action: responseMove.action,
                    reason: responseMove.reason,
                })
                .from(responseMove)
                .where(eq(responseMove.responseId, gatheringResponseTable.id))
                .orderBy(desc(responseMove.id))
                .limit(1)
                .as("current_move"),
            submission: gatheringResponseSubmissionTable,
            submissionId: detail.gatheringResponseSubmissionId,
            content: gatheringResponseContentTable,
            contentId: detail.gatheringResponseContentId,
            sourceId: gatheringResponseContentTable.responseId,
            source: gatheringResponseTable,
            readable: and(
                gatheringResponseEligibility(tx),
                or(
                    isNull(gatheringResponseTable.moderation),
                    eq(gatheringResponseTable.moderation, "move"),
                ),
            ),
        },
    ] as const;
    return methods.map(
        ({
            kind,
            move,
            submission,
            submissionId,
            content,
            contentId,
            sourceId,
            source,
            readable,
        }) => {
            const query = tx
                .select({
                    slug: sql<string>`${notificationTable.slugId}`.as(
                        "decision_notification_slug",
                    ),
                    decision: detail.decision,
                    rejectionReason: submission.rejectionReason,
                    moveAction: move.action,
                    moveReason: move.reason,
                    moderationReason:
                        kind === "opinion"
                            ? move.moderationReason
                            : sql<null>`null`.as("moderation_reason"),
                    conversationSlugId: conversationTable.slugId,
                    conversationTitle: conversationContentTable.title,
                    submissionId: submission.id,
                    contentId: content.id,
                })
                .from(notificationTable)
                .innerJoin(
                    detail,
                    eq(detail.notificationId, notificationTable.id),
                )
                .innerJoin(
                    userTable,
                    eq(userTable.id, notificationTable.userId),
                )
                .leftJoin(
                    submission,
                    and(
                        eq(submission.id, submissionId),
                        eq(submission.authorId, userId),
                    ),
                )
                .leftJoin(
                    content,
                    eq(
                        content.id,
                        sql`coalesce(${contentId}, ${submission.publishedContentId})`,
                    ),
                )
                .leftJoin(
                    source,
                    and(
                        eq(source.id, sourceId),
                        eq(source.currentContentId, content.id),
                    ),
                )
                .leftJoinLateral(move, eq(detail.decision, "moved"))
                .innerJoin(
                    conversationTable,
                    eq(
                        conversationTable.id,
                        sql`coalesce(${source.conversationId}, ${submission.conversationId})`,
                    ),
                )
                .innerJoin(
                    conversationContentTable,
                    eq(
                        conversationContentTable.id,
                        conversationTable.currentContentId,
                    ),
                )
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, conversationTable.projectId),
                )
                .innerJoin(projectContentTable, activeProjectContent)
                .where(
                    and(
                        filter,
                        eq(notificationTable.userId, userId),
                        eq(
                            notificationTable.notificationType,
                            "contribution_decision",
                        ),
                        isNull(userTable.authRestrictedAt),
                        eq(userTable.isDeleted, false),
                        publishedConversation,
                        or(
                            and(
                                eq(detail.decision, "rejected"),
                                eq(submission.status, "rejected"),
                            ),
                            and(
                                eq(source.authorId, userId),
                                readable,
                                or(
                                    and(
                                        eq(detail.decision, "approved"),
                                        eq(submission.status, "approved"),
                                    ),
                                    inArray(detail.decision, [
                                        "moved",
                                        "restored",
                                    ]),
                                ),
                            ),
                        ),
                    ),
                );
            return { kind, query };
        },
    );
}

export async function readNotificationDecision({
    db,
    userId,
    request: { conversationSlugId, notificationSlugId },
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.notificationDecisionRequest>;
}): Promise<Decision> {
    return await getPrimaryDatabase(db).transaction(
        async (tx): Promise<Decision> => {
            const targets = await readDecisionTargets({
                tx,
                userId,
                notificationSlugIds: [notificationSlugId],
            });
            const entry = targets.get(notificationSlugId);
            if (entry?.target.conversationSlugId !== conversationSlugId)
                throw httpErrors.notFound();
            const {
                target: { decision, reason, moderationReason },
                kind,
                source,
            } = entry;
            if (kind === "gatheringResponse") {
                if ("submissionId" in source) {
                    const table = gatheringResponseSubmissionTable;
                    const [row] = await tx
                        .select({
                            configId: table.configId,
                        })
                        .from(table)
                        .where(eq(table.id, source.submissionId));
                    const answer = gatheringResponseSubmissionAnswerTable;
                    const answers = await tx
                        .select({
                            fieldId: answer.fieldId,
                            value: answer.value,
                        })
                        .from(answer)
                        .where(eq(answer.submissionId, source.submissionId));
                    const responseFormat = await readGatheringFormat({
                        tx,
                        configId: row.configId,
                    });
                    return {
                        decision,
                        reason,
                        body: { kind, responseFormat, answers },
                    };
                }
                const table = gatheringResponseContentTable;
                const [row] = await tx
                    .select({
                        configId: table.configId,
                    })
                    .from(table)
                    .where(eq(table.id, source.contentId));
                const responseFormat = await readGatheringFormat({
                    tx,
                    configId: row.configId,
                });
                const answers = (
                    await readGatheringAnswersByContentId({
                        tx,
                        contentIds: [source.contentId],
                    })
                ).get(source.contentId);
                if (!answers) throw httpErrors.notFound();
                return {
                    decision,
                    reason,
                    body: { kind, responseFormat, answers },
                };
            }
            if ("submissionId" in source) {
                const table =
                    kind === "opinion"
                        ? opinionSubmissionTable
                        : prioritizationItemSubmissionTable;
                const [row] = await tx
                    .select({
                        content: table.content,
                    })
                    .from(table)
                    .where(eq(table.id, source.submissionId));
                return {
                    decision,
                    reason,
                    body: { kind, content: row.content },
                };
            }
            if (kind === "opinion") {
                const [row] = await tx
                    .select({
                        content: opinionContentTable.content,
                    })
                    .from(opinionContentTable)
                    .where(eq(opinionContentTable.id, source.contentId));
                return {
                    decision,
                    body: { kind, content: row.content },
                    reason,
                    moderationReason,
                };
            }
            const table = rankingItemContentTable;
            const [row] = await tx
                .select({
                    content: table.content,
                })
                .from(table)
                .where(eq(table.id, source.contentId));
            return {
                decision,
                reason,
                body: {
                    kind,
                    content: requireRankingItemDocument(row.content),
                },
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}
