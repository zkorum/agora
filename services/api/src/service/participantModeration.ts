import { httpErrors } from "@fastify/sensible";
import { createHash } from "node:crypto";
import { and, desc, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { generateRandomSlugId } from "@/crypto.js";
import { htmlToCountedText } from "@/shared/richText.js";
import type * as dto from "@/shared/types/participant-moderation.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    currentOpinionSourceCondition,
    currentRankingItemSourceCondition,
} from "@/shared-backend/opinionEligibility.js";
import {
    conversationTable as activity,
    conversationContentTable as description,
    projectTable as project,
    participantModerationTable as decision,
    userTable as account,
    notificationTable,
    opinionTable as opinion,
    opinionContentTable as wording,
    opinionModerationTable as moderation,
    gatheringResponseTable as response,
    gatheringAnswerTable as answer,
    rankingItemTable as item,
    rankingItemContentTable as document,
    rankingItemExternalSourceTable as external,
} from "@/shared-backend/schema.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { contributions } from "./abuseReport/facilitatorReview.js";
import { gatheringResponseEligibility } from "./gatheringEligibility.js";
import { hasConversationCapabilityBySlug } from "./organizationAuthorization.js";
import { publishedConversation } from "./participantConversationAccess.js";
import { wakeRankingStatsRefreshes } from "./comparisonQueue.js";
import { moveContributions } from "./moveContributions.js";
import { anyIdIn } from "./moderationBatches.js";

interface Viewer {
    db: PostgresJsDatabase;
    userId: string;
}
type Context = z.infer<typeof dto.moderationContext>;
type Target = z.infer<typeof dto.moderationTarget>;
type Tx = PostgresTransaction;

async function scope({
    tx,
    userId,
    conversationSlugId,
}: Context & { tx: Tx; userId: string }) {
    const parent = (
        await tx
            .select({
                id: activity.id,
                projectId: activity.projectId,
                type: activity.conversationType,
                qv: activity.creditVotingConfigId,
            })
            .from(activity)
            .innerJoin(project, eq(project.id, activity.projectId))
            .where(
                and(
                    eq(activity.slugId, conversationSlugId),
                    publishedConversation,
                ),
            )
    ).at(0);
    if (
        !parent ||
        !(await hasConversationCapabilityBySlug({
            db: tx,
            userId,
            conversationSlugId,
            capability: "conversation_moderate",
        }))
    )
        throw httpErrors.notFound();
    return parent;
}

type Parent = Awaited<ReturnType<typeof scope>>;
function applicable(parent: Parent) {
    return and(
        eq(decision.projectId, parent.projectId),
        or(
            eq(decision.projectWide, true),
            eq(decision.conversationId, parent.id),
        ),
    );
}

function active(parent: Parent) {
    return and(
        applicable(parent),
        isNull(decision.liftedAt),
        isNotNull(decision.restriction),
    );
}

async function author({
    tx,
    parent,
    target,
    userId,
}: {
    tx: Tx;
    parent: Parent;
    target: Target;
    userId: string;
}) {
    if (parent.qv !== null) throw httpErrors.notFound();
    const table =
        parent.type === "polis"
            ? opinion
            : parent.type === "gathering"
              ? response
              : item;
    const source = (
        await contributions({
            tx,
            table,
            conversationId: parent.id,
            slugs: [target.contributionSlugId],
        })
    ).at(0);
    if (
        !source?.authorId ||
        source.isSeed ||
        source.restricted ||
        source.authorId === userId ||
        ("moderation" in source && source.moderation === "hide")
    )
        throw httpErrors.notFound();
    return source.authorId;
}

