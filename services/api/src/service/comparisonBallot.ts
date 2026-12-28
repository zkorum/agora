import { createHash } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { and, eq, exists, inArray, isNull, lte, or } from "drizzle-orm";
import { currentRankingItemSourceCondition } from "@/shared-backend/opinionEligibility.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import {
    zodComparisonAnswer,
    zodUsername,
    type ComparisonAnswer,
    type RankingMode,
} from "@/shared/types/zod.js";
import { restoreComparisonEngine } from "@/shared/utils/comparisonEngine.js";
import { planComparisonEdit } from "@/shared/utils/comparisonRevision.js";
import {
    getComparisonCandidateSetSize,
    getComparisonProgressPercent,
} from "@/shared/utils/comparisonPresentation.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    comparisonAnswerTable,
    comparisonResponseTable,
    conversationLinkTable,
    conversationTable,
    emailTable,
    phoneTable,
    projectContentTable,
    projectTable,
    rankingItemContentTable,
    rankingItemTable,
    userTable,
    zkPassportTable,
} from "@/shared-backend/schema.js";
import { fetchCurrentConversationTypeConfig } from "./conversationTypeConfig.js";
import { computeGlobalUncertainty } from "./comparisonQueries.js";
import { generateCandidateSets } from "./comparisonRouting.js";
import { readableAnalysisConversationCondition } from "./closedAnalysisQueries.js";
import {
    currentPrioritizationItemsQuery,
    displayCurrentPrioritizationItems,
} from "./currentPrioritizationItems.js";
import type { RankingItemDisplayPreferences } from "./rankingItemDisplay.js";
import {
    directoryProject,
    type ExploreReader,
} from "./explore/directory.js";
import { readProjectCredits } from "./explore/organizations.js";

type Change = z.infer<typeof Dto.comparisonBallotChange>;
type Ballot = z.infer<typeof Dto.comparisonBallot>;
type Identity = Ballot["items"][number]["identity"];
type Credit = Extract<Identity, { kind: "seed" | "configured" }>["credit"];
type DisplayedItem = Awaited<
    ReturnType<typeof displayCurrentPrioritizationItems>
>[number];

async function seedCredit({
    reader,
    projectId,
}: {
    reader: ExploreReader;
    projectId: number;
}): Promise<Credit> {
    const credits = await readProjectCredits({
        reader,
        projectIds: [projectId],
        source: "explicit",
    });
    const owners = credits
        .get(projectId)
        ?.filter(({ role }) => role === "project_owner");
    // Public credit is not administrative ownership. Don't pick a facilitator
    // or arbitrarily nominate one of several credited organizations.
    if (owners?.length !== 1) return undefined;
    const [owner] = owners;
    return { displayName: owner.displayName, imageUrl: owner.imageUrl };
}

async function publishedUsernames({
    tx,
    items,
    conversationId,
}: {
    tx: PostgresTransaction;
    items: DisplayedItem[];
    conversationId: number;
}) {
    const submitted = items.flatMap((item) =>
        item.participantSubmitted && item.displayContent.status === "available"
            ? [item.slugId]
            : [],
    );
    const usernames = new Map<string, string>();
    if (!submitted.length) return usernames;
    // Guest accounts also have usernames. Don't retrospectively name a
    // guest's statement just because they registered later.
    function registeredWith(
        table: typeof phoneTable | typeof emailTable | typeof zkPassportTable,
    ) {
        return exists(
            tx
                .select({ userId: table.userId })
                .from(table)
                .where(
                    and(
                        eq(table.userId, userTable.id),
                        eq(table.isDeleted, false),
                        lte(table.createdAt, rankingItemTable.createdAt),
                    ),
                ),
        );
    }
    const rows = await tx
        .select({
            slugId: rankingItemTable.slugId,
            username: userTable.username,
        })
        .from(rankingItemTable)
        .innerJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
        .where(
            and(
                eq(rankingItemTable.conversationId, conversationId),
                inArray(rankingItemTable.slugId, submitted),
                eq(userTable.isDeleted, false),
                eq(userTable.isImported, false),
                isNull(userTable.authRestrictedAt),
                isNull(userTable.deletionRequestedAt),
                or(
                    registeredWith(phoneTable),
                    registeredWith(emailTable),
                    registeredWith(zkPassportTable),
                ),
            ),
        );
    for (const row of rows) {
        const username = zodUsername.safeParse(row.username);
        if (username.success) usernames.set(row.slugId, username.data);
    }
    return usernames;
}

