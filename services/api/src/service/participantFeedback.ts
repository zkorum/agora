import { httpErrors } from "@fastify/sensible";
import {
    and,
    count,
    desc,
    eq,
    inArray,
    isNull,
    lt,
    or,
    sql,
} from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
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
    comparisonItemModerationTable as itemDecision,
    conversationTable,
    gatheringAnswerTable,
    gatheringFieldTable,
    gatheringModerationTable as responseDecision,
    gatheringResponseContentTable as responseContent,
    gatheringResponseSubmissionTable,
    gatheringResponseTable as response,
    opinionModerationTable as move,
    opinionSubmissionTable,
    opinionTable as opinion,
    prioritizationItemSubmissionTable,
    projectContentTable,
    projectTable,
    rankingItemContentTable as itemContent,
    rankingItemTable as item,
    userTable,
} from "@/shared-backend/schema.js";
import {
    activeProjectContent,
    publishedConversation,
} from "./participantConversationAccess.js";
import { fetchOpinionsByOpinionSlugIdList } from "./comment.js";
import { pageSize, submissionReceipts } from "./contributionSubmissions.js";
import {
    gatheringPublicCollectionVisible,
    lockGatheringConversation,
} from "./gatheringAccess.js";
import { gatheringResponseEligibility } from "./gatheringEligibility.js";
import { readSpokenLanguages } from "./language.js";

type Request = z.infer<typeof Dto.participantFeedbackRequest>;
type Page = z.infer<typeof Dto.participantFeedbackResponse>;
type Card = Page["items"][number];

interface FeedbackScope {
    tx: PostgresTransaction;
    conversationId: number;
    owner: string | undefined;
}

function opinionRows({ tx, conversationId, owner }: FeedbackScope) {
    return tx
        .select({
            slug: opinion.slugId,
            pending: sql<boolean>`false`.as("pending"),
            at: sql`coalesce(${move.updatedAt}, ${opinion.createdAt})`
                .mapWith(opinion.createdAt)
                .as("at"),
        })
        .from(opinion)
        .leftJoin(userTable, eq(userTable.id, opinion.authorId))
        .leftJoin(
            move,
            and(eq(move.opinionId, opinion.id), isNull(move.deletedAt)),
        )
        .where(
            and(
                eq(opinion.conversationId, conversationId),
                currentOpinionSourceCondition(),
                owner
                    ? and(
                          eq(opinion.authorId, owner),
                          or(
                              isNull(move.id),
                              eq(move.moderationAction, "move"),
                          ),
                      )
                    : eq(move.moderationAction, "move"),
            ),
        );
}

function itemRows({ tx, conversationId, owner }: FeedbackScope) {
    const last = tx
        .select({ at: itemDecision.createdAt })
        .from(itemDecision)
        .where(eq(itemDecision.rankingItemId, item.id))
        .orderBy(desc(itemDecision.id))
        .limit(1)
        .as("last");
    return tx
        .select({
            slug: item.slugId,
            pending: sql<boolean>`false`.as("pending"),
            at: sql`coalesce(${last.at}, ${item.createdAt})`
                .mapWith(item.createdAt)
                .as("at"),
        })
        .from(item)
        .leftJoin(userTable, eq(userTable.id, item.authorId))
        .leftJoinLateral(last, eq(item.moderation, "move"))
        .where(
            and(
                eq(item.conversationId, conversationId),
                readableRankingItemSourceCondition(),
                owner
                    ? and(
                          eq(item.authorId, owner),
                          or(
                              isNull(item.moderation),
                              eq(item.moderation, "move"),
                          ),
                      )
                    : eq(item.moderation, "move"),
            ),
        );
}

function responseRows({ tx, conversationId }: FeedbackScope) {
    const last = tx
        .select({ at: responseDecision.createdAt })
        .from(responseDecision)
        .where(eq(responseDecision.responseId, response.id))
        .orderBy(desc(responseDecision.id))
        .limit(1)
        .as("last");
    return tx
        .select({
            slug: response.slugId,
            pending: sql<boolean>`false`.as("pending"),
            at: sql`${last.at}`.mapWith(responseDecision.createdAt).as("at"),
        })
        .from(response)
        .innerJoinLateral(last, eq(response.moderation, "move"))
        .where(
            and(
                eq(response.conversationId, conversationId),
                gatheringResponseEligibility(tx),
            ),
        );
}

