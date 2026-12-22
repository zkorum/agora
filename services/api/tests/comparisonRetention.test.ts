import { randomUUID } from "node:crypto";
import { seedProjectSurvey } from "./fixtures/projectSurvey.js";
import { publishProjectQuestions } from "../src/service/survey/definition.js";
import { readFile } from "node:fs/promises";
import { pushTestSchema } from "./pushTestSchema.js";
import { and, eq, getTableName, is, sql } from "drizzle-orm";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { PgTable, withReplicas } from "drizzle-orm/pg-core";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Pool } from "pg";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../src/shared-backend/schema.js";
import { purgingAccount } from "./fixtures/purgingAccount.js";
import { createTestPostgres } from "./testPostgres.js";
import { mergeGuestIntoVerifiedUser } from "../src/service/merge.js";
import { lockAccountConversations } from "../src/shared-backend/accountContributions.js";
import { retireComparisonAccountInputs } from "../src/shared-backend/comparisonAccountLifecycle.js";
import { findAccountParticipationSource } from "../src/shared-backend/accountParticipationSources.js";
import { unlinkAccountRetainedContributions } from "../src/shared-backend/deletionIdentity.js";
import { finalizeCurrentRankingConversation } from "../src/service/conversationFinalization.js";
import {
    fetchRankingStatsCheckpoints,
    getComparisonResults,
    readComparisonReport,
} from "../src/service/comparison.js";
import { manageComparisonResultsVisibility } from "../src/service/communityResultsVisibility.js";
import { readActivitySurveyReport } from "../src/service/activitySurveyReport.js";
import { saveProjectSurveyInTransaction } from "../src/service/projectSurvey.js";
import { loadWalkthrough } from "../src/service/surveyParticipation.js";
import { planSurveyAnswer } from "../src/service/survey/saveAnswer.js";
import {
    lockProjectSurveyActivities,
    refreshProjectSurveyAnalysis,
} from "../src/service/projectSurveyAnalysis.js";
import {
    saveParticipantProjectAnswer,
    withdrawProjectSurveyResponse,
} from "../src/service/participantProjectSurvey.js";
import { projectSurveySchema } from "../src/shared/projectSurvey.js";
import { setClosedAnalysisInputMode } from "../src/service/closedAnalysisSelection.js";
import {
    listManagedComparisonItems,
    moderateRankingItem,
    readRankingItemModerationHistory,
} from "../src/service/rankingItemModeration.js";
import {
    getClosedVoteWithdrawalStatus,
    readClosedVoteWithdrawalOutcome,
    withdrawClosedVotes,
} from "../src/service/closedVoteWithdrawal.js";
import { comparisonCatalog } from "../src/service/comparisonBallot.js";
import { resolveRetainedComparisonBaseline } from "../src/shared-backend/comparisonRetention.js";
import type { RankingItemDisplayPreferences } from "../src/service/rankingItemDisplay.js";

function first<T>(rows: T[]): T {
    const row = rows.at(0);
    if (row === undefined)
        throw new Error("Missing comparison retention fixture");
    return row;
}