function ballotIdentity({
    item,
    linked,
    credit,
    username,
    mine,
}: {
    item: DisplayedItem;
    linked: boolean;
    credit: Credit;
    username: string | undefined;
    mine: boolean;
}): Identity {
    if (item.displayContent.status !== "available") return { kind: "redacted" };
    // Always the published target root, not the source, draft or latest edit.
    const createdAt = item.createdAt.toISOString();
    if (item.originKind !== null) return { kind: "linked", createdAt };
    if (item.participantSubmitted) {
        return {
            kind: "submitted",
            createdAt,
            participant: username
                ? { username }
                : { label: mine ? "you" : "anonymous" },
        };
    }
    // Historical links may credit the activity without recording which
    // configured items were copied. Never infer individual origin by position.
    if (item.isSeed && !linked) return { kind: "seed", createdAt, credit };
    return { kind: "configured", createdAt };
}

export async function comparisonCatalog({
    tx,
    conversationSlugId,
    conversationId,
    userId,
    responseId,
    method,
}: {
    tx: PostgresTransaction;
    conversationSlugId: string;
    conversationId: number;
    userId: string | undefined;
    responseId: number | undefined;
    method: RankingMode;
}) {
    const roots = await tx
        .select({
            slugId: rankingItemTable.slugId,
            version: rankingItemTable.currentContentId,
            author: rankingItemTable.authorId,
            seed: rankingItemTable.isSeed,
        })
        .from(rankingItemTable)
        .leftJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
        .where(
            and(
                eq(rankingItemTable.conversationId, conversationId),
                currentRankingItemSourceCondition(),
                inArray(rankingItemTable.lifecycleStatus, [
                    "active",
                    "in_progress",
                ]),
            ),
        )
        .orderBy(rankingItemTable.position, rankingItemTable.id);
    // Include retired rows so that save -> cancel cannot revive an old revision.
    async function readRevision() {
        const rows =
            responseId === undefined
                ? []
                : await tx
                      .select({
                          id: comparisonAnswerTable.id,
                          active: isNull(comparisonAnswerTable.deletedAt),
                      })
                      .from(comparisonAnswerTable)
                      .where(
                          eq(
                              comparisonAnswerTable.comparisonResponseId,
                              responseId,
                          ),
                      )
                      .orderBy(comparisonAnswerTable.id);
        return createHash("sha256")
            .update(
                JSON.stringify([
                    conversationSlugId,
                    method,
                    roots.map(({ slugId, version }) => [slugId, version]),
                    rows,
                ]),
            )
            .digest("hex");
    }
    return {
        revision: await readRevision(),
        readRevision,
        items: roots.map((row) => row.slugId),
        mine: new Set(
            roots
                .filter(
                    (row) =>
                        userId !== undefined &&
                        row.author === userId &&
                        !row.seed,
                )
                .map((row) => row.slugId),
        ),
    };
}