async function movedResponses({
    tx,
    slugs,
    cards,
}: {
    tx: PostgresTransaction;
    slugs: string[];
    cards: Map<string, Card>;
}) {
    const last = tx
        .select({ reason: responseDecision.reason })
        .from(responseDecision)
        .where(eq(responseDecision.responseId, response.id))
        .orderBy(desc(responseDecision.id))
        .limit(1)
        .as("last");
    const answers = await tx
        .select({
            slug: response.slugId,
            sourceVersion: responseContent.publicId,
            reason: last.reason,
            fieldId: gatheringAnswerTable.fieldId,
            value: gatheringAnswerTable.value,
        })
        .from(response)
        .innerJoinLateral(last, eq(response.moderation, "move"))
        .innerJoin(
            responseContent,
            eq(responseContent.id, response.currentContentId),
        )
        .innerJoin(
            gatheringAnswerTable,
            eq(gatheringAnswerTable.contentId, responseContent.id),
        )
        .innerJoin(
            gatheringFieldTable,
            eq(gatheringFieldTable.id, gatheringAnswerTable.fieldId),
        )
        .where(inArray(response.slugId, slugs))
        .orderBy(gatheringFieldTable.position);
    for (const { slug, sourceVersion, reason, fieldId, value } of answers) {
        const card = cards.get(slug);
        if (card?.kind === "gatheringResponse")
            card.answers.push({ fieldId, value });
        else
            cards.set(slug, {
                kind: "gatheringResponse",
                responseSlugId: slug,
                sourceVersion,
                reason,
                answers: [{ fieldId, value }],
            });
    }
}