async function review({
    tx,
    userId,
    target,
    write,
}: {
    tx: Tx;
    userId: string;
    target: Target;
    write: boolean;
}) {
    const parent = await scope({ tx, userId, ...target });
    const authorId = await author({ tx, parent, target, userId });
    const identity = tx
        .select({ username: account.username })
        .from(account)
        .where(
            and(
                eq(account.id, authorId),
                eq(account.isDeleted, false),
                isNull(account.authRestrictedAt),
            ),
        );
    const participant = (
        await (write ? identity.for("no key update") : identity)
    ).at(0);
    if (!participant) throw httpErrors.notFound();
    const projectWide = target.scope === "project";
    const activities = tx
        .select({
            id: activity.id,
            slugId: activity.slugId,
            title: description.title,
            configId: activity.rankingConfigId,
        })
        .from(activity)
        .innerJoin(project, eq(project.id, activity.projectId))
        .innerJoin(description, eq(description.id, activity.currentContentId))
        .where(
            and(
                publishedConversation,
                eq(activity.projectId, parent.projectId),
                projectWide ? undefined : eq(activity.id, parent.id),
            ),
        )
        .orderBy(activity.id);
    const parents = await (write
        ? activities.for("no key update", { of: activity })
        : activities);
    if (!parents.some((p) => p.id === parent.id)) throw httpErrors.conflict();
    if (write) {
        const current = await scope({ tx, userId, ...target });
        if (
            current.projectId !== parent.projectId ||
            (await author({ tx, parent: current, target, userId })) !== authorId
        )
            throw httpErrors.conflict();
    }
    const previous = (
        await tx
            .select({
                restriction: decision.restriction,
                id: decision.decisionSlugId,
            })
            .from(decision)
            .where(
                and(
                    active(parent),
                    eq(decision.userId, authorId),
                    eq(decision.projectWide, projectWide),
                ),
            )
    ).at(0);
    const activityIds = anyIdIn(parents.map((p) => p.id));
    const opinions = await tx
        .select({
            id: opinion.id,
            conversationId: opinion.conversationId,
            contributionSlugId: opinion.slugId,
            contentId: wording.id,
            text: wording.content,
        })
        .from(opinion)
        .innerJoin(wording, eq(wording.id, opinion.currentContentId))
        .innerJoin(account, eq(account.id, opinion.authorId))
        .leftJoin(
            moderation,
            and(
                eq(moderation.opinionId, opinion.id),
                isNull(moderation.deletedAt),
            ),
        )
        .where(
            and(
                eq(opinion.conversationId, activityIds),
                eq(opinion.authorId, authorId),
                eq(opinion.isSeed, false),
                currentOpinionSourceCondition(),
                isNull(moderation.id),
            ),
        )
        .orderBy(opinion.id);
    const items = await tx
        .select({
            id: item.id,
            conversationId: item.conversationId,
            contributionSlugId: item.slugId,
            contentId: document.id,
            text: document.content,
            title: document.title,
        })
        .from(item)
        .innerJoin(document, eq(document.id, item.currentContentId))
        .innerJoin(account, eq(account.id, item.authorId))
        .leftJoin(external, eq(external.rankingItemId, item.id))
        .where(
            and(
                eq(item.conversationId, activityIds),
                eq(item.authorId, authorId),
                eq(item.isSeed, false),
                currentRankingItemSourceCondition(),
                isNull(external.id),
            ),
        )
        .orderBy(item.id);
    const answers = await tx
        .select({
            id: response.id,
            conversationId: response.conversationId,
            contributionSlugId: response.slugId,
            contentId: answer.contentId,
            text: answer.value,
        })
        .from(response)
        .innerJoin(answer, eq(answer.contentId, response.currentContentId))
        .where(
            and(
                eq(response.conversationId, activityIds),
                eq(response.authorId, authorId),
                gatheringResponseEligibility(tx),
                isNull(response.moderation),
            ),
        )
        .orderBy(response.id, answer.fieldId);
    const byResponse = new Map<number, (typeof answers)[number]>();
    for (const field of answers) {
        const row = byResponse.get(field.id);
        if (row) row.text += `\n${field.text}`;
        else byResponse.set(field.id, { ...field });
    }
    const responses = [...byResponse.values()];
    const titles = new Map(parents.map((p) => [p.id, p.title]));
    const rows = [
        ...opinions.map((row) => ({
            ...row,
            text: htmlToCountedText(row.text),
        })),
        ...items.map((row) => ({
            ...row,
            text: htmlToCountedText(row.text ?? row.title),
        })),
        ...responses,
    ];
    const revision = createHash("sha256")
        .update(
            JSON.stringify({
                target,
                authorId,
                participant,
                previous,
                rows,
                parents,
            }),
        )
        .digest("hex");
    const preview = {
        username: participant.username,
        revision,
        activeRestriction: previous?.restriction ?? undefined,
        contributions: rows.map((row) => ({
            contributionSlugId: row.contributionSlugId,
            conversationTitle: titles.get(row.conversationId) ?? "",
            text: row.text,
        })),
    };
    return {
        preview,
        parent,
        parents,
        authorId,
        projectWide,
        opinions,
        items,
        responses,
    };
}

export async function previewModeration({
    db,
    userId,
    target,
}: Viewer & { target: Target }) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) =>
            (await review({ tx, userId, target, write: false })).preview,
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

async function notify({ tx, userId }: { tx: Tx; userId: string }) {
    const [row] = await tx
        .insert(notificationTable)
        .values({
            slugId: generateRandomSlugId(),
            userId,
            notificationType: "participant_moderation",
        })
        .returning({ id: notificationTable.id });
    return row.id;
}