export async function readComparisonBallot({
    db,
    request,
    userId,
    displayPreferences,
    baseImageServiceUrl,
    mediaOrigin,
}: {
    db: PostgresJsDatabase;
    request: z.infer<typeof Dto.comparisonBallotRead>;
    userId: string | undefined;
    displayPreferences: RankingItemDisplayPreferences;
    baseImageServiceUrl: string;
    mediaOrigin: string;
}): Promise<Ballot> {
    const { conversationSlugId, operationId, statementSourceVersion } = request;
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const publicProjects = tx
                .select({ id: projectTable.id })
                .from(projectTable)
                .innerJoin(
                    projectContentTable,
                    eq(projectContentTable.id, projectTable.currentContentId),
                )
                .where(directoryProject())
                .as("public_projects");
            const conversations = await tx
                .select({
                    id: conversationTable.id,
                    publicProjectId: publicProjects.id,
                    linkedSourceType: conversationLinkTable.sourceTypeAtPublish,
                })
                .from(conversationTable)
                .leftJoin(
                    publicProjects,
                    eq(publicProjects.id, conversationTable.projectId),
                )
                .leftJoin(
                    conversationLinkTable,
                    eq(
                        conversationLinkTable.targetConversationId,
                        conversationTable.id,
                    ),
                )
                .where(
                    and(
                        eq(conversationTable.slugId, conversationSlugId),
                        readableAnalysisConversationCondition(tx),
                    ),
                );
            const conversation = conversations.at(0);
            if (!conversation) throw httpErrors.notFound();
            const conversationId = conversation.id;
            const config = await fetchCurrentConversationTypeConfig({
                db: tx,
                conversationId,
            });
            if (
                config.conversationType !== "prioritizing" ||
                config.prioritizationType !== "comparisons"
            )
                throw httpErrors.conflict();
            const method = config.comparisonMethod;
            const responses =
                userId === undefined
                    ? []
                    : await tx
                          .select({
                              id: comparisonResponseTable.id,
                              comparisons: comparisonResponseTable.comparisons,
                          })
                          .from(comparisonResponseTable)
                          .where(
                              and(
                                  eq(
                                      comparisonResponseTable.conversationId,
                                      conversationId,
                                  ),
                                  eq(
                                      comparisonResponseTable.participantId,
                                      userId,
                                  ),
                              ),
                          );
            const response = responses.at(0);
            const comparisons = z
                .array(zodComparisonAnswer)
                .parse(response?.comparisons ?? []);
            const view = await comparisonCatalog({
                tx,
                conversationSlugId,
                conversationId,
                userId,
                responseId: response?.id,
                method,
            });
            const { items } = view;
            const rows = await currentPrioritizationItemsQuery({
                db: tx,
                conversationId,
                lifecycleFilter: "active",
            }).orderBy(rankingItemTable.position, rankingItemTable.id);
            const displayed = await displayCurrentPrioritizationItems({
                db: tx,
                rows,
                conversationSlugId,
                displayPreferences,
            });
            const linked = conversation.linkedSourceType !== null;
            const credit =
                !linked &&
                conversation.publicProjectId !== null &&
                displayed.some((item) => item.isSeed)
                    ? await seedCredit({
                          reader: {
                              db: tx,
                              displayLanguage:
                                  displayPreferences.displayLanguage,
                              baseImageServiceUrl,
                              mediaOrigin,
                          },
                          projectId: conversation.publicProjectId,
                      })
                    : undefined;
            const usernames = await publishedUsernames({
                tx,
                items: displayed,
                conversationId,
            });
            const active = new Set(items);
            const history = comparisons.flatMap((answer, position) =>
                active.has(answer.best) && active.has(answer.worst)
                    ? [
                          {
                              position,
                              answer: {
                                  ...answer,
                                  set: answer.set.filter((id) =>
                                      active.has(id),
                                  ),
                              },
                          },
                      ]
                    : [],
            );
            const engine = restoreComparisonEngine({ items, comparisons });
            const uncertainty = await computeGlobalUncertainty({
                db: tx,
                conversationId,
                items,
            });
            const offers = generateCandidateSets({
                items,
                userComparisons: comparisons,
                globalUncertainty: uncertainty,
                bufferSize: 1,
                candidateSetSize: getComparisonCandidateSetSize(method),
            });
            const [receipt] =
                operationId && response
                    ? await tx
                          .select({ id: comparisonAnswerTable.id })
                          .from(comparisonAnswerTable)
                          .where(
                              and(
                                  eq(
                                      comparisonAnswerTable.comparisonResponseId,
                                      response.id,
                                  ),
                                  or(
                                      eq(
                                          comparisonAnswerTable.createdByOperationId,
                                          operationId,
                                      ),
                                      eq(
                                          comparisonAnswerTable.cancelledByOperationId,
                                          operationId,
                                      ),
                                  ),
                              ),
                          )
                          .limit(1)
                    : [];
            const [statement] =
                statementSourceVersion && userId
                    ? await tx
                          .select({ id: rankingItemContentTable.id })
                          .from(rankingItemContentTable)
                          .innerJoin(
                              rankingItemTable,
                              eq(
                                  rankingItemTable.id,
                                  rankingItemContentTable.rankingItemId,
                              ),
                          )
                          .where(
                              and(
                                  eq(
                                      rankingItemContentTable.publicId,
                                      statementSourceVersion,
                                  ),
                                  eq(rankingItemTable.authorId, userId),
                                  eq(
                                      rankingItemTable.conversationId,
                                      conversationId,
                                  ),
                              ),
                          )
                          .limit(1)
                    : [];
            return {
                linkedGathering: conversation.linkedSourceType === "gathering",
                revision: view.revision,
                items: displayed.map((item) => {
                    const mine =
                        item.participantSubmitted && view.mine.has(item.slugId);
                    return {
                        slugId: item.slugId,
                        displayContent: item.displayContent,
                        mine,
                        identity: ballotIdentity({
                            item,
                            linked,
                            mine,
                            credit,
                            username: usernames.get(item.slugId),
                        }),
                    };
                }),
                comparisonMethod: method,
                history,
                answerCount: comparisons.length,
                next: offers.at(0) ?? [],
                ranking: items.length >= 2 ? (engine.result ?? null) : null,
                progress:
                    items.length >= 2
                        ? getComparisonProgressPercent(engine)
                        : 0,
                operationConfirmed: !!receipt,
                statementConfirmed: !!statement,
            };
        },
        { isolationLevel: "repeatable read" },
    );
}

