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
interface Target {
    decision: Decision["decision"];
    conversationSlugId: string;
    conversationTitle: string;
}

// Use the same authorization for the inbox and an opened bookmark. A decision
// about a previous revision must never resolve to replacement wording.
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
    const methods = [
        {
            kind: "opinion",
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
    for (const {
        kind,
        submission,
        submissionId,
        content,
        contentId,
        sourceId,
        source,
        readable,
    } of methods) {
        const rows = await tx
            .select({
                slug: notificationTable.slugId,
                decision: detail.decision,
                conversationSlugId: conversationTable.slugId,
                conversationTitle: conversationContentTable.title,
                submissionId: submission.id,
                contentId: content.id,
            })
            .from(notificationTable)
            .innerJoin(detail, eq(detail.notificationId, notificationTable.id))
            .innerJoin(userTable, eq(userTable.id, notificationTable.userId))
            .leftJoin(
                submission,
                and(
                    eq(submission.id, submissionId),
                    eq(submission.authorId, userId),
                ),
            )
            // Approval points at the published revision via its submission;
            // Move and restore reference the revision directly.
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
                    inArray(notificationTable.slugId, notificationSlugIds),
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
                                inArray(detail.decision, ["moved", "restored"]),
                            ),
                        ),
                    ),
                ),
            );
        for (const { slug, submissionId, contentId, ...target } of rows) {
            if (target.decision === "rejected" && submissionId !== null)
                targets.set(slug, { target, kind, source: { submissionId } });
            else if (contentId !== null)
                targets.set(slug, { target, kind, source: { contentId } });
        }
    }
    return targets;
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
                target: { decision },
                kind,
                source,
            } = entry;
            if (kind === "gatheringResponse") {
                if ("submissionId" in source) {
                    const table = gatheringResponseSubmissionTable;
                    const [row] = await tx
                        .select({
                            configId: table.configId,
                            reason: table.rejectionReason,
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
                        reason: row.reason ?? undefined,
                        body: { kind, responseFormat, answers },
                    };
                }
                const table = gatheringResponseContentTable;
                const [row] = await tx
                    .select({
                        configId: table.configId,
                        responseId: table.responseId,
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
                const moves =
                    decision === "moved"
                        ? await tx
                              .select({
                                  action: gatheringModerationTable.action,
                                  reason: gatheringModerationTable.reason,
                              })
                              .from(gatheringModerationTable)
                              .where(
                                  eq(
                                      gatheringModerationTable.responseId,
                                      row.responseId,
                                  ),
                              )
                              .orderBy(desc(gatheringModerationTable.id))
                              .limit(1)
                        : [];
                const last = moves.at(0);
                return {
                    decision,
                    reason: last?.action === "move" ? last.reason : undefined,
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
                        reason: table.rejectionReason,
                    })
                    .from(table)
                    .where(eq(table.id, source.submissionId));
                return {
                    decision,
                    reason: row.reason ?? undefined,
                    body: { kind, content: row.content },
                };
            }
            if (kind === "opinion") {
                const move = opinionModerationTable;
                const [row] = await tx
                    .select({
                        content: opinionContentTable.content,
                        reason: move.moderationExplanation,
                        moderationReason: move.moderationReason,
                    })
                    .from(opinionContentTable)
                    .leftJoin(
                        move,
                        and(
                            eq(move.opinionId, opinionContentTable.opinionId),
                            eq(move.moderationAction, "move"),
                            isNull(move.deletedAt),
                        ),
                    )
                    .where(eq(opinionContentTable.id, source.contentId));
                return {
                    decision,
                    body: { kind, content: row.content },
                    reason:
                        decision === "moved"
                            ? (row.reason ?? undefined)
                            : undefined,
                    moderationReason:
                        decision === "moved"
                            ? (row.moderationReason ?? undefined)
                            : undefined,
                };
            }
            const table = rankingItemContentTable;
            const move = comparisonItemModerationTable;
            const [row] = await tx
                .select({
                    content: table.content,
                    action: move.action,
                    reason: move.reason,
                })
                .from(table)
                .leftJoin(move, eq(move.rankingItemId, table.rankingItemId))
                .where(eq(table.id, source.contentId))
                .orderBy(desc(move.id))
                .limit(1);
            return {
                decision,
                reason:
                    decision === "moved" && row.action === "move"
                        ? (row.reason ?? undefined)
                        : undefined,
                body: {
                    kind,
                    content: requireRankingItemDocument(row.content),
                },
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}