// Page both sources in a single snapshot. Approved submissions are represented
// by their live target, never by a second (possibly superseded) receipt.
export async function readParticipantFeedback({
    db,
    userId,
    request,
    displayLanguage,
}: {
    db: PostgresJsDatabase;
    userId: string | undefined;
    request: Request;
    displayLanguage: SupportedDisplayLanguageCodes;
}): Promise<Page> {
    const { conversationSlugId, view, before } = request;
    if (view === "mine" && !userId) throw httpErrors.unauthorized();
    const owner = view === "mine" ? userId : undefined;
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const activities = await tx
                .select({
                    id: conversationTable.id,
                    method: conversationTable.conversationType,
                    prioritization: conversationTable.prioritizationType,
                })
                .from(conversationTable)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, conversationTable.projectId),
                )
                .innerJoin(projectContentTable, activeProjectContent)
                .where(
                    and(
                        eq(conversationTable.slugId, conversationSlugId),
                        publishedConversation,
                    ),
                );
            const activity = activities.at(0);
            if (!activity) throw httpErrors.notFound();
            const { id, method } = activity;
            if (method === "gathering") {
                const gathering = await lockGatheringConversation({
                    tx,
                    conversationSlugId,
                    accessMode: "snapshot",
                });
                if (owner || !gatheringPublicCollectionVisible(gathering))
                    throw httpErrors.forbidden();
            } else if (
                method !== "polis" &&
                activity.prioritization !== "comparisons"
            )
                throw httpErrors.notFound();

            const table =
                method === "polis"
                    ? opinionSubmissionTable
                    : method === "gathering"
                      ? gatheringResponseSubmissionTable
                      : prioritizationItemSubmissionTable;
            const submissions = tx
                .select({
                    slug: table.slugId,
                    pending: sql<boolean>`${eq(table.status, "pending")}`.as(
                        "pending",
                    ),
                    at: sql`${table.updatedAt}`
                        .mapWith(table.updatedAt)
                        .as("at"),
                })
                .from(table)
                .innerJoin(userTable, eq(userTable.id, table.authorId))
                .where(
                    and(
                        eq(table.conversationId, id),
                        eq(userTable.isDeleted, false),
                        isNull(userTable.authRestrictedAt),
                        owner
                            ? and(
                                  eq(table.authorId, owner),
                                  inArray(table.status, [
                                      "pending",
                                      "rejected",
                                  ]),
                              )
                            : eq(table.status, "rejected"),
                    ),
                );
            const scope = { tx, conversationId: id, owner };
            const published =
                method === "polis"
                    ? opinionRows(scope)
                    : method === "gathering"
                      ? responseRows(scope)
                      : itemRows(scope);
            const feed = unionAll(submissions, published).as("feedback");
            if (view === "counts") {
                const [total] = await tx
                    .select({ history: count() })
                    .from(feed);
                const own = userId
                    ? await tx
                          .select({ status: table.status, total: count() })
                          .from(table)
                          .where(
                              and(
                                  eq(table.conversationId, id),
                                  eq(table.authorId, userId),
                                  inArray(table.status, [
                                      "pending",
                                      "rejected",
                                  ]),
                              ),
                          )
                          .groupBy(table.status)
                    : [];
                return {
                    items: [],
                    counts: {
                        history: total.history,
                        pending:
                            own.find((row) => row.status === "pending")
                                ?.total ?? 0,
                        rejected:
                            own.find((row) => row.status === "rejected")
                                ?.total ?? 0,
                    },
                };
            }
            // The union's timestamp alias has no column encoder for Date parameters.
            const at = before ? sql`${before.at}::timestamp` : undefined;
            const rows = await tx
                .select()
                .from(feed)
                .where(
                    before && at
                        ? or(
                              lt(feed.pending, before.pending),
                              and(
                                  eq(feed.pending, before.pending),
                                  or(
                                      lt(feed.at, at),
                                      and(
                                          eq(feed.at, at),
                                          lt(feed.slug, before.slugId),
                                      ),
                                  ),
                              ),
                          )
                        : undefined,
                )
                .orderBy(desc(feed.pending), desc(feed.at), desc(feed.slug))
                .limit(pageSize + 1);
            const more = rows.length > pageSize;
            if (more) rows.pop();
            const last = rows.at(-1);
            const cards = new Map<string, Card>();
            const slugs = rows.map((row) => row.slug);
            const receipts = await submissionReceipts({
                tx,
                table,
                rows: await tx
                    .select({
                        id: table.id,
                        submissionSlugId: table.slugId,
                        revision: table.revision,
                        status: table.status,
                        rejectionReason: table.rejectionReason,
                        ...("content" in table
                            ? { content: table.content }
                            : {}),
                    })
                    .from(table)
                    .where(
                        and(
                            eq(table.conversationId, id),
                            inArray(table.slugId, slugs),
                            owner
                                ? eq(table.authorId, owner)
                                : eq(table.status, "rejected"),
                        ),
                    ),
            });
            for (const receipt of receipts)
                cards.set(receipt.submissionSlugId, {
                    kind: "submission",
                    receipt,
                });
            const targets = slugs.filter((slug) => !cards.has(slug));
            if (targets.length && method === "polis") {
                const spoken = userId
                    ? await readSpokenLanguages({ db: tx, userId })
                    : [];
                const opinions = await fetchOpinionsByOpinionSlugIdList({
                    db: tx,
                    audience: "participant",
                    opinionSlugIdList: targets,
                    displayContentViewerPreferences: {
                        displayLanguage,
                        spokenLanguages: spoken.length
                            ? spoken
                            : [displayLanguage],
                        viewerUserId: userId,
                    },
                });
                for (const value of opinions)
                    cards.set(value.opinionSlugId, {
                        kind: "opinion",
                        opinion: value,
                    });
            } else if (targets.length && method === "gathering") {
                await movedResponses({ tx, slugs: targets, cards });
            } else if (targets.length) {
                const decision = tx
                    .select({ reason: itemDecision.reason })
                    .from(itemDecision)
                    .where(eq(itemDecision.rankingItemId, item.id))
                    .orderBy(desc(itemDecision.id))
                    .limit(1)
                    .as("decision");
                const items = await tx
                    .select({
                        itemSlugId: item.slugId,
                        authorId: item.authorId,
                        isSeed: item.isSeed,
                        sourceVersion: itemContent.publicId,
                        content: itemContent.content,
                        reason: decision.reason,
                    })
                    .from(item)
                    .innerJoin(
                        itemContent,
                        eq(itemContent.id, item.currentContentId),
                    )
                    .leftJoinLateral(decision, eq(item.moderation, "move"))
                    .where(inArray(item.slugId, targets));
                for (const { authorId, isSeed, ...value } of items)
                    cards.set(value.itemSlugId, {
                        kind: "prioritizationItem",
                        canDelete:
                            !isSeed &&
                            userId !== undefined &&
                            authorId === userId,
                        ...value,
                        content: requireRankingItemDocument(value.content),
                    });
            }
            return {
                items: slugs.flatMap((slug) => cards.get(slug) ?? []),
                next:
                    more && last
                        ? {
                              pending: last.pending,
                              at: last.at.toISOString(),
                              slugId: last.slug,
                          }
                        : undefined,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}