export function applyComparisonChange({
    items,
    request,
    previous,
}: {
    items: string[];
    request: Change;
    previous: ComparisonAnswer[];
}) {
    const { position, answer, comparisonMethod: method } = request;
    const old = previous.at(position);
    if (position > previous.length || (!old && !answer))
        throw httpErrors.conflict();
    if (answer) {
        const prior = old?.set.filter((id) => items.includes(id));
        if (
            answer.set.length > getComparisonCandidateSetSize(method) ||
            (old &&
                (JSON.stringify(prior) !== JSON.stringify(answer.set) ||
                    (answer.best === old.best &&
                        answer.worst === old.worst))) ||
            answer.set.some((id) => !items.includes(id))
        )
            throw httpErrors.conflict();
    }
    const plan = planComparisonEdit({
        items,
        history: previous.map((answer, position) => ({ answer, position })),
        position,
        answer,
    });
    if (plan.discardedPositions.length !== request.discardCount)
        throw httpErrors.conflict();
    const removed = new Set(plan.discardedPositions);
    const comparisons = previous.filter(
        (_, index) => index !== position && !removed.has(index),
    );
    const engine = restoreComparisonEngine({ items, comparisons });
    if (answer) {
        if (
            !old &&
            answer.set.some((first, i) =>
                answer.set
                    .slice(i + 1)
                    .some(
                        (second) => !engine.isPairUnordered({ first, second }),
                    ),
            )
        )
            throw httpErrors.conflict();
        engine.recordAnswer(answer);
        comparisons.splice(plan.position, 0, answer);
    }
    return {
        operation: {
            operationId: request.operationId,
            position: plan.position,
            removedPositions: answer ? plan.discardedPositions : [position],
            cancel: answer === null,
        },
        comparisons,
        ranking: engine.result ?? null,
        isComplete: engine.complete,
    };
}