describe("result-owned comparison evidence and account-source retirement", () => {
    const pg = createTestPostgres("comparison_retention");
    let client: postgres.Sql;
    let db: PostgresJsDatabase;
    beforeAll(async () => {
        const { client: sqlClient, connection } = await pg.start({
            onnotice: () => undefined,
        });
        client = sqlClient;
        db = drizzle({ client });
        const pool = new Pool(connection);
        try {
            await pushTestSchema(drizzlePg({ client: pool }));
        } finally {
            await pool.end();
        }
        for (const migration of [
            "../scripts/prepare-comparison-retention-contract.sql",
            "../scripts/prepare-polis-retention-contract.sql",
            "../scripts/prepare-retained-participant-eligibility-contract.sql",
        ]) {
            await db.transaction(async (tx) => {
                await tx.execute(
                    sql.raw(
                        await readFile(
                            new URL(migration, import.meta.url),
                            "utf8",
                        ),
                    ),
                );
            });
        }
    }, 120_000);
    beforeEach(async () => {
        const tables = Object.values(schema)
            .filter((value) => is(value, PgTable))
            .map((table) => `"${getTableName(table)}"`);
        // TRUNCATE resets only this fresh disposable schema, not application data.
        await client.unsafe(
            `TRUNCATE ${tables.join(", ")} RESTART IDENTITY CASCADE`,
        );
    });
    afterAll(pg.stop);

    const displayPreferences = {
        displayLanguage: "en",
        targetLanguage: "en",
        spokenLanguages: ["en"],
        translationAllowed: false,
    } satisfies RankingItemDisplayPreferences;

    async function seed({
        method,
        withBaseline = true,
        withParticipant = true,
    }: {
        method: "bws" | "pairwise";
        withBaseline?: boolean;
        withParticipant?: boolean;
    }) {
        const userId = randomUUID();
        await db
            .insert(schema.userTable)
            .values({ id: userId, username: "voter" });
        const project = first(
            await db
                .insert(schema.projectTable)
                .values({
                    slug: "retention",
                    title: "Retention",
                    directoryVisibility: "listed",
                })
                .returning(),
        );
        const config = first(
            await db
                .insert(schema.rankingConversationConfigTable)
                .values({ rankingMode: method })
                .returning(),
        );
        const conversation = first(
            await db
                .insert(schema.conversationTable)
                .values({
                    slugId: "retain01",
                    projectId: project.id,
                    rankingConfigId: config.id,
                    conversationType: "prioritizing",
                    prioritizationType: "comparisons",
                })
                .returning(),
        );
        const content = first(
            await db
                .insert(schema.conversationContentTable)
                .values({ conversationId: conversation.id, title: "Retention" })
                .returning(),
        );
        await db
            .update(schema.conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(schema.conversationTable.id, conversation.id));
        const slugs =
            method === "bws"
                ? ["retain01", "retain02", "retain03", "retain04"]
                : ["retain01", "retain02"];
        const best = first(slugs);
        const worst = first(slugs.slice(-1));
        const history = [{ best, worst, set: slugs }];
        const response = first(
            await db
                .insert(schema.comparisonResponseTable)
                .values({
                    participantId: userId,
                    conversationId: conversation.id,
                    comparisons: history,
                    ranking: slugs,
                    isComplete: true,
                })
                .returning(),
        );
        await db.insert(schema.comparisonAnswerTable).values({
            comparisonResponseId: response.id,
            position: 0,
            bestSlugId: best,
            worstSlugId: worst,
            candidateSet: slugs,
        });
        await db.insert(schema.comparisonUserEntityScoreTable).values({
            comparisonResponseId: response.id,
            entitySlugId: best,
            score: 1,
            displayScore: 0.7,
            uncertaintyLeft: 0.1,
            uncertaintyRight: 0.1,
        });
        if (withParticipant)
            await db
                .insert(schema.conversationParticipantTable)
                .values({ userId, conversationId: conversation.id });
        const score = first(
            await db
                .insert(schema.rankingScoreTable)
                .values({
                    conversationId: conversation.id,
                    scores: [{ entityId: best, score: 1 }],
                    participantCounts: { [best]: 1 },
                    pipelineConfig: {},
                    computedAt: new Date(),
                })
                .returning(),
        );
        await db
            .update(schema.rankingConversationConfigTable)
            .set({ currentRankingScoreId: score.id })
            .where(eq(schema.rankingConversationConfigTable.id, config.id));
        const publication = {
            surveyCaptured: true,
            conversationId: conversation.id,
            rankingScoreId: score.id,
            itemCount: slugs.length,
            totalItemCount: slugs.length,
            voteCount: 1,
            totalVoteCount: 1,
            participantCount: 1,
            totalParticipantCount: 1,
            scoringInputRevision: 0,
            isClosed: true,
        };
        const snapshot = first(
            await db
                .insert(schema.rankingConversationStatsSnapshotTable)
                .values(publication)
                .returning(),
        );
        await db.insert(schema.rankingConversationStatsCheckpointTable).values({
            conversationId: conversation.id,
            statsSnapshotId: snapshot.id,
            reason: "conversation_closed",
        });
        const input = await db.transaction(async (tx) => {
            const draft = first(
                await tx
                    .insert(schema.rankingInputSnapshotTable)
                    .values({
                        conversationId: conversation.id,
                        comparisonMethod: method,
                        scoringInputRevision: 0,
                        algorithmVersion: 1,
                        solidagoVersion: "0.5.0",
                        pipelineConfig: {
                            preference_learning: "JointMaxDiffLearning",
                            choice_scale: 0.5,
                            trust: "equal",
                            trust_score: 1,
                        },
                        participantCount: 1,
                        itemCount: slugs.length,
                        answerCount: 1,
                    })
                    .returning(),
            );
            await tx
                .insert(schema.rankingInputParticipantTable)
                .values({ inputSnapshotId: draft.id, participantIndex: 0 });
            await tx
                .insert(schema.rankingInputParticipantEligibilityTable)
                .values({
                    inputSnapshotId: draft.id,
                    participantIndex: 0,
                    userId,
                });
            await tx.insert(schema.rankingInputItemTable).values(
                slugs.map((itemSlugId, position) => ({
                    inputSnapshotId: draft.id,
                    itemSlugId,
                    position,
                })),
            );
            await tx.insert(schema.rankingInputAnswerTable).values({
                inputSnapshotId: draft.id,
                participantIndex: 0,
                position: 0,
                bestSlugId: best,
                worstSlugId: worst,
                candidateSet: slugs,
                effectiveCandidateSet: slugs,
            });
            await tx
                .update(schema.rankingInputSnapshotTable)
                .set({ sealedAt: new Date() })
                .where(eq(schema.rankingInputSnapshotTable.id, draft.id));
            if (withBaseline)
                await tx.insert(schema.comparisonInputBaselineTable).values({
                    inputSnapshotId: draft.id,
                    baselineInputSnapshotId: draft.id,
                    conversationId: conversation.id,
                });
            return first(
                await tx
                    .update(schema.rankingInputSnapshotTable)
                    .set({ statsSnapshotId: snapshot.id })
                    .where(eq(schema.rankingInputSnapshotTable.id, draft.id))
                    .returning(),
            );
        });
        async function prepareClose(revision = 1) {
            await db
                .update(schema.rankingConversationConfigTable)
                .set({
                    scoringInputRevision: revision,
                    processedScoringInputRevision: revision - 1,
                })
                .where(eq(schema.rankingConversationConfigTable.id, config.id));
            await db
                .update(schema.conversationTable)
                .set({
                    isClosed: true,
                    closingTargetRevision: revision,
                    closedFinalizedAt: null,
                })
                .where(eq(schema.conversationTable.id, conversation.id));
        }
        return {
            userId,
            configId: config.id,
            conversation,
            content,
            response,
            score,
            publication,
            snapshot,
            input,
            slugs,
            prepareClose,
            finalize: () =>
                db.transaction((tx) =>
                    finalizeCurrentRankingConversation({
                        db: tx,
                        conversationId: conversation.id,
                    }),
                ),
        };
    }
    async function evidence() {
        return {
            roots: await db.select().from(schema.rankingInputSnapshotTable),
            baselines: await db
                .select()
                .from(schema.comparisonInputBaselineTable),
            participants: await db
                .select()
                .from(schema.rankingInputParticipantTable),
            items: await db.select().from(schema.rankingInputItemTable),
            answers: await db.select().from(schema.rankingInputAnswerTable),
            scores: await db.select().from(schema.rankingScoreTable),
            snapshots: await db
                .select()
                .from(schema.rankingConversationStatsSnapshotTable),
            checkpoints: await db
                .select()
                .from(schema.rankingConversationStatsCheckpointTable),
        };
    }

    it.each(["pairwise", "bws"] as const)(
        "keeps %s checkpoint counts separate from the current report",
        async (method) => {
            const { conversation, snapshot } = await seed({ method });
            const scope = {
                db,
                conversationSlugId: conversation.slugId,
                audience: { kind: "participant" } as const,
                displayPreferences,
            };
            const firstReport = await readComparisonReport(scope);
            if (firstReport.kind !== "report")
                throw new Error("Missing report");
            expect(firstReport.hasSurvey).toBeFalsy();
            await db
                .insert(schema.surveyConfigTable)
                .values({ conversationId: conversation.id });
            const { checkpointSlugId } = first(firstReport.checkpoints);
            await db
                .insert(schema.rankingConversationStatsSnapshotTable)
                .values({
                    conversationId: conversation.id,
                    itemCount: snapshot.itemCount,
                    totalItemCount: snapshot.itemCount,
                    voteCount: 3,
                    totalVoteCount: 3,
                    participantCount: 2,
                    totalParticipantCount: 2,
                    scoringInputRevision: 1,
                    isClosed: false,
                });
            expect(await readComparisonReport(scope)).toMatchObject({
                kind: "report",
                hasSurvey: true,
                method,
                frame: { counts: { comparisonCount: 3, participantCount: 2 } },
            });
            expect(
                await readComparisonReport({ ...scope, checkpointSlugId }),
            ).toMatchObject({
                kind: "report",
                frame: {
                    checkpointSlugId,
                    counts: { comparisonCount: 1, participantCount: 1 },
                },
            });
            await db
                .update(schema.conversationTable)
                .set({ communityResultsVisibility: "while_closed" })
                .where(eq(schema.conversationTable.id, conversation.id));
            expect(
                await readComparisonReport({ ...scope, checkpointSlugId }),
            ).toEqual({
                kind: "restricted",
                hasSurvey: true,
                reason: "while_closed",
            });
        },
    );

    it.each(["bws", "pairwise"] as const)(
        "keeps the previous %s close historical while a new close is pending",
        async (method) => {
            const f = await seed({ method });
            const read = {
                db,
                conversationSlugId: f.conversation.slugId,
                audience: { kind: "participant" } as const,
                displayPreferences,
            };
            await f.prepareClose();
            expect(await f.finalize()).toBe(true);
            const closed = await readComparisonReport(read);
            if (closed.kind !== "report") throw new Error("Missing report");
            const checkpointSlugId =
                closed.checkpoints.at(-1)?.checkpointSlugId;
            expect(closed.frame?.servedInputMode).toBe("closing");
            await db
                .update(schema.conversationTable)
                .set({
                    isClosed: false,
                    closedFinalizedAt: null,
                    closingTargetRevision: null,
                    voteBufferEpoch: randomUUID(),
                })
                .where(eq(schema.conversationTable.id, f.conversation.id));
            await f.prepareClose(3);
            expect(await f.finalize()).toBe(false);
            expect(await readComparisonReport(read)).toEqual({
                kind: "report",
                method,
                isClosed: true,
                checkpoints: closed.checkpoints,
            });
            expect(
                await readComparisonReport({ ...read, checkpointSlugId }),
            ).toMatchObject({
                frame: { ...closed.frame, checkpointSlugId },
            });
        },
    );

    it("keeps a legacy finalized comparison frozen at its backfilled revision", async () => {
        const { conversation, publication, snapshot } = await seed({
            method: "bws",
        });
        await db
            .update(schema.conversationTable)
            .set({
                isClosed: true,
                closedFinalizedAt: snapshot.createdAt,
                closingTargetRevision: snapshot.scoringInputRevision,
            })
            .where(eq(schema.conversationTable.id, conversation.id));
        expect(
            await db.transaction(async (tx) => {
                const targets = await lockProjectSurveyActivities({
                    db: tx,
                    projectId: conversation.projectId,
                });
                return await refreshProjectSurveyAnalysis(targets);
            }),
        ).toEqual({ mapping: [], comparisons: [] });
        await db.insert(schema.rankingConversationStatsSnapshotTable).values({
            ...publication,
            scoringInputRevision: 1,
            voteCount: 2,
            totalVoteCount: 2,
        });
        expect(
            await readComparisonReport({
                db,
                conversationSlugId: conversation.slugId,
                audience: { kind: "participant" },
                displayPreferences,
            }),
        ).toMatchObject({
            kind: "report",
            isClosed: true,
            frame: { counts: { comparisonCount: 1 } },
        });
    });

    it.each(["bws", "pairwise"] as const)(
        "invalidates %s Live inputs on project survey changes without moving Closing",
        async (method) => {
            // Comparison responses bind the global user directly, even when
            // there is no corresponding conversation_participant row.
            const f = await seed({ method, withParticipant: false });
            const projectId = f.conversation.projectId;
            await f.prepareClose();
            expect(await f.finalize()).toBe(true);
            const close = first(
                await db.select().from(schema.conversationAnalysisCloseTable),
            );
            const survey = projectSurveySchema.parse({
                questions: [
                    {
                        id: randomUUID(),
                        prompt: "Do you live here?",
                        required: true,
                        multiple: false,
                        options: ["Yes", "No"].map((label) => ({
                            id: randomUUID(),
                            label,
                        })),
                    },
                ],
            });
            await db.transaction((tx) =>
                saveProjectSurveyInTransaction({
                    db: tx,
                    current: { projectId, revision: 0 },
                    request: { expectedRevision: 0, survey },
                }),
            );
            const config = schema.rankingConversationConfigTable;
            const revisions = async () =>
                first(
                    await db
                        .select({
                            input: config.scoringInputRevision,
                            invalidated: config.scoringInvalidationRevision,
                            processed: config.processedScoringInputRevision,
                        })
                        .from(config),
                );
            const edited = await revisions();
            const definition = first(survey.questions);
            const participant = {
                userId: f.userId,
                projectId,
                now: new Date(),
            };
            await db.transaction(async (tx) => {
                const { project } = await loadWalkthrough({
                    db: tx,
                    conversationId: f.conversation.id,
                    participantId: f.userId,
                });
                if (!project) throw new Error("Missing survey");
                const question = first(project.questions);
                const change = planSurveyAnswer({
                    question: question.question,
                    previous: question.answer,
                    submission: {
                        questionType: "choice",
                        optionSlugIds: [first(definition.options).id],
                    },
                });
                if (change.kind !== "select")
                    throw new Error("Expected a first selection");
                await saveParticipantProjectAnswer({
                    db: tx,
                    ...participant,
                    project,
                    question,
                    change,
                });
            });
            const answered = await revisions();
            await withdrawProjectSurveyResponse({ db, ...participant });
            const withdrawn = await revisions();
            expect([edited, answered, withdrawn]).toEqual([
                { input: 2, invalidated: 2, processed: 1 },
                { input: 3, invalidated: 3, processed: 1 },
                { input: 4, invalidated: 4, processed: 1 },
            ]);
            await withdrawProjectSurveyResponse({ db, ...participant });
            expect(await revisions()).toEqual(withdrawn);
            expect(
                await db.select().from(schema.conversationAnalysisCloseTable),
            ).toEqual([close]);
            expect(
                await getComparisonResults({
                    db,
                    conversationSlugId: f.conversation.slugId,
                    displayPreferences,
                }),
            ).toMatchObject({
                closedAnalysisSelection: {
                    status: "ready",
                    servedInputMode: "closing",
                },
            });
        },
    );

    it("locks and invalidates destination-only comparisons when a guest project survey moves", async () => {
        const { conversation, userId } = await seed({
            method: "pairwise",
            withParticipant: false,
        });
        const guestUserId = randomUUID();
        await db
            .insert(schema.userTable)
            .values({ id: guestUserId, username: "guest" });
        const questionId = randomUUID();
        const respond = await seedProjectSurvey({
            db,
            projectId: conversation.projectId,
            questions: [{ id: questionId }],
        });
        await respond({ userId: guestUserId, questionId });
        const config = schema.rankingConversationConfigTable;
        const before = first(await db.select().from(config));
        const locked = await db.transaction(async (tx) => {
            const ids = await lockAccountConversations({
                db: tx,
                userId: guestUserId,
                projectSurveyDestinationId: userId,
            });
            await mergeGuestIntoVerifiedUser({
                db: tx,
                guestUserId,
                verifiedUserId: userId,
                now: new Date(),
            });
            return ids;
        });
        expect(locked).toContain(conversation.id);
        expect(first(await db.select().from(config))).toMatchObject({
            scoringInputRevision: before.scoringInputRevision + 1,
            scoringInvalidationRevision: before.scoringInputRevision + 1,
            processedScoringInputRevision: before.processedScoringInputRevision,
        });
    });

    it("never reconstructs a historical comparison survey from current choices", async () => {
        const { conversation, content, slugs, userId, snapshot } = await seed({
            method: "bws",
        });
        for (const slugId of slugs) {
            const item = first(
                await db
                    .insert(schema.rankingItemTable)
                    .values({
                        slugId,
                        conversationId: conversation.id,
                        isSeed: true,
                    })
                    .returning(),
            );
            const version = first(
                await db
                    .insert(schema.rankingItemContentTable)
                    .values({
                        rankingItemId: item.id,
                        conversationContentId: content.id,
                        title: slugId,
                        content: slugId,
                        contentPlainText: slugId,
                    })
                    .returning(),
            );
            await db
                .update(schema.rankingItemTable)
                .set({ currentContentId: version.id })
                .where(eq(schema.rankingItemTable.id, item.id));
        }
        const questionId = randomUUID();
        const optionId = randomUUID();
        const respond = await seedProjectSurvey({
            db,
            projectId: conversation.projectId,
            questions: [
                {
                    id: questionId,
                    prompt: "Which neighborhood?",
                    isPublicAggregateSuppressionEnabled: false,
                    options: [
                        { id: optionId, label: "Central" },
                        { id: randomUUID(), label: "East" },
                    ],
                },
            ],
        });
        await respond({ userId, questionId, choice: optionId });
        const read = async () =>
            await readActivitySurveyReport({
                db,
                conversationSlugId: conversation.slugId,
                displayLanguage: "en",
                audience: { kind: "participant" },
            });
        await expect(read()).resolves.toMatchObject({
            kind: "report",
            basis: "captured",
            hasSurvey: false,
            rows: [],
        });
        await db
            .update(schema.rankingItemTable)
            .set({ lifecycleStatus: "canceled" })
            .where(eq(schema.rankingItemTable.slugId, first(slugs)));
        await expect(read()).resolves.toMatchObject({
            kind: "report",
            basis: "captured",
            hasSurvey: false,
            rows: [],
        });
        await db
            .update(schema.rankingConversationStatsSnapshotTable)
            .set({ surveyCaptured: false })
            .where(
                eq(
                    schema.rankingConversationStatsSnapshotTable.id,
                    snapshot.id,
                ),
            );
        await expect(read()).resolves.toEqual({
            kind: "unavailable",
            reason: "no_capture",
        });
    });

    it("keeps a captured comparison question and applies stricter disclosure at read time", async () => {
        const f = await seed({ method: "pairwise" });
        const {
            projectId,
            id: conversationId,
            slugId: conversationSlugId,
        } = f.conversation;
        const questionId = randomUUID();
        const optionId = randomUUID();
        const definition = {
            id: questionId,
            prompt: "Original prompt",
            required: true,
            multiple: false as const,
            minSelections: 1 as const,
            isPublicAggregateSuppressionEnabled: false,
            options: [
                { id: optionId, label: "Central" },
                { id: randomUUID(), label: "East" },
            ],
        };
        const publish = async (
            revision: number,
            question: typeof definition,
        ) => {
            const survey = { questions: [question] };
            await db.transaction(async (tx) => {
                await publishProjectQuestions({
                    db: tx,
                    projectId,
                    revision,
                    survey,
                    now: new Date(),
                });
            });
        };
        await publish(1, definition);
        const capture = first(
            await db
                .insert(schema.surveyChoiceCaptureTable)
                .values({
                    conversationId,
                    rankingInputSnapshotId: f.input.id,
                })
                .returning(),
        );
        const source = first(
            await db
                .insert(schema.surveyChoiceCaptureSourceTable)
                .values({
                    captureId: capture.id,
                    projectId,
                    projectSurveyRevision: 1,
                })
                .returning(),
        );
        const aggregate = first(
            await db
                .insert(schema.surveyAggregateSnapshotTable)
                .values({
                    conversationId,
                    rankingStatsSnapshotId: f.snapshot.id,
                    surveyChoiceCaptureId: capture.id,
                    suppressionThreshold: 5,
                })
                .returning(),
        );
        const question = first(
            await db
                .insert(schema.surveyAggregateQuestionTable)
                .values({
                    captureId: capture.id,
                    sourceId: source.id,
                    projectQuestionId: questionId,
                    questionOrder: 0,
                    questionText: definition.prompt,
                    questionType: "choice",
                    questionSemanticVersion: 1,
                    isRequired: true,
                })
                .returning(),
        );
        const options = await db
            .insert(schema.surveyAggregateOptionTable)
            .values(
                definition.options.map(({ id, label }, optionOrder) => ({
                    surveyAggregateQuestionId: question.id,
                    projectOptionId: id,
                    optionOrder,
                    optionText: label,
                })),
            )
            .returning();
        await db.insert(schema.surveyAggregateResultTable).values(
            options.map((option) => ({
                scope: "overall" as const,
                surveyAggregateSnapshotId: aggregate.id,
                surveyAggregateQuestionId: question.id,
                surveyAggregateOptionId: option.id,
                fullCount: option.projectOptionId === optionId ? 1 : 0,
                respondentCount: 1,
                isSuppressed: true,
                suppressionReason: "count_below_threshold" as const,
            })),
        );
        const audience = { kind: "participant" } as const;
        const report = await readComparisonReport({
            db,
            conversationSlugId,
            audience,
            displayPreferences,
        });
        if (report.kind !== "report")
            throw new Error("Missing comparison report");
        const comparison = {
            checkpointSlugId: first(report.checkpoints).checkpointSlugId,
        };
        const read = () =>
            readActivitySurveyReport({
                db,
                conversationSlugId,
                displayLanguage: "en",
                audience,
                comparison,
            });
        expect(await read()).toMatchObject({
            kind: "report",
            surveyFrame: report.frame?.surveyFrame,
            hasSurvey: true,
            rows: [
                { question: "Original prompt", option: "Central", count: 1 },
                { option: "East", count: 0 },
            ],
        });
        await publish(2, {
            ...definition,
            prompt: "Changed prompt",
            isPublicAggregateSuppressionEnabled: true,
        });
        const restricted = await read();
        if (restricted.kind !== "report")
            throw new Error("Missing historical survey");
        expect(restricted.rows).toHaveLength(2);
        for (const row of restricted.rows) {
            expect(row).toMatchObject({
                question: "Original prompt",
                isSuppressed: true,
            });
            expect(row.count).toBeUndefined();
            expect(row.respondentCount).toBeUndefined();
        }
    });

    async function grantManagement({
        conversation,
        userId,
    }: Awaited<ReturnType<typeof seed>>) {
        const organization = first(
            await db
                .insert(schema.organizationTable)
                .values({
                    slug: "comparison-visibility",
                    displayName: "Comparison visibility",
                    defaultLanguageCode: "en",
                    directoryVisibility: "unlisted",
                    isFullImagePath: false,
                })
                .returning(),
        );
        await db.insert(schema.projectOrganizationOwnershipTable).values({
            projectId: conversation.projectId,
            organizationId: organization.id,
        });
        await db.insert(schema.organizationMembershipTable).values({
            organizationId: organization.id,
            userId,
            role: "manager",
        });
        return organization;
    }

    it("allows only a managing facilitator to change the current comparison visibility", async () => {
        const f = await seed({ method: "bws" });
        const props = {
            db,
            conversationSlugId: f.conversation.slugId,
            userId: f.userId,
        };
        const change = {
            expected: "everyone",
            visibility: "while_closed",
        } as const;
        await expect(
            manageComparisonResultsVisibility({ ...props, change }),
        ).rejects.toMatchObject({ statusCode: 403 });

        await grantManagement(f);
        await expect(manageComparisonResultsVisibility(props)).resolves.toEqual(
            {
                visibility: "everyone",
            },
        );
        await expect(
            manageComparisonResultsVisibility({ ...props, change }),
        ).resolves.toEqual({ visibility: "while_closed" });
        await expect(
            manageComparisonResultsVisibility({ ...props, change }),
        ).rejects.toMatchObject({ statusCode: 409 });
    });

    it("denies the checkpoint timeline when its project deletion has not reached the display replica", async () => {
        const { conversation } = await seed({ method: "pairwise" });
        await db.transaction(
            async (staleReader) => {
                const read = {
                    db: withReplicas(db, [staleReader]),
                    conversationSlugId: conversation.slugId,
                    requestedRankingStatsSnapshotId: undefined,
                };
                expect(
                    (await fetchRankingStatsCheckpoints(read)).length,
                ).toBeGreaterThan(0);
                await db
                    .update(schema.projectTable)
                    .set({ deletedAt: new Date() })
                    .where(eq(schema.projectTable.id, conversation.projectId));
                expect(
                    first(
                        await staleReader
                            .select({
                                deletedAt: schema.projectTable.deletedAt,
                            })
                            .from(schema.projectTable)
                            .where(
                                eq(
                                    schema.projectTable.id,
                                    conversation.projectId,
                                ),
                            ),
                    ).deletedAt,
                ).toBeNull();
                await expect(
                    fetchRankingStatsCheckpoints(read),
                ).rejects.toMatchObject({ statusCode: 404 });
            },
            { isolationLevel: "repeatable read", accessMode: "read only" },
        );
    });

    it.each(["bws", "pairwise"] as const)(
        "withdraws only the owner's %s inputs after finalization without touching retained evidence",
        async (method) => {
            const f = await seed({ method });
            const { slugId: conversationSlugId, voteBufferEpoch } =
                f.conversation;
            const now = new Date();
            const didWrite = "did:test:compare-withdrawal";
            await db.insert(schema.deviceTable).values({
                didWrite,
                userId: f.userId,
                userAgent: "Vitest",
                sessionExpiry: new Date(now.getTime() + 60_000),
            });
            const owner = { db, conversationSlugId, userId: f.userId };
            const later = {
                best: "other001",
                worst: "other002",
                set: ["other001", "other002"],
            };
            const [kept] = await db
                .insert(schema.comparisonAnswerTable)
                .values({
                    comparisonResponseId: f.response.id,
                    position: 1,
                    bestSlugId: later.best,
                    worstSlugId: later.worst,
                    candidateSet: later.set,
                })
                .returning();
            await db
                .update(schema.comparisonResponseTable)
                .set({
                    comparisons: [
                        {
                            best: first(f.slugs),
                            worst: first(f.slugs.slice(-1)),
                            set: f.slugs,
                        },
                        later,
                    ],
                })
                .where(eq(schema.comparisonResponseTable.id, f.response.id));
            const revision = async () =>
                db.transaction(
                    async (tx) =>
                        (
                            await comparisonCatalog({
                                tx,
                                conversationSlugId,
                                userId: f.userId,
                                method,
                                conversationId: f.conversation.id,
                                responseId: f.response.id,
                            })
                        ).revision,
                );
            const scope = {
                conversationSlugId,
                closeEpoch: voteBufferEpoch,
                expectedViewerId: f.userId,
            };
            const action = {
                db,
                didWrite,
                userId: f.userId,
                now,
                request: {
                    ...scope,
                    target: {
                        kind: "comparison" as const,
                        revision: await revision(),
                        position: 0,
                        operationId: randomUUID(),
                    },
                },
            };
            await f.prepareClose();
            await expect(withdrawClosedVotes(action)).rejects.toMatchObject({
                statusCode: 409,
            });
            await expect(getClosedVoteWithdrawalStatus(owner)).resolves.toEqual(
                { available: false },
            );
            await expect(f.finalize()).resolves.toBe(true);
            await expect(getClosedVoteWithdrawalStatus(owner)).resolves.toEqual(
                {
                    available: true,
                    closeEpoch: voteBufferEpoch,
                },
            );
            const before = await evidence();
            await expect(
                withdrawClosedVotes({ ...action, request: scope }),
            ).rejects.toMatchObject({ statusCode: 409 });
            await expect(
                withdrawClosedVotes({
                    ...action,
                    request: {
                        ...action.request,
                        expectedViewerId: randomUUID(),
                    },
                }),
            ).rejects.toMatchObject({ statusCode: 409 });
            await expect(withdrawClosedVotes(action)).resolves.toEqual({
                success: true,
            });
            await expect(withdrawClosedVotes(action)).resolves.toEqual({
                success: true,
            });
            await expect(
                readClosedVoteWithdrawalOutcome(action),
            ).resolves.toEqual({ withdrawn: true });
            const next = {
                ...action,
                request: {
                    ...scope,
                    target: {
                        ...action.request.target,
                        operationId: randomUUID(),
                    },
                },
            };
            await expect(
                readClosedVoteWithdrawalOutcome(next),
            ).resolves.toEqual({ withdrawn: false });
            await expect(withdrawClosedVotes(next)).rejects.toMatchObject({
                statusCode: 409,
            });
            await expect(
                getClosedVoteWithdrawalStatus(owner),
            ).resolves.toMatchObject({ available: true });
            expect(
                await db.select().from(schema.comparisonResponseTable),
            ).toMatchObject([{ comparisons: [later] }]);
            expect(
                await db
                    .select()
                    .from(schema.comparisonAnswerTable)
                    .where(eq(schema.comparisonAnswerTable.id, kept.id)),
            ).toEqual([{ ...kept, position: 0 }]);
            next.request.target.revision = await revision();
            await expect(withdrawClosedVotes(next)).resolves.toEqual({
                success: true,
            });
            await expect(getClosedVoteWithdrawalStatus(owner)).resolves.toEqual(
                { available: false },
            );
            expect(await evidence()).toEqual(before);
            const answers = await db
                .select()
                .from(schema.comparisonAnswerTable);
            expect(answers).toHaveLength(2);
            for (const answer of answers)
                expect(answer.deletedAt).toBeInstanceOf(Date);
            expect(
                await db.select().from(schema.comparisonResponseTable),
            ).toMatchObject([
                {
                    id: f.response.id,
                    participantId: f.userId,
                    comparisons: [],
                    ranking: null,
                },
            ]);
            const scores = await db
                .select()
                .from(schema.comparisonUserEntityScoreTable);
            expect(scores).toHaveLength(1);
            expect(first(scores).deletedAt).toBeInstanceOf(Date);
        },
    );

    it.each(["bws", "pairwise"] as const)(
        "reads the bound %s result while closed and the ordinary result after reopening",
        async (method) => {
            const f = await seed({ method });
            const conversationId = f.conversation.id;
            const parent = schema.conversationTable;
            // The project manager cannot moderate their own statement.
            const authorId = randomUUID();
            await db.insert(schema.userTable).values({
                id: authorId,
                username: "statement-author",
            });
            const item = first(
                await db
                    .insert(schema.rankingItemTable)
                    .values({
                        conversationId,
                        slugId: first(f.slugs),
                        authorId,
                    })
                    .returning(),
            );
            const itemContent = first(
                await db
                    .insert(schema.rankingItemContentTable)
                    .values({
                        rankingItemId: item.id,
                        conversationContentId: f.content.id,
                        title: "Retained item",
                        content: "<p>Retained document</p>",
                        contentPlainText: "Retained document",
                    })
                    .returning(),
            );
            await db
                .update(schema.rankingItemTable)
                .set({ currentContentId: itemContent.id })
                .where(eq(schema.rankingItemTable.id, item.id));
            await db.insert(schema.rankingConversationStatsItemTable).values({
                statsSnapshotId: f.snapshot.id,
                conversationId,
                rankingItemId: item.id,
                rankingItemContentId: itemContent.id,
                lifecycleStatus: "active",
                score: 0.7,
                rank: 1,
                participantCount: 1,
            });
            await f.prepareClose();
            await expect(f.finalize()).resolves.toBe(true);
            const binding = first(
                await db.select().from(schema.comparisonAnalysisCloseTable),
            );
            await db
                .update(schema.rankingItemTable)
                .set({ lifecycleStatus: "canceled" })
                .where(eq(schema.rankingItemTable.id, item.id));
            const read = {
                db,
                conversationSlugId: f.conversation.slugId,
                displayPreferences,
            };
            const checkpoint = {
                ...read,
                rankingStatsSnapshotId: binding.originalStatsSnapshotId,
            };
            const closing = await getComparisonResults(read);
            expect(closing.closedAnalysisSelection).toMatchObject({
                status: "ready",
                servedInputMode: "closing",
            });
            await expect(
                readComparisonReport({
                    ...read,
                    audience: { kind: "participant" },
                }),
            ).resolves.toMatchObject({
                kind: "report",
                isClosed: true,
                frame: {
                    ranking: closing.rankings,
                    servedInputMode: "closing",
                },
            });
            const historical = {
                rankings: closing.rankings,
                rankingStatsSnapshotId: binding.originalStatsSnapshotId,
                counters: closing.counters,
            };
            expect(closing.rankings).toMatchObject([
                {
                    itemSlugId: item.slugId,
                    lifecycleStatus: "active",
                    avgRank: 1,
                },
            ]);
            await expect(getComparisonResults(checkpoint)).resolves.toEqual(
                historical,
            );
            const close = first(
                await db.select().from(schema.conversationAnalysisCloseTable),
            );
            const organization = await grantManagement(f);
            const moderationRequest = {
                conversationSlugId: read.conversationSlugId,
                itemSlugId: item.slugId,
                reason: "Off topic",
            };
            const moderate = (action: "move" | "hide" | "restore") =>
                moderateRankingItem({
                    method: "comparisons",
                    db,
                    userId: f.userId,
                    request: { ...moderationRequest, action },
                    valkey: undefined,
                });
            const history = (userId?: string) =>
                readRankingItemModerationHistory({
                    method: "comparisons",
                    db,
                    userId,
                    request: { conversationSlugId: read.conversationSlugId },
                });
            const managedItems = (userId: string) =>
                listManagedComparisonItems({
                    db,
                    userId,
                    request: { conversationSlugId: read.conversationSlugId },
                });
            const siteOnlyId = randomUUID();
            const moderatorId = randomUUID();
            await db.insert(schema.userTable).values({
                id: siteOnlyId,
                username: `site_${siteOnlyId.slice(0, 8)}`,
                isSiteModerator: true,
            });
            await db.insert(schema.userTable).values({
                id: moderatorId,
                username: `mod_${moderatorId.slice(0, 8)}`,
            });
            await db.insert(schema.organizationMembershipTable).values({
                role: "moderator",
                organizationId: organization.id,
                userId: moderatorId,
            });
            await expect(managedItems(siteOnlyId)).rejects.toMatchObject({
                statusCode: 404,
            });
            await expect(
                moderateRankingItem({
                    method: "comparisons",
                    scopeMode: "project",
                    db,
                    userId: siteOnlyId,
                    request: { ...moderationRequest, action: "move" },
                    valkey: undefined,
                }),
            ).rejects.toMatchObject({ statusCode: 403 });
            await expect(moderate("hide")).rejects.toMatchObject({
                statusCode: 403,
            });
            await moderate("move");
            // The last completed publication remains readable during recalculation.
            await expect(getComparisonResults(read)).resolves.toMatchObject(
                historical,
            );
            expect(await managedItems(moderatorId)).toMatchObject({
                kind: "comparisons",
                canEditConversation: false,
                items: [
                    {
                        itemSlugId: item.slugId,
                        state: { kind: "moved", reason: "Off topic" },
                    },
                ],
            });
            await db
                .update(schema.userTable)
                .set({
                    authRestrictedAt: new Date(),
                    authRestrictionReason: "test restriction",
                })
                .where(eq(schema.userTable.id, moderatorId));
            await expect(managedItems(moderatorId)).rejects.toMatchObject({
                statusCode: 404,
            });
            await expect(
                moderateRankingItem({
                    method: "comparisons",
                    scopeMode: "project",
                    db,
                    userId: moderatorId,
                    request: { ...moderationRequest, action: "restore" },
                    valkey: undefined,
                }),
            ).rejects.toMatchObject({ statusCode: 403 });
            expect((await history()).items).toMatchObject([
                { action: "move", content: "<p>Retained document</p>" },
            ]);
            await expect(getComparisonResults(checkpoint)).resolves.toEqual(
                historical,
            );
            await db
                .update(schema.userTable)
                .set({ isSiteModerator: true })
                .where(eq(schema.userTable.id, f.userId));
            await moderate("hide");
            await expect(
                getComparisonResults(checkpoint),
            ).resolves.toMatchObject({
                rankings: [
                    {
                        isDeleted: true,
                        redactionReason: "hidden_by_moderation",
                        displayContent: null,
                        externalUrl: null,
                        avgRank: 1,
                        score: 0.7,
                    },
                ],
            });
            expect(await managedItems(f.userId)).toMatchObject({ items: [] });
            expect((await history()).items).toEqual([]);
            expect((await history(f.userId)).items).toMatchObject([
                { action: "hide" },
            ]);
            await db
                .update(schema.userTable)
                .set({ isSiteModerator: false })
                .where(eq(schema.userTable.id, f.userId));
            await expect(moderate("restore")).rejects.toMatchObject({
                statusCode: 404,
            });
            await db
                .update(schema.userTable)
                .set({ isSiteModerator: true })
                .where(eq(schema.userTable.id, f.userId));
            await moderate("restore");
            await expect(getComparisonResults(checkpoint)).resolves.toEqual(
                historical,
            );
            // The worker has now accepted the restored projection.
            const [restored] = await db
                .select()
                .from(schema.conversationAnalysisCloseTable);
            await db
                .update(schema.comparisonAnalysisCloseTable)
                .set({
                    processedClosingRevision:
                        restored.minimumClosingResultRevision,
                })
                .where(
                    eq(schema.comparisonAnalysisCloseTable.closeId, close.id),
                );
            const liveRevision = restored.minimumClosingResultRevision + 1;
            const ranking = schema.rankingConversationConfigTable;
            await db
                .update(ranking)
                .set({ scoringInputRevision: liveRevision })
                .where(eq(ranking.id, f.configId));
            const selectMode = {
                db,
                userId: f.userId,
                request: {
                    conversationSlugId: f.conversation.slugId,
                    closeId: close.id,
                    selectionRevision: 0,
                    inputMode: "live" as const,
                },
            };
            const selected = await setClosedAnalysisInputMode(selectMode);
            await expect(
                setClosedAnalysisInputMode(selectMode),
            ).resolves.toEqual(selected);
            await expect(getComparisonResults(read)).resolves.toMatchObject({
                ...historical,
                closedAnalysisSelection: {
                    status: "pending",
                    requestedInputMode: "live",
                    servedInputMode: "closing",
                },
            });
            const counts = {
                conversationId,
                itemCount: 0,
                totalItemCount: 1,
                voteCount: 0,
                totalVoteCount: 0,
                participantCount: 0,
                totalParticipantCount: 0,
                isClosed: true,
                scoringInputRevision: liveRevision,
            };
            const live = first(
                await db
                    .insert(schema.rankingConversationStatsSnapshotTable)
                    .values(counts)
                    .returning(),
            );
            // Switch back before publication; the worker's publication fence is
            // covered by the scoring suite. An already processed Live result can
            // then be selected without queuing anything.
            const back = await setClosedAnalysisInputMode({
                ...selectMode,
                request: {
                    ...selectMode.request,
                    inputMode: "closing",
                    selectionRevision: selected.selectionRevision,
                },
            });
            await db
                .update(schema.comparisonAnalysisCloseTable)
                .set({ liveStatsSnapshotId: live.id })
                .where(
                    eq(schema.comparisonAnalysisCloseTable.closeId, close.id),
                );
            await db
                .update(ranking)
                .set({ processedScoringInputRevision: liveRevision })
                .where(eq(ranking.id, f.configId));
            // A revision can have another complete result. It must not win just
            // because its ID is greater than the accepted Live publication.
            const replacement = first(
                await db
                    .insert(schema.rankingConversationStatsSnapshotTable)
                    .values({ ...counts, voteCount: 1, totalVoteCount: 1 })
                    .returning(),
            );
            const { selectionRevision } = await setClosedAnalysisInputMode({
                ...selectMode,
                request: {
                    ...selectMode.request,
                    selectionRevision: back.selectionRevision,
                },
            });
            await expect(getComparisonResults(read)).resolves.toMatchObject({
                rankings: [],
                counters: { voteCount: 0 },
                closedAnalysisSelection: {
                    status: "ready",
                    servedInputMode: "live",
                },
            });
            await db.transaction(async (tx) => {
                const targets = await lockProjectSurveyActivities({
                    db: tx,
                    projectId: f.conversation.projectId,
                });
                return await refreshProjectSurveyAnalysis(targets);
            });
            await expect(getComparisonResults(read)).resolves.toMatchObject({
                closedAnalysisSelection: {
                    status: "pending",
                    requestedInputMode: "live",
                    servedInputMode: "live",
                },
            });
            await expect(
                readComparisonReport({
                    ...read,
                    audience: { kind: "participant" },
                }),
            ).resolves.toMatchObject({
                frame: {
                    servedInputMode: "live",
                    counts: { comparisonCount: 0 },
                },
            });
            await expect(getComparisonResults(checkpoint)).resolves.toEqual(
                historical,
            );
            await expect(
                getComparisonResults({
                    ...read,
                    rankingStatsSnapshotId: live.id,
                }),
            ).rejects.toMatchObject({ statusCode: 404 });
            await setClosedAnalysisInputMode({
                ...selectMode,
                request: {
                    ...selectMode.request,
                    selectionRevision,
                    inputMode: "closing",
                },
            });
            await expect(getComparisonResults(read)).resolves.toMatchObject({
                ...historical,
                closedAnalysisSelection: {
                    status: "ready",
                    servedInputMode: "closing",
                },
            });
            await db
                .update(schema.rankingItemTable)
                .set({
                    accountHiddenAt: new Date(),
                    accountHiddenContentRetained: true,
                })
                .where(eq(schema.rankingItemTable.id, item.id));
            await expect(getComparisonResults(read)).resolves.toMatchObject({
                rankings: [
                    {
                        itemSlugId: item.slugId,
                        isDeleted: true,
                        displayContent: null,
                        avgRank: 1,
                    },
                ],
            });
            await expect(getComparisonResults(checkpoint)).resolves.toEqual(
                historical,
            );
            await db
                .update(schema.rankingItemTable)
                .set({ moderation: "hide" })
                .where(eq(schema.rankingItemTable.id, item.id));
            const hidden = first((await getComparisonResults(read)).rankings);
            expect(hidden.isDeleted && hidden.redactionReason).toBeUndefined();
            expect(
                first((await getComparisonResults(checkpoint)).rankings),
            ).toMatchObject({ redactionReason: "hidden_by_moderation" });
            await db
                .update(schema.rankingItemTable)
                .set({ currentContentId: null, deletedAt: new Date() })
                .where(eq(schema.rankingItemTable.id, item.id));
            const { rankings } = await getComparisonResults(checkpoint);
            expect(rankings).toMatchObject([
                {
                    itemSlugId: item.slugId,
                    isDeleted: true,
                    displayContent: null,
                    externalUrl: null,
                    avgRank: 1,
                },
            ]);
            expect(first(rankings).score).toBeCloseTo(0.7);
            const deleted = first(rankings);
            expect(
                deleted.isDeleted && deleted.redactionReason,
            ).toBeUndefined();
            // Simulate the Closing publication pointer independently of the
            // worker. No replacement result acquires a second permanent link.
            await db
                .update(schema.comparisonAnalysisCloseTable)
                .set({
                    closingStatsSnapshotId: replacement.id,
                    servedStatsSnapshotId: replacement.id,
                })
                .where(
                    eq(schema.comparisonAnalysisCloseTable.closeId, close.id),
                );
            await expect(
                getComparisonResults(checkpoint),
            ).resolves.toMatchObject({
                rankings: [],
                rankingStatsSnapshotId: replacement.id,
                counters: { voteCount: 1 },
            });
            await expect(
                getComparisonResults({
                    ...read,
                    rankingStatsSnapshotId: replacement.id,
                }),
            ).rejects.toMatchObject({ statusCode: 404 });
            // Publication IDs advance even when timestamps from different writers do not.
            await db
                .update(schema.rankingConversationStatsSnapshotTable)
                .set({ createdAt: new Date(Date.now() + 60_000) })
                .where(
                    eq(
                        schema.rankingConversationStatsSnapshotTable.id,
                        live.id,
                    ),
                );
            const timeline = await fetchRankingStatsCheckpoints({
                ...read,
                requestedRankingStatsSnapshotId: replacement.id,
            });
            expect(
                timeline.map((entry) => entry.rankingStatsSnapshotId),
            ).toEqual([f.snapshot.id, binding.originalStatsSnapshotId]);
            expect(timeline.at(-1)).toMatchObject({
                itemCount: 0,
                reasons: [{ reason: "conversation_closed" }],
            });
            await db
                .update(parent)
                .set({
                    isClosed: false,
                    closedFinalizedAt: null,
                    closingTargetRevision: null,
                    voteBufferEpoch: randomUUID(),
                })
                .where(eq(parent.id, conversationId));
            await expect(getComparisonResults(read)).resolves.toMatchObject({
                rankings: [],
                rankingStatsSnapshotId: live.id,
                counters: { voteCount: 0 },
            });
            await expect(
                getComparisonResults(checkpoint),
            ).resolves.toMatchObject({
                rankings: [],
                rankingStatsSnapshotId: replacement.id,
                counters: { voteCount: 1 },
            });
            await db
                .update(schema.projectTable)
                .set({ deletedAt: new Date() })
                .where(eq(schema.projectTable.id, f.conversation.projectId));
            await expect(
                getComparisonResults(checkpoint),
            ).rejects.toMatchObject({ statusCode: 404 });
        },
    );

    it.each(["bws", "pairwise"] as const)(
        "roots a reused %s closing result in the original sealed capture without copying choices",
        async (method) => {
            const f = await seed({ method });
            await f.prepareClose();
            const before = await evidence();
            await expect(f.finalize()).resolves.toBe(true);
            const after = await evidence();
            expect(after.roots).toEqual(before.roots);
            expect(after.participants).toEqual(before.participants);
            expect(after.answers).toEqual(before.answers);
            expect(after.items).toEqual(before.items);
            expect(after.scores).toEqual(before.scores);
            const closing = first(
                after.snapshots.filter(
                    (snapshot) => snapshot.id !== f.snapshot.id,
                ),
            );
            expect(closing).toMatchObject({
                reusedInputSnapshotId: f.input.id,
                rankingScoreId: f.score.id,
                scoringInputRevision: 1,
                isClosed: true,
                voteCount: 1,
                participantCount: 1,
                itemCount: f.slugs.length,
            });
            expect(after.checkpoints).toContainEqual(
                expect.objectContaining({
                    statsSnapshotId: closing.id,
                    reason: "conversation_closed",
                }),
            );
            const conversation = first(
                await db.select().from(schema.conversationTable),
            );
            const close = first(
                await db.select().from(schema.conversationAnalysisCloseTable),
            );
            expect(close).toMatchObject({
                conversationId: conversation.id,
                closeEpoch: conversation.voteBufferEpoch,
                finalizedAt: conversation.closedFinalizedAt,
                sourceRevision: closing.scoringInputRevision,
                selectedInputMode: "closing",
                servedInputMode: "closing",
            });
            expect(
                await db.select().from(schema.comparisonAnalysisCloseTable),
            ).toEqual([
                {
                    closeId: close.id,
                    conversationId: conversation.id,
                    originalStatsSnapshotId: closing.id,
                    closingStatsSnapshotId: closing.id,
                    liveStatsSnapshotId: closing.id,
                    servedStatsSnapshotId: closing.id,
                    processedClosingRevision: 0,
                    failedClosingRevision: null,
                    failedLiveRevision: null,
                },
            ]);
            await expect(f.finalize()).resolves.toBe(false);
            expect(await evidence()).toEqual(after);
        },
    );

    it("reuses an explicit empty capture instead of reading current private answers", async () => {
        const f = await seed({ method: "pairwise" });
        const empty = first(
            await db
                .insert(schema.rankingConversationStatsSnapshotTable)
                .values({
                    surveyCaptured: true,
                    conversationId: f.conversation.id,
                    itemCount: 0,
                    totalItemCount: 0,
                    voteCount: 0,
                    totalVoteCount: 0,
                    participantCount: 0,
                    totalParticipantCount: 0,
                    scoringInputRevision: 0,
                    isClosed: false,
                })
                .returning(),
        );
        const input = await db.transaction(async (tx) => {
            const capture = first(
                await tx
                    .insert(schema.rankingInputSnapshotTable)
                    .values({
                        conversationId: f.conversation.id,
                        comparisonMethod: "pairwise",
                        scoringInputRevision: 0,
                        algorithmVersion: 1,
                        solidagoVersion: "0.5.0",
                        pipelineConfig: {},
                        participantCount: 0,
                        itemCount: 0,
                        answerCount: 0,
                    })
                    .returning(),
            );
            await tx
                .update(schema.rankingInputSnapshotTable)
                .set({ sealedAt: new Date() })
                .where(eq(schema.rankingInputSnapshotTable.id, capture.id));
            await tx.insert(schema.comparisonInputBaselineTable).values({
                inputSnapshotId: capture.id,
                baselineInputSnapshotId: capture.id,
                conversationId: f.conversation.id,
            });
            await tx
                .update(schema.rankingInputSnapshotTable)
                .set({ statsSnapshotId: empty.id })
                .where(eq(schema.rankingInputSnapshotTable.id, capture.id));
            return capture;
        });
        await f.prepareClose();
        await db
            .update(schema.rankingConversationConfigTable)
            .set({ currentRankingScoreId: null })
            .where(eq(schema.rankingConversationConfigTable.id, f.configId));
        await expect(f.finalize()).resolves.toBe(true);
        expect(
            await db
                .select()
                .from(schema.rankingConversationStatsSnapshotTable)
                .where(
                    eq(
                        schema.rankingConversationStatsSnapshotTable
                            .reusedInputSnapshotId,
                        input.id,
                    ),
                ),
        ).toEqual([
            expect.objectContaining({
                rankingScoreId: null,
                voteCount: 0,
                itemCount: 0,
                participantCount: 0,
            }),
        ]);
        expect(
            await db.select().from(schema.comparisonAnswerTable),
        ).toHaveLength(1);
    });

    it("keeps a legacy closing result pending rather than fabricating its input capture", async () => {
        const f = await seed({ method: "pairwise" });
        const legacy = first(
            await db
                .insert(schema.rankingConversationStatsSnapshotTable)
                .values({ ...f.publication, isClosed: false })
                .returning(),
        );
        await f.prepareClose();
        const before = await evidence();
        expect(
            await resolveRetainedComparisonBaseline({
                db,
                conversationId: f.conversation.id,
                statsSnapshotId: legacy.id,
            }),
        ).toEqual({
            status: "unsupported",
            reason: "missing_numerical_evidence",
        });
        await expect(f.finalize()).resolves.toBe(false);
        expect(await evidence()).toEqual(before);
        expect(
            first(await db.select().from(schema.conversationTable))
                .closedFinalizedAt,
        ).toBeNull();
        expect(await db.select().from(schema.realtimeEventOutboxTable)).toEqual(
            [],
        );
    });

    it("classifies an effective-only legacy capture as unsupported without rebuilding its baseline", async () => {
        const f = await seed({ method: "bws", withBaseline: false });
        expect(
            await resolveRetainedComparisonBaseline({
                db,
                conversationId: f.conversation.id,
                statsSnapshotId: f.snapshot.id,
            }),
        ).toEqual({
            status: "unsupported",
            reason: "missing_complete_baseline",
        });
        await f.prepareClose();
        const before = await evidence();
        await expect(f.finalize()).resolves.toBe(false);
        expect(await evidence()).toEqual(before);
        expect(before.baselines).toEqual([]);
    });

    async function tombstoneOriginal(method: "pairwise" | "bws") {
        const f = await seed({ method });
        await f.prepareClose();
        await expect(f.finalize()).resolves.toBe(true);
        await db
            .update(schema.rankingConversationStatsSnapshotTable)
            .set({ deletedAt: new Date() })
            .where(
                eq(
                    schema.rankingConversationStatsSnapshotTable.id,
                    f.snapshot.id,
                ),
            );
        return f;
    }

    it("resolves a reused closing baseline after its original publication is tombstoned", async () => {
        const f = await tombstoneOriginal("pairwise");
        const closing = first(
            await db.select().from(schema.comparisonAnalysisCloseTable),
        );
        expect(
            await resolveRetainedComparisonBaseline({
                db,
                conversationId: f.conversation.id,
                statsSnapshotId: closing.originalStatsSnapshotId,
            }),
        ).toEqual({
            status: "available",
            inputSnapshotId: f.input.id,
            baselineInputSnapshotId: f.input.id,
            comparisonMethod: "pairwise",
            participantCount: 1,
            itemCount: 2,
            answerCount: 1,
        });
        expect(
            await resolveRetainedComparisonBaseline({
                db,
                conversationId: f.conversation.id + 1,
                statsSnapshotId: closing.originalStatsSnapshotId,
            }),
        ).toEqual({ status: "unsupported", reason: "missing_publication" });
    });

    it("rejects reuse when the captured method no longer matches the conversation", async () => {
        const f = await seed({ method: "bws" });
        await f.prepareClose();
        await db
            .update(schema.rankingConversationConfigTable)
            .set({ rankingMode: "pairwise" })
            .where(eq(schema.rankingConversationConfigTable.id, f.configId));
        const before = await evidence();
        await expect(f.finalize()).resolves.toBe(false);
        expect(await evidence()).toEqual(before);
    });

    it("rolls back the closing reference, checkpoint, counters and event together", async () => {
        const f = await seed({ method: "pairwise" });
        await f.prepareClose();
        const before = await evidence();
        await expect(
            db.transaction(async (tx) => {
                expect(
                    await finalizeCurrentRankingConversation({
                        db: tx,
                        conversationId: f.conversation.id,
                    }),
                ).toBe(true);
                throw new Error("rollback closing publication");
            }),
        ).rejects.toThrow("rollback closing publication");
        expect(await evidence()).toEqual(before);
        expect(
            first(await db.select().from(schema.conversationTable))
                .closedFinalizedAt,
        ).toBeNull();
        expect(
            first(await db.select().from(schema.rankingConversationConfigTable))
                .processedScoringInputRevision,
        ).toBe(0);
        expect(await db.select().from(schema.realtimeEventOutboxTable)).toEqual(
            [],
        );
    });

    it("protects reused evidence and permits source retirement after the original publication is tombstoned", async () => {
        const f = await tombstoneOriginal("bws");
        await expect(
            db
                .delete(schema.rankingInputAnswerTable)
                .where(
                    eq(
                        schema.rankingInputAnswerTable.inputSnapshotId,
                        f.input.id,
                    ),
                ),
        ).rejects.toMatchObject({
            cause: { constraint_name: "ranking_input_retained" },
        });
        await db
            .update(schema.userTable)
            .set(purgingAccount())
            .where(eq(schema.userTable.id, f.userId));
        await expect(
            db.transaction(async (tx) =>
                retireComparisonAccountInputs({ db: tx, userId: f.userId }),
            ),
        ).resolves.toMatchObject({ status: "progress", responses: 1 });
        expect(
            await db.select().from(schema.rankingInputAnswerTable),
        ).toHaveLength(1);
    });

    it("reuses the original capture directly across subsequent close cycles", async () => {
        const f = await seed({ method: "pairwise" });
        const epochs = [f.conversation.voteBufferEpoch, randomUUID()];
        for (const [index, epoch] of epochs.entries()) {
            const revision = index + 1;
            if (index > 0) {
                await db
                    .update(schema.conversationTable)
                    .set({
                        isClosed: false,
                        closingTargetRevision: null,
                        closedFinalizedAt: null,
                        voteBufferEpoch: epoch,
                    })
                    .where(eq(schema.conversationTable.id, f.conversation.id));
            }
            await f.prepareClose(revision);
            await expect(f.finalize()).resolves.toBe(true);
        }
        const captures = await db
            .select()
            .from(schema.rankingInputSnapshotTable);
        expect(captures).toHaveLength(1);
        expect(captures[0]).toMatchObject({ statsSnapshotId: f.snapshot.id });
        const reused = await db
            .select()
            .from(schema.rankingConversationStatsSnapshotTable)
            .where(
                eq(
                    schema.rankingConversationStatsSnapshotTable
                        .reusedInputSnapshotId,
                    f.input.id,
                ),
            );
        expect(reused).toHaveLength(2);
        const closes = await db
            .select({ epoch: schema.conversationAnalysisCloseTable.closeEpoch })
            .from(schema.conversationAnalysisCloseTable)
            .orderBy(schema.conversationAnalysisCloseTable.sourceRevision);
        expect(closes.map((close) => close.epoch)).toEqual(epochs);
    });

    it("rejects mismatched reused counts and changes to a publication's evidence identity", async () => {
        const f = await seed({ method: "pairwise" });
        await expect(
            db.insert(schema.rankingConversationStatsSnapshotTable).values({
                ...f.publication,
                scoringInputRevision: 1,
                reusedInputSnapshotId: f.input.id,
                voteCount: 0,
            }),
        ).rejects.toMatchObject({
            cause: {
                constraint_name: "ranking_reused_input_publication_mismatch",
            },
        });
        await f.prepareClose();
        await expect(f.finalize()).resolves.toBe(true);
        await expect(
            db
                .update(schema.rankingConversationStatsSnapshotTable)
                .set({ reusedInputSnapshotId: null })
                .where(
                    eq(
                        schema.rankingConversationStatsSnapshotTable
                            .reusedInputSnapshotId,
                        f.input.id,
                    ),
                ),
        ).rejects.toMatchObject({
            cause: { constraint_name: "ranking_reused_input_immutable" },
        });
    });

    it.each(["bws", "pairwise"] as const)(
        "preserves %s evidence/counts while removing account associations, never reattaching later registration",
        async (method) => {
            const f = await seed({ method });
            await db
                .update(schema.conversationTable)
                .set({
                    isClosed: true,
                    closingTargetRevision: 0,
                    closedFinalizedAt: new Date(),
                })
                .where(eq(schema.conversationTable.id, f.conversation.id));
            const before = await evidence();
            await expect(
                db.transaction((tx) =>
                    retireComparisonAccountInputs({ db: tx, userId: f.userId }),
                ),
            ).resolves.toEqual({
                status: "blocked",
                reason: "account_not_purging",
            });
            // Logical deletion alone is not a purge claim.
            await db
                .update(schema.userTable)
                .set({ isDeleted: true })
                .where(eq(schema.userTable.id, f.userId));
            await expect(
                db.transaction((tx) =>
                    retireComparisonAccountInputs({ db: tx, userId: f.userId }),
                ),
            ).resolves.toEqual({
                status: "blocked",
                reason: "account_not_purging",
            });
            await db
                .update(schema.userTable)
                .set(purgingAccount())
                .where(eq(schema.userTable.id, f.userId));
            await expect(
                db.transaction((tx) =>
                    findAccountParticipationSource({
                        db: tx,
                        userId: f.userId,
                    }),
                ),
            ).resolves.toBe("comparison_response");
            await expect(
                db.transaction((tx) =>
                    retireComparisonAccountInputs({ db: tx, userId: f.userId }),
                ),
            ).resolves.toEqual({
                status: "progress",
                responses: 1,
                answers: 1,
                personalScores: 1,
            });
            await expect(
                db.transaction((tx) =>
                    findAccountParticipationSource({
                        db: tx,
                        userId: f.userId,
                    }),
                ),
            ).resolves.toBeUndefined();
            await expect(
                db.transaction((tx) =>
                    unlinkAccountRetainedContributions({
                        db: tx,
                        userId: f.userId,
                    }),
                ),
            ).resolves.toMatchObject({ status: "progress", participants: 2 });
            expect(await evidence()).toEqual(before);
            expect(
                first(await db.select().from(schema.comparisonResponseTable)),
            ).toMatchObject({
                participantId: null,
                comparisons: [],
                ranking: null,
                isComplete: false,
            });
            expect(
                first(
                    await db.select().from(schema.conversationParticipantTable),
                ).userId,
            ).toBeNull();
            const newUserId = randomUUID();
            await db
                .insert(schema.userTable)
                .values({ id: newUserId, username: "later-voter" });
            await expect(
                db
                    .update(schema.comparisonResponseTable)
                    .set({ participantId: newUserId, detachedAt: null })
                    .where(
                        eq(schema.comparisonResponseTable.id, f.response.id),
                    ),
            ).rejects.toMatchObject({
                cause: { constraint_name: "comparison_source_no_reattachment" },
            });
            const fresh = first(
                await db
                    .insert(schema.comparisonResponseTable)
                    .values({
                        participantId: newUserId,
                        conversationId: f.conversation.id,
                        comparisons: [],
                    })
                    .returning(),
            );
            expect(fresh.id).not.toBe(f.response.id);
            expect(
                await db.$count(
                    schema.comparisonAnswerTable,
                    eq(
                        schema.comparisonAnswerTable.comparisonResponseId,
                        fresh.id,
                    ),
                ),
            ).toBe(0);
            expect(await evidence()).toEqual(before);
        },
    );

    it("bounds private child retirement and detaches only after all active children are retired", async () => {
        const f = await seed({ method: "bws" });
        await db.insert(schema.comparisonAnswerTable).values(
            [1, 2].map((position) => ({
                comparisonResponseId: f.response.id,
                position,
                bestSlugId: first(f.slugs),
                worstSlugId: first(f.slugs.slice(-1)),
                candidateSet: f.slugs,
            })),
        );
        await db
            .update(schema.userTable)
            .set(purgingAccount())
            .where(eq(schema.userTable.id, f.userId));
        for (const responses of [0, 0, 1]) {
            await expect(
                db.transaction((tx) =>
                    retireComparisonAccountInputs({
                        db: tx,
                        userId: f.userId,
                        limit: 1,
                    }),
                ),
            ).resolves.toMatchObject({
                status: "progress",
                responses,
                answers: 1,
            });
        }
        await expect(
            db.transaction((tx) =>
                retireComparisonAccountInputs({
                    db: tx,
                    userId: f.userId,
                    limit: 1,
                }),
            ),
        ).resolves.toEqual({
            status: "progress",
            responses: 0,
            answers: 0,
            personalScores: 0,
        });
    });

    it("blocks legacy retained checkpoints rather than manufacturing input evidence", async () => {
        const f = await seed({ method: "pairwise" });
        await db.insert(schema.rankingConversationStatsSnapshotTable).values({
            conversationId: f.conversation.id,
            itemCount: 2,
            totalItemCount: 2,
            voteCount: 1,
            totalVoteCount: 1,
            participantCount: 1,
            totalParticipantCount: 1,
            scoringInputRevision: 0,
            isClosed: true,
        });
        await db
            .update(schema.userTable)
            .set(purgingAccount())
            .where(eq(schema.userTable.id, f.userId));
        await expect(
            db.transaction((tx) =>
                retireComparisonAccountInputs({ db: tx, userId: f.userId }),
            ),
        ).resolves.toEqual({
            status: "blocked",
            reason: "legacy_comparison_evidence_missing",
        });
        expect(
            first(await db.select().from(schema.comparisonResponseTable))
                .participantId,
        ).toBe(f.userId);
        expect(
            first(await db.select().from(schema.comparisonAnswerTable))
                .deletedAt,
        ).toBeNull();
        await db
            .update(schema.comparisonAnswerTable)
            .set({ deletedAt: new Date() })
            .where(
                eq(
                    schema.comparisonAnswerTable.comparisonResponseId,
                    f.response.id,
                ),
            );
        await db
            .update(schema.comparisonUserEntityScoreTable)
            .set({ deletedAt: new Date() })
            .where(
                eq(
                    schema.comparisonUserEntityScoreTable.comparisonResponseId,
                    f.response.id,
                ),
            );
        await expect(
            db
                .update(schema.comparisonResponseTable)
                .set({
                    participantId: null,
                    detachedAt: new Date(),
                    comparisons: [],
                    ranking: null,
                    isComplete: false,
                })
                .where(eq(schema.comparisonResponseTable.id, f.response.id)),
        ).rejects.toMatchObject({
            cause: { constraint_name: "comparison_source_unlink_not_ready" },
        });
    });

    it("waits for an unfinished close before retiring private inputs", async () => {
        const f = await seed({ method: "pairwise" });
        await db
            .update(schema.conversationTable)
            .set({ isClosed: true, closingTargetRevision: 0 })
            .where(eq(schema.conversationTable.id, f.conversation.id));
        await db
            .update(schema.userTable)
            .set(purgingAccount())
            .where(eq(schema.userTable.id, f.userId));
        await expect(
            db.transaction((tx) =>
                retireComparisonAccountInputs({ db: tx, userId: f.userId }),
            ),
        ).resolves.toEqual({
            status: "blocked",
            reason: "unfinished_comparison_calculation",
        });
        expect(
            first(await db.select().from(schema.comparisonAnswerTable))
                .deletedAt,
        ).toBeNull();
        await db
            .update(schema.conversationTable)
            .set({ closedFinalizedAt: new Date() })
            .where(eq(schema.conversationTable.id, f.conversation.id));
        await expect(
            db.transaction((tx) =>
                retireComparisonAccountInputs({ db: tx, userId: f.userId }),
            ),
        ).resolves.toMatchObject({ status: "progress", responses: 1 });
    });

    it("blocks a legacy current score even when other checkpoint inputs exist", async () => {
        const f = await seed({ method: "bws" });
        const legacy = first(
            await db
                .insert(schema.rankingScoreTable)
                .values({
                    conversationId: f.conversation.id,
                    scores: [],
                    participantCounts: {},
                    pipelineConfig: {},
                    computedAt: new Date(),
                })
                .returning(),
        );
        await db
            .update(schema.rankingConversationConfigTable)
            .set({ currentRankingScoreId: legacy.id })
            .where(eq(schema.rankingConversationConfigTable.id, f.configId));
        await db
            .update(schema.userTable)
            .set(purgingAccount())
            .where(eq(schema.userTable.id, f.userId));
        await expect(
            db.transaction((tx) =>
                retireComparisonAccountInputs({ db: tx, userId: f.userId }),
            ),
        ).resolves.toEqual({
            status: "blocked",
            reason: "legacy_comparison_evidence_missing",
        });
    });

    it("blocks legacy account-keyed trust blobs, including unrooted score copies", async () => {
        const f = await seed({ method: "pairwise" });
        await db.insert(schema.rankingScoreTable).values({
            conversationId: f.conversation.id,
            scores: [],
            participantCounts: {},
            pipelineConfig: {},
            userWeightsSnapshot: { [f.userId]: 1 },
            computedAt: new Date(),
        });
        await db
            .update(schema.userTable)
            .set(purgingAccount())
            .where(eq(schema.userTable.id, f.userId));
        await expect(
            db.transaction((tx) =>
                retireComparisonAccountInputs({ db: tx, userId: f.userId }),
            ),
        ).resolves.toEqual({
            status: "blocked",
            reason: "legacy_comparison_account_context",
        });
        expect(
            first(await db.select().from(schema.comparisonResponseTable))
                .participantId,
        ).toBe(f.userId);
    });

    it("treats legacy JSON null as absent trust context rather than an account lookup", async () => {
        const f = await seed({ method: "bws" });
        // A JS null is encoded as SQL NULL by Drizzle; exercise the distinct
        // historical JSON null representation explicitly at this fixture boundary.
        await db.insert(schema.rankingScoreTable).values({
            conversationId: f.conversation.id,
            scores: [],
            participantCounts: {},
            pipelineConfig: {},
            userWeightsSnapshot: sql`'null'::jsonb`,
            computedAt: new Date(),
        });
        await db
            .update(schema.userTable)
            .set(purgingAccount())
            .where(eq(schema.userTable.id, f.userId));
        await expect(
            db.transaction((tx) =>
                retireComparisonAccountInputs({ db: tx, userId: f.userId }),
            ),
        ).resolves.toMatchObject({ status: "progress", responses: 1 });
    });

    it("prevents rewriting a retained input or detaching its published binding", async () => {
        const f = await seed({ method: "bws" });
        await expect(
            db
                .update(schema.rankingInputSnapshotTable)
                .set({ statsSnapshotId: null })
                .where(eq(schema.rankingInputSnapshotTable.id, f.input.id)),
        ).rejects.toMatchObject({
            cause: { constraint_name: "ranking_input_immutable" },
        });
        await expect(
            db.insert(schema.rankingInputAnswerTable).values({
                inputSnapshotId: f.input.id,
                participantIndex: 0,
                position: 99,
                bestSlugId: first(f.slugs),
                worstSlugId: first(f.slugs.slice(-1)),
                candidateSet: f.slugs,
                effectiveCandidateSet: f.slugs,
            }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "ranking_input_immutable" },
        });
        await expect(
            db
                .insert(schema.rankingInputParticipantTable)
                .values({ inputSnapshotId: f.input.id, participantIndex: 42 }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "ranking_input_immutable" },
        });
        await expect(
            db.insert(schema.rankingInputItemTable).values({
                inputSnapshotId: f.input.id,
                itemSlugId: "extra001",
                position: 42,
            }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "ranking_input_immutable" },
        });
        await expect(
            db
                .delete(schema.rankingInputAnswerTable)
                .where(
                    eq(
                        schema.rankingInputAnswerTable.inputSnapshotId,
                        f.input.id,
                    ),
                ),
        ).rejects.toMatchObject({
            cause: { constraint_name: "ranking_input_retained" },
        });
        await expect(
            db
                .update(schema.rankingInputAnswerTable)
                .set({ position: 42 })
                .where(
                    eq(
                        schema.rankingInputAnswerTable.inputSnapshotId,
                        f.input.id,
                    ),
                ),
        ).rejects.toMatchObject({
            cause: { constraint_name: "ranking_input_immutable" },
        });
    });

    it("blocks account-wide unlink for legacy context without any surviving response", async () => {
        const f = await seed({ method: "pairwise" });
        const userId = randomUUID();
        await db.insert(schema.userTable).values({
            id: userId,
            username: "legacy-only",
            ...purgingAccount(),
        });
        await db
            .insert(schema.conversationParticipantTable)
            .values({ userId, conversationId: f.conversation.id });
        await db.insert(schema.rankingScoreTable).values({
            conversationId: f.conversation.id,
            scores: [],
            participantCounts: {},
            pipelineConfig: {},
            userWeightsSnapshot: { [userId]: 1 },
            computedAt: new Date(),
        });
        for (const operation of [
            retireComparisonAccountInputs,
            unlinkAccountRetainedContributions,
        ]) {
            await expect(
                db.transaction(
                    async (tx) => await operation({ db: tx, userId }),
                ),
            ).resolves.toMatchObject({
                status: "blocked",
                reason: "legacy_comparison_account_context",
            });
        }
        await expect(
            db
                .update(schema.conversationParticipantTable)
                .set({ userId: null })
                .where(eq(schema.conversationParticipantTable.userId, userId)),
        ).rejects.toMatchObject({
            cause: { constraint_name: "legacy_comparison_account_context" },
        });
        const authorId = randomUUID();
        await db.insert(schema.userTable).values({
            id: authorId,
            username: "legacy-author",
            ...purgingAccount(),
        });
        const item = first(
            await db
                .insert(schema.rankingItemTable)
                .values({
                    slugId: "legacy01",
                    conversationId: f.conversation.id,
                    authorId,
                })
                .returning(),
        );
        await expect(
            db.transaction(
                async (tx) =>
                    await unlinkAccountRetainedContributions({
                        db: tx,
                        userId: authorId,
                    }),
            ),
        ).resolves.toMatchObject({
            status: "blocked",
            reason: "legacy_comparison_account_context",
        });
        expect(
            first(
                await db
                    .select({ authorId: schema.rankingItemTable.authorId })
                    .from(schema.rankingItemTable)
                    .where(eq(schema.rankingItemTable.id, item.id)),
            ).authorId,
        ).toBe(authorId);
    });

    it("requires a complete sealed capture before committing", async () => {
        const f = await seed({ method: "bws" });
        const root = {
            conversationId: f.conversation.id,
            comparisonMethod: "bws",
            scoringInputRevision: 0,
            algorithmVersion: 1,
            solidagoVersion: "0.5.0",
            pipelineConfig: {},
            participantCount: 1,
            itemCount: 1,
            answerCount: 1,
        } satisfies typeof schema.rankingInputSnapshotTable.$inferInsert;
        await expect(
            db.transaction(async (tx) => {
                await tx.insert(schema.rankingInputSnapshotTable).values(root);
            }),
        ).rejects.toMatchObject({
            constraint_name: "ranking_input_seal_required",
        });
        await expect(
            db.transaction(async (tx) => {
                const input = first(
                    await tx
                        .insert(schema.rankingInputSnapshotTable)
                        .values(root)
                        .returning(),
                );
                await tx
                    .update(schema.rankingInputSnapshotTable)
                    .set({ sealedAt: new Date() })
                    .where(eq(schema.rankingInputSnapshotTable.id, input.id));
            }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "ranking_input_incomplete" },
        });
        await expect(
            db.transaction(async (tx) => {
                const input = first(
                    await tx
                        .insert(schema.rankingInputSnapshotTable)
                        .values({
                            ...root,
                            participantCount: 0,
                            itemCount: 0,
                            answerCount: 0,
                        })
                        .returning(),
                );
                await tx
                    .update(schema.rankingInputSnapshotTable)
                    .set({
                        sealedAt: new Date(),
                        statsSnapshotId: f.snapshot.id,
                    })
                    .where(eq(schema.rankingInputSnapshotTable.id, input.id));
            }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "ranking_input_publication_mismatch" },
        });
    });

    it("rejects direct unlinking before source retirement and cross-conversation evidence references", async () => {
        const f = await seed({ method: "pairwise" });
        await db
            .update(schema.userTable)
            .set(purgingAccount())
            .where(eq(schema.userTable.id, f.userId));
        await expect(
            db
                .update(schema.comparisonResponseTable)
                .set({
                    participantId: null,
                    detachedAt: new Date(),
                    comparisons: [],
                    ranking: null,
                    isComplete: false,
                })
                .where(eq(schema.comparisonResponseTable.id, f.response.id)),
        ).rejects.toThrow();
        const otherProject = first(
            await db
                .insert(schema.projectTable)
                .values({
                    slug: "other",
                    title: "Other",
                    directoryVisibility: "listed",
                })
                .returning(),
        );
        const otherConfig = first(
            await db
                .insert(schema.rankingConversationConfigTable)
                .values({ rankingMode: "pairwise" })
                .returning(),
        );
        const other = first(
            await db
                .insert(schema.conversationTable)
                .values({
                    slugId: "other001",
                    projectId: otherProject.id,
                    rankingConfigId: otherConfig.id,
                    conversationType: "prioritizing",
                    prioritizationType: "comparisons",
                })
                .returning(),
        );
        await expect(
            db
                .update(schema.rankingInputSnapshotTable)
                .set({ conversationId: other.id })
                .where(
                    eq(
                        schema.rankingInputSnapshotTable.statsSnapshotId,
                        f.snapshot.id,
                    ),
                ),
        ).rejects.toThrow();
        await expect(
            db.insert(schema.rankingInputSnapshotTable).values({
                ...f.input,
                id: randomUUID(),
                conversationId: other.id,
            }),
        ).rejects.toMatchObject({
            cause: { constraint_name: "ranking_input_build_before_seal" },
        });
        expect(
            await db
                .select()
                .from(schema.rankingInputAnswerTable)
                .where(
                    and(
                        eq(
                            schema.rankingInputAnswerTable.inputSnapshotId,
                            f.input.id,
                        ),
                        eq(schema.rankingInputAnswerTable.participantIndex, 0),
                    ),
                ),
        ).toHaveLength(1);
    });
});