export async function applyModeration({
    db,
    userId,
    request,
    valkey,
}: Viewer & {
    request: z.infer<typeof dto.moderationDecision>;
    valkey: Valkey | undefined;
}) {
    const {
        conversationSlugId,
        contributionSlugId,
        scope,
        revision,
        decisionSlugId,
        reason,
        explanation,
        restriction,
        moveAll,
    } = request;
    const targets = await getPrimaryDatabase(db).transaction(async (tx) => {
        const result = await review({
            tx,
            userId,
            target: { conversationSlugId, contributionSlugId, scope },
            write: true,
        });
        const { parent, preview, authorId, projectWide } = result;
        if (
            preview.revision !== revision ||
            (restriction !== "none" && preview.activeRestriction)
        )
            throw httpErrors.conflict();
        const movedCount = moveAll ? preview.contributions.length : 0;
        if (
            (moveAll && !movedCount) ||
            (!moveAll && restriction === "none") ||
            (!projectWide &&
                parent.type === "gathering" &&
                restriction === "all")
        )
            throw httpErrors.badRequest();
        await tx.insert(decision).values({
            decisionSlugId,
            createdAt: sql`clock_timestamp()`,
            moderatorId: userId,
            userId: authorId,
            projectId: parent.projectId,
            conversationId: parent.id,
            projectWide,
            movedCount,
            reason,
            explanation,
            restriction: restriction === "none" ? null : restriction,
            notificationId:
                restriction === "none"
                    ? undefined
                    : await notify({ tx, userId: authorId }),
        });
        return moveAll
            ? await moveContributions({
                  ...result,
                  tx,
                  userId,
                  reason,
                  explanation,
              })
            : [];
    });
    await wakeRankingStatsRefreshes({ targets, valkey });
    return { confirmed: true };
}

export async function listRestrictions({
    db,
    userId,
    conversationSlugId,
}: Viewer & Context) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const parent = await scope({ tx, userId, conversationSlugId });
            const moderator = alias(account, "moderator");
            const rows = await tx
                .select({
                    restrictionSlugId: decision.decisionSlugId,
                    username: account.username,
                    moderator: moderator.username,
                    projectWide: decision.projectWide,
                    restriction: decision.restriction,
                    reason: decision.reason,
                    explanation: decision.explanation,
                    createdAt: decision.createdAt,
                })
                .from(decision)
                .innerJoin(
                    account,
                    and(
                        eq(account.id, decision.userId),
                        eq(account.isDeleted, false),
                    ),
                )
                .leftJoin(
                    moderator,
                    and(
                        eq(moderator.id, decision.moderatorId),
                        eq(moderator.isDeleted, false),
                    ),
                )
                .where(active(parent))
                .orderBy(desc(decision.createdAt));
            return {
                restrictions: rows.flatMap(
                    ({
                        projectWide,
                        restriction,
                        moderator,
                        createdAt,
                        ...row
                    }) =>
                        restriction
                            ? [
                                  {
                                      ...row,
                                      restriction,
                                      scope: projectWide
                                          ? "project"
                                          : "activity",
                                      moderator: moderator ?? undefined,
                                      createdAt: createdAt.toISOString(),
                                  },
                              ]
                            : [],
                ),
            } satisfies z.infer<typeof dto.participantRestrictions>;
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function liftRestriction({
    db,
    userId,
    request,
}: Viewer & { request: z.infer<typeof dto.moderationLift> }) {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const parent = await scope({ tx, userId, ...request });
        const row = (
            await tx
                .select({ userId: account.id })
                .from(decision)
                .innerJoin(account, eq(account.id, decision.userId))
                .where(
                    and(
                        active(parent),
                        eq(decision.decisionSlugId, request.restrictionSlugId),
                        eq(account.isDeleted, false),
                    ),
                )
                // Lock the account before the decision, as guest merges do.
                .for("no key update", { of: account })
        ).at(0);
        if (!row || row.userId === userId) throw httpErrors.conflict();
        const current = await scope({ tx, userId, ...request });
        const lifted = await tx
            .update(decision)
            .set({
                liftedBy: userId,
                liftedAt: sql`clock_timestamp()`,
                liftSlugId: request.decisionSlugId,
                liftNotificationId: await notify({ tx, userId: row.userId }),
            })
            .where(
                and(
                    active(current),
                    eq(decision.userId, row.userId),
                    eq(decision.decisionSlugId, request.restrictionSlugId),
                ),
            )
            .returning({ id: decision.decisionSlugId });
        if (!lifted.length) throw httpErrors.conflict();
        return { confirmed: true };
    });
}

export async function moderationOutcome({
    db,
    userId,
    conversationSlugId,
    decisionSlugId,
}: Viewer & z.infer<typeof dto.moderationReference>) {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const parent = await scope({ tx, userId, conversationSlugId });
        const receipts = await tx
            .select({ id: decision.decisionSlugId })
            .from(decision)
            .where(
                and(
                    applicable(parent),
                    or(
                        and(
                            eq(decision.moderatorId, userId),
                            eq(decision.decisionSlugId, decisionSlugId),
                        ),
                        and(
                            eq(decision.liftedBy, userId),
                            eq(decision.liftSlugId, decisionSlugId),
                        ),
                    ),
                ),
            );
        return { confirmed: receipts.length > 0 };
    });
}
