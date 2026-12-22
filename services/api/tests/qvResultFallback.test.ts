import {publishProjectQuestions} from "../src/service/survey/definition.js";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Script } from "@valkey/valkey-glide";
import pino from "pino";
import { and, eq } from "drizzle-orm";
import { pushTestSchema } from "./pushTestSchema.js";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import Fastify from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { qvRoutes } from "../src/controller/qv.js";
import {
    fetchManagedQvResults,
    fetchParticipantQvResults,
    fetchQvResults,
} from "../src/service/qvResults.js";
import { requestContentTranslation } from "../src/service/contentTranslation.js";
import { createContentTranslationAvailabilityService } from "../src/service/contentTranslationAvailability.js";
import { manageQvResultsVisibility } from "../src/service/communityResultsVisibility.js";
import { setClosedAnalysisInputMode } from "../src/service/closedAnalysisSelection.js";
import { refreshClosedQvLiveInputs } from "../src/service/qvLifecycle.js";
import { manageQvPlural } from "../src/service/qvPluralManagement.js";
import { publishedActivitySaveOutcome } from "../src/service/publishedActivitySave.js";
import { readActivitySurveyReport } from "../src/service/activitySurveyReport.js";
import { setSurveyConfigForConversation } from "../src/service/survey.js";
import {
    moderateRankingItem,
    readRankingItemModerationHistory,
} from "../src/service/rankingItemModeration.js";
import { closeConversation, openConversation } from "../src/service/post.js";
import * as schema from "../src/shared-backend/schema.js";
import { Dto } from "../src/shared/types/dto.js";
import { createVoteBufferMock } from "./fixtures/voteBuffer.js";
import { createTestPostgres } from "./testPostgres.js";
import { seedAnalysisFrame } from "./fixtures/analysisSnapshot.js";
import { waitForBlockedQueries } from "./waitForBlockedQueries.js";

function first<T>(rows: T[]): T {
    const row = rows.at(0);
    if (row === undefined) throw new Error("Missing QV fallback fixture");
    return row;
}

function barrier() {
    let resolve = () => {};
    const promise = new Promise<void>((complete) => {
        resolve = complete;
    });
    return { promise, resolve };
}

describe("QV accepted-result fallback", () => {
    const databaseName = "qv_fallback";
    const pg = createTestPostgres(databaseName);
    let db: PostgresJsDatabase;
    let recordedQueries: string[] | undefined;

    beforeAll(async () => {
        const { client, connection } = await pg.start({
            onnotice: () => undefined,
        });
        db = drizzle({
            client,
            logger: {
                logQuery(query) {
                    recordedQueries?.push(query);
                },
            },
        });
        const pool = new Pool(connection);
        try {
            await pushTestSchema(drizzlePg({ client: pool }));
            await pool.query(await readFile(new URL(
                "../database/flyway/V0120.7__seal_ranking_choice_sources.sql", import.meta.url,
            ), "utf8"));
            await pool.query(await readFile(new URL(
                "../database/flyway/V0140.3__guard_ranking_source_ownership.sql", import.meta.url,
            ), "utf8"));
        } finally {
            await pool.end();
        }
    }, 120_000);

    afterAll(pg.stop);

    async function stageResult({
        writer,
        calculationId,
        participantCount,
        itemCount = 2,
        itemSlugs = [],
        includeResults = true,
    }: {
        writer: PostgresJsDatabase;
        calculationId: string;
        participantCount: number;
        itemCount?: number;
        itemSlugs?: string[];
        includeResults?: boolean;
    }) {
        const snapshot = first(
            await writer
                .insert(schema.qvInputSnapshotTable)
                .values({
                    calculationId,
                    creditBudget: 100,
                    creditPricing: "quadratic",
                    allowOpposition: true,
                    statementSetRevision: 0,
                    ruleVersion: 1,
                    algorithmVersion: 1,
                    participantCount,
                })
                .returning(),
        );
        const items = Array.from({ length: itemCount }, (_, position) => ({
            snapshotId: snapshot.id,
            itemSlugId: itemSlugs[position] ?? randomUUID().slice(0, 8),
            sourceVersion: randomUUID(),
            position,
            title: `Frozen ${position}`,
            body: `Frozen body ${position}`,
        }));
        if (items.length > 0) {
            await writer.insert(schema.qvInputItemTable).values(items);
            if (includeResults)
                await writer.insert(schema.qvResultItemTable).values(
                    items.map((item) => ({
                        snapshotId: snapshot.id,
                        itemSlugId: item.itemSlugId,
                        supportUnits: participantCount,
                        oppositionUnits: 1,
                        netUnits: participantCount - 1,
                        supportingParticipantCount: participantCount,
                        opposingParticipantCount: 1,
                        rank: 1,
                    })),
                );
        }
        await writer
            .update(schema.qvCalculationTable)
            .set({
                status: "ready",
                inputSnapshotId: snapshot.id,
                readyAt: new Date(),
            })
            .where(eq(schema.qvCalculationTable.id, calculationId));
        return snapshot;
    }

    async function fixture({ empty = false, projectId }: { empty?: boolean; projectId?: number } = {}) {
        return await db.transaction(async (tx) => {
            const project = projectId === undefined ? first(
                await tx
                    .insert(schema.projectTable)
                    .values({
                        slug: randomUUID().slice(0, 8),
                        title: "QV fallback",
                        directoryVisibility: "unlisted",
                    })
                    .returning(),
            ) : { id: projectId };
            const config = first(
                await tx
                    .insert(schema.qvConfigTable)
                    .values({ itemCount: 2 })
                    .returning(),
            );
            const conversation = first(
                await tx
                    .insert(schema.conversationTable)
                    .values({
                        slugId: randomUUID().slice(0, 8),
                        projectId: project.id,
                        conversationType: "prioritizing",
                        prioritizationType: "qv",
                        creditVotingConfigId: config.id,
                        isClosed: true,
                        closedFinalizedAt: new Date(),
                        closingTargetRevision: 1,
                    })
                    .returning(),
            );
            const content = first(
                await tx
                    .insert(schema.conversationContentTable)
                    .values({
                        conversationId: conversation.id,
                        title: "QV fallback",
                    })
                    .returning(),
            );
            await tx
                .update(schema.conversationTable)
                .set({ currentContentId: content.id })
                .where(eq(schema.conversationTable.id, conversation.id));
            const calculation = first(
                await tx
                    .insert(schema.qvCalculationTable)
                    .values({
                        conversationId: conversation.id,
                        generation: 1,
                    })
                    .returning(),
            );
            const snapshot = await stageResult({
                writer: tx,
                calculationId: calculation.id,
                participantCount: empty ? 0 : 3,
                itemCount: empty ? 0 : 2,
            });
            await tx.insert(schema.qvCalculationStateTable).values({
                conversationId: conversation.id,
                generation: 1,
                currentCalculationId: calculation.id,
            });
            return { conversation, content, calculation, snapshot };
        });
    }

    async function requestCorrection({
        conversationId,
        status = "queued",
        generation = 2,
    }: {
        conversationId: number;
        status?: "queued" | "running" | "failed";
        generation?: number;
    }) {
        return await db.transaction(async (tx) => {
            const work = first(
                await tx
                    .insert(schema.qvCalculationTable)
                    .values({
                        conversationId,
                        generation,
                        status,
                        ...(status === "running"
                            ? {
                                  leaseToken: randomUUID(),
                                  leaseExpiresAt: new Date("2100-01-01"),
                              }
                            : {}),
                    })
                    .returning(),
            );
            await tx
                .update(schema.qvCalculationStateTable)
                .set({ generation })
                .where(
                    eq(
                        schema.qvCalculationStateTable.conversationId,
                        conversationId,
                    ),
                );
            return work;
        });
    }

    async function grantManagement({ projectId, userId }: {
        projectId: number;
        userId: string;
    }) {
        const organization = first(
            await db
                .insert(schema.organizationTable)
                .values({
                    slug: randomUUID().slice(0, 8),
                    displayName: "QV report facilitators",
                    defaultLanguageCode: "en",
                    isFullImagePath: false,
                    directoryVisibility: "unlisted",
                })
                .returning(),
        );
        await db.insert(schema.projectOrganizationOwnershipTable).values({
            projectId,
            organizationId: organization.id,
        });
        await db.insert(schema.organizationMembershipTable).values({
            organizationId: organization.id,
            userId,
            role: "admin",
        });
    }

    it("serves a restricted tally only to a currently authorized management reader", async () => {
        const { conversation } = await fixture();
        const scope = { db, conversationSlugId: conversation.slugId };
        expect(await fetchParticipantQvResults(scope)).toMatchObject({
            status: "ready",
            participantCount: 3,
        });
        const userId = randomUUID();
        await db.insert(schema.userTable).values({
            id: userId,
            username: randomUUID().slice(0, 8),
        });
        const management = { ...scope, userId };
        const change = {
            expected: "while_closed",
            visibility: "facilitators_only",
        } as const;
        await expect(fetchManagedQvResults(management)).rejects.toMatchObject({
            statusCode: 403,
        });
        await expect(
            manageQvResultsVisibility({ ...management, change }),
        ).rejects.toMatchObject({ statusCode: 403 });
        await grantManagement({ projectId: conversation.projectId, userId });
        expect(await manageQvResultsVisibility(management)).toEqual({
            visibility: "while_closed",
        });
        expect(
            await manageQvResultsVisibility({ ...management, change }),
        ).toEqual({ visibility: "facilitators_only" });
        expect(await manageQvResultsVisibility(management)).toEqual({
            visibility: "facilitators_only",
        });
        await expect(
            manageQvResultsVisibility({ ...management, change }),
        ).rejects.toMatchObject({ statusCode: 409 });
        expect(await fetchParticipantQvResults(scope)).toEqual({
            status: "restricted",
            reason: "facilitators_only",
        });
        await expect(fetchQvResults(scope)).rejects.toMatchObject({
            statusCode: 403,
        });
        expect(await fetchManagedQvResults(management)).toMatchObject({
            status: "ready",
            participantCount: 3,
        });
    });

    async function enableFrenchTranslation(projectId: number) {
        await db.update(schema.projectTable)
            .set({ dynamicTranslationEnabled: true })
            .where(eq(schema.projectTable.id, projectId));
        await db.insert(schema.projectTranslationTargetLanguageTable)
            .values({ projectId, languageCode: "fr" });
    }

    it("localizes captured choices only while the complete source still matches", async () => {
        const { conversation, snapshot } = await fixture();
        const { id: conversationId, slugId: conversationSlugId } = conversation;
        await enableFrenchTranslation(conversation.projectId);
        const userId = randomUUID();
        await db.insert(schema.userTable).values({ id: userId, username: randomUUID().slice(0, 8) });
        await db.insert(schema.userDisplayLanguageTable).values({ userId, languageCode: "de" });
        const { currentQuestionSources } = await setSurveyConfigForConversation({
            db, conversationId, conversationSlugId, now: new Date(),
            sourceLanguageMetadata: {
                sourceLanguageCode: "en", sourceRawLanguageCode: null,
                sourceLanguageProvider: null, sourceLanguageConfidence: null,
            },
            surveyConfig: { questions: [{
                questionText: "Where?", questionType: "choice", choiceDisplay: "list",
                displayOrder: 0, isRequired: false, isPublicAggregateSuppressionEnabled: false,
                constraints: { type: "choice", minSelections: 1, maxSelections: 1 },
                options: [{ optionText: "North", displayOrder: 0 }, { optionText: "South", displayOrder: 1 }],
            }] },
        });
        const question = first(currentQuestionSources);
        await expect(requestContentTranslation({
            db,
            valkey: undefined,
            queueScript: new Script(""),
            subject: {
                kind: "survey_question",
                conversationSlugId,
                questionSlugId: question.questionSlugId,
                sourceVersion: randomUUID(),
            },
            targetLanguageCode: "fr",
            requestMode: "queue_if_missing",
            requesterIsSiteModerator: false,
            now: new Date(),
            log: pino({ enabled: false }),
            beforeQueueTranslationWork: async () => {
                throw new Error("A stale prompt must not queue work");
            },
        })).resolves.toBeUndefined();
        await db.insert(schema.surveyQuestionContentTranslationTable).values({
            surveyQuestionContentId: question.contentId, displayLanguageCode: "fr",
            sourceLanguageCode: "en", translatedQuestionText: "Où ?",
        });
        for (const option of question.options) {
            await db.insert(schema.surveyQuestionOptionContentTranslationTable).values({
                surveyQuestionOptionContentId: option.contentId, displayLanguageCode: "fr",
                sourceLanguageCode: option.sourceLanguageCode,
                translatedOptionText: option.optionText === "North" ? "Nord" : "Sud",
            });
        }
        const capture = async (north: string) => {
            await db.update(schema.qvInputSnapshotTable).set({
                surveyReport: { version: 1, questions: [{
                    questionId: question.questionSlugId, scope: "activity",
                    question: "Where?", protected: false, respondents: 3,
                    options: question.options.map((o, i) => ({
                        optionId: o.optionSlugId, option: i === 0 ? north : o.optionText, count: i + 1,
                    })),
                }] },
            }).where(eq(schema.qvInputSnapshotTable.id, snapshot.id));
        };
        const read = async () => Dto.activitySurveyReportResponse.parse(await readActivitySurveyReport({
            db, conversationSlugId, displayLanguage: "fr", audience: { kind: "participant", userId },
        }));
        await capture("North");
        expect(await read()).toMatchObject({
            rows: [{ question: "Où ?", option: "Nord", count: 1 }, { option: "Sud", count: 2 }],
            questionDisplayContents: [{ displayContent: { mode: "translated", sourceVersion: question.publicId } }],
        });
        await db.insert(schema.userSpokenLanguagesTable).values({ userId, languageCode: "en" });
        expect(await read()).toMatchObject({
            rows: [{ question: "Where?", option: "North" }, { option: "South" }],
            questionDisplayContents: [{ displayContent: { mode: "original", translationControl: { alternateMode: "translated" } } }],
        });
        await capture("Old district");
        expect(await read()).toMatchObject({
            rows: [{ question: "Where?", option: "Old district" }, { option: "South" }],
            questionDisplayContents: [],
        });
    });

    it("reads captured QV survey figures without reconstructing older captures from current answers", async () => {
        const { conversation, snapshot } = await fixture();
        const read = async () => await readActivitySurveyReport({
            db,
            conversationSlugId: conversation.slugId,
            displayLanguage: "en",
            audience: { kind: "participant" },
        });
        await expect(read()).resolves.toEqual({ kind: "unavailable", reason: "no_capture" });
        const projectQuestion = randomUUID();
        const activityQuestion = "qstate01";
        await db.update(schema.qvInputSnapshotTable).set({
            surveyReport: {
                version: 1,
                questions: [
                    {
                        questionId: projectQuestion,
                        question: "District",
                        scope: "project",
                        protected: true,
                        respondents: 2,
                        options: [{ optionId: randomUUID(), option: "North", count: 2 }],
                    },
                    {
                        questionId: activityQuestion,
                        question: "Priorities",
                        scope: "activity",
                        protected: false,
                        respondents: 2,
                        options: [
                            { optionId: "optdata1", option: "Food", count: 2 },
                            { optionId: "optdata2", option: "Housing", count: 1 },
                        ],
                    },
                ],
            },
        }).where(eq(schema.qvInputSnapshotTable.id, snapshot.id));
        const scope = { db, conversationSlugId: conversation.slugId };
        expect(await fetchParticipantQvResults(scope)).toMatchObject({ hasSurvey: true });
        expect(await fetchQvResults(scope)).not.toHaveProperty("hasSurvey");
        expect(Dto.activitySurveyReportResponse.parse(await read())).toMatchObject({
            kind: "report",
            basis: "captured",
            rows: [
                { questionId: projectQuestion, isSuppressed: true },
                { questionId: activityQuestion, count: 2, percentage: 100 },
                { questionId: activityQuestion, count: 1, percentage: 50 },
            ],
        });
        await db.update(schema.conversationTable)
            .set({ communityResultsVisibility: "facilitators_only" })
            .where(eq(schema.conversationTable.id, conversation.id));
        await expect(read()).resolves.toEqual({ kind: "restricted", reason: "facilitators_only" });
        await db
            .update(schema.conversationTable)
            .set({
                communityResultsVisibility: null,
                isClosed: false,
                closedFinalizedAt: null,
                closingTargetRevision: null,
            })
            .where(eq(schema.conversationTable.id, conversation.id));
        await expect(read()).resolves.toEqual({
            kind: "unavailable",
            reason: "no_tally",
        });
    });

    it("keeps a QV project's survey with its owner after reassignment", async () => {
        const { conversation, snapshot } = await fixture();
        const scope = { db, conversationSlugId: conversation.slugId };
        const read = () => readActivitySurveyReport({
            ...scope, displayLanguage: "en", audience: { kind: "participant" },
        });
        const questions = [{
            questionId: randomUUID(), question: "District", scope: "project",
            protected: false, respondents: 2,
            options: [{ optionId: randomUUID(), option: "North", count: 2 }],
        }];
        const project = { id: conversation.projectId, revision: 1 };
        await db.update(schema.qvInputSnapshotTable)
            .set({ surveyReport: { version: 1, project, questions } })
            .where(eq(schema.qvInputSnapshotTable.id, snapshot.id));
        await expect(read()).resolves.toMatchObject({
            hasSurvey: true, rows: [{ isSuppressed: true }],
        });
        const destination = await fixture();
        await db.update(schema.conversationTable)
            .set({ projectId: destination.conversation.projectId, surveyRevisionOffset: 2 })
            .where(eq(schema.conversationTable.id, conversation.id));
        await expect(read()).resolves.toMatchObject({ hasSurvey: false, rows: [] });
        expect(await fetchParticipantQvResults(scope)).not.toHaveProperty("hasSurvey");
        await db.update(schema.qvInputSnapshotTable)
            .set({ surveyReport: { version: 1, questions } })
            .where(eq(schema.qvInputSnapshotTable.id, snapshot.id));
        await expect(read()).resolves.toMatchObject({ hasSurvey: false, rows: [] });
    });

    async function rankingFixture() {
        const polis = await seedAnalysisFrame({
            db,
            slug: randomUUID().slice(0, 8),
            matrix: {
                inputHash: "a".repeat(64),
                payload: "data",
                opinionCount: 2,
                voteCount: 4,
            },
        });
        const { conversation, snapshot } = await fixture({
            projectId: polis.conversation.projectId,
        });
        if (conversation.closedFinalizedAt === null)
            throw new Error("Missing finalized close");
        const close = first(
            await db
                .insert(schema.conversationAnalysisCloseTable)
                .values({
                    conversationId: conversation.id,
                    closeEpoch: conversation.voteBufferEpoch,
                    sourceRevision: 1,
                    finalizedAt: conversation.closedFinalizedAt,
                })
                .returning(),
        );
        await db.insert(schema.opinionGroupTable).values(
            ["A", "B"].map((key, externalId) => ({
                candidateId: polis.candidate.id,
                scopeId: polis.candidate.scopeId,
                key,
                externalId,
                numUsers: 1,
            })),
        );
        return { conversation, snapshot, close, polis };
    }

    it("publishes named scores from the accepted QV capture while hiding unavailable source details", async () => {
        const { conversation, snapshot, close, polis } = await rankingFixture();
        const { candidate, content, view } = polis;
        const polisConversationId = polis.conversation.id;
        const polisRow = eq(schema.conversationTable.id, polisConversationId);
        await db.update(schema.conversationContentTable).set({ title: "Source Mapping" })
            .where(eq(schema.conversationContentTable.id, content.id));
        const polisContent = first(await db.insert(schema.conversationContentTable).values({
            conversationId: polisConversationId,
            title: "New Mapping title",
        }).returning());
        await db.update(schema.conversationTable).set({ currentContentId: polisContent.id, communityResultsVisibility: "while_closed" })
            .where(polisRow);
        await db.insert(schema.conversationLinkTable).values({
            targetConversationId: conversation.id,
            sourceConversationId: polisConversationId,
            sourceTitleAtPublish: "Source Mapping",
            sourceTypeAtPublish: "polis",
        });
        const survey = first(await db.insert(schema.surveyConfigTable).values({
            conversationId: polisConversationId,
        }).returning());
        const question = first(await db.insert(schema.surveyQuestionTable).values({
            surveyConfigId: survey.id,
            conversationId: polisConversationId,
            slugId: randomUUID().slice(0, 8),
            displayOrder: 0,
            questionType: "choice",
        }).returning());
        const prompt = first(await db.insert(schema.surveyQuestionContentTable).values({
            surveyQuestionId: question.id,
            questionText: "District",
            constraints: { type: "choice", minSelections: 1, maxSelections: 1 },
        }).returning());
        const capture = first(await db.insert(schema.surveyChoiceCaptureTable).values({
            conversationId: conversation.id, qvInputSnapshotId: snapshot.id,
        }).returning());
        const source = first(await db.insert(schema.surveyChoiceCaptureSourceTable).values({
            captureId: capture.id, surveyConfigId: survey.id, surveyConfigRevision: 1,
        }).returning());
        const captured = first(await db.insert(schema.surveyAggregateQuestionTable).values({
            captureId: capture.id, sourceId: source.id, surveyQuestionId: question.id,
            questionSlugId: question.slugId, questionSemanticVersion: 1, activityContentPublicId: prompt.publicId,
            questionType: "choice", questionText: "District", questionOrder: 0, isRequired: true,
        }).returning());
        await db.insert(schema.surveyAggregateOptionTable).values(["East", "West"].map((optionText, optionOrder) => ({
            surveyAggregateQuestionId: captured.id, optionText, optionOrder, optionSlugId: randomUUID().slice(0,8),
        })));
        const newer = first(await db.insert(schema.surveyQuestionContentTable).values({
            surveyQuestionId: question.id, questionText: "New wording", constraints: prompt.constraints,
        }).returning());
        await db.update(schema.surveyConfigTable).set({ currentRevision: 2 }).where(eq(schema.surveyConfigTable.id, survey.id));
        await db.update(schema.surveyQuestionTable).set({ currentContentId: newer.id })
            .where(eq(schema.surveyQuestionTable.id, question.id));
        const optionId = randomUUID();
        const districtOptionId = randomUUID();
        const rankingScope = { conversationId: conversation.id, optionId };
        await db.insert(schema.prioritizationRankingOptionTable).values(
            [optionId, districtOptionId].map((id) => ({
                id,
                conversationId: conversation.id,
                rankingRule: "qv_cocm_v1",
            })),
        );
        await db.insert(schema.prioritizationRankingSourceTable).values({
            ...rankingScope,
            position: 0,
            projectId: conversation.projectId,
            mappingConversationId: polisConversationId,
        });
        await db.insert(schema.prioritizationRankingSourceTable).values(
            [districtOptionId, optionId].map((id, position) => ({
                conversationId: conversation.id,
                optionId: id,
                position,
                activityQuestionId: question.id,
                semanticVersion: 1,
            })),
        );
        await db.insert(schema.prioritizationRankingChoiceTable).values([{
            ...rankingScope,
            revision: 1,
            label: "With Mapping",
            position: 0,
        }, {
            conversationId: conversation.id,
            optionId: districtOptionId,
            revision: 1,
            label: "District only",
            position: 1,
        }]);
        await db.insert(schema.prioritizationRankingConfigTable).values({
            conversationId: conversation.id,
            revision: 1,
            defaultOptionId: optionId,
        });
        const batch = first(await db.insert(schema.qvPluralBatchTable).values({
            requestId: randomUUID(),
            conversationId: conversation.id,
            configRevision: 1,
            closeId: close.id,
            snapshotId: snapshot.id,
            inputMode: "closing",
            status: "ready",
        }).returning());
        await db.insert(schema.qvPluralMappingInputTable).values({
            batchId: batch.id, mappingConversationId: polisConversationId, viewSnapshotId: view.id, candidateId: candidate.id,
        });
        const district = { kind: "activity_question", conversationId: polisConversationId, questionId: question.id, semanticVersion: 1, contentId: prompt.publicId, revision: 1 };
        const plural = await db.insert(schema.qvPluralResultTable).values([{
            batchId: batch.id,
            optionId,
            snapshotId: snapshot.id,
            inputMode: "closing",
            sourceVersions: [
                { kind: "mapping", conversationId: polisConversationId, viewId: view.id, candidateId: candidate.id },
                { ...district, protected: false },
            ],
            coverage: { by_source: ["complete", "complete"], combined: "complete", counts: { matched_any: 3 } },
        }, {
            batchId: batch.id,
            optionId: districtOptionId,
            snapshotId: snapshot.id,
            inputMode: "closing",
            sourceVersions: [{ ...district, protected: true }],
            coverage: { by_source: ["undisclosed"] },
        }]).returning();
        const rawItems = await db.select().from(schema.qvInputItemTable)
            .where(eq(schema.qvInputItemTable.snapshotId, snapshot.id))
            .orderBy(schema.qvInputItemTable.position);
        await db.insert(schema.qvPluralResultItemTable).values(plural.flatMap(({ id }) => rawItems.map((item, index) => ({
            resultId: id,
            snapshotId: snapshot.id,
            itemSlugId: item.itemSlugId,
            supportHundredths: BigInt(index * 225),
            oppositionHundredths: 0n,
            netHundredths: BigInt(index * 225),
        }))));
        const scope = { db, conversationSlugId: conversation.slugId };
        const restricted = await fetchParticipantQvResults(scope);
        const hidden = [
            { kind: "mapping", label: "New Mapping title", resultStatus: "hidden" },
            { kind: "linked_mapping_question", label: "New wording", resultStatus: "hidden" },
        ];
        expect(Dto.participantQvResultsResponse.parse(restricted)).toMatchObject({
            status: "ready",
            participantCount: 3,
            defaultPluralOptionId: optionId,
            pluralRankings: [{
                label: "With Mapping",
                sources: hidden,
                items: [
                    { itemSlugId: rawItems[1].itemSlugId, rank: 1, netHundredths: 225 },
                    { itemSlugId: rawItems[0].itemSlugId, rank: 2, netHundredths: 0 },
                ],
            }, { label: "District only", sources: [{ kind: "unavailable" }] }],
        });
        expect(await fetchQvResults(scope)).not.toHaveProperty("pluralRankings");
        await db.insert(schema.rankingItemTable).values({
            conversationId: conversation.id,
            slugId: rawItems[1].itemSlugId,
            isSeed: true,
            moderation: "hide",
        });
        const moderated = await fetchParticipantQvResults(scope);
        if (moderated.status !== "ready") throw new Error("Missing tally");
        const visibleRanking = [{ itemSlugId: rawItems[0].itemSlugId, rank: 1 }];
        expect(moderated.items).toMatchObject(visibleRanking);
        expect(moderated.pluralRankings?.[0]?.items).toMatchObject(visibleRanking);
        await db.update(schema.conversationTable).set({ isClosed: true })
            .where(polisRow);
        const published = Dto.participantQvResultsResponse.parse(await fetchParticipantQvResults(scope));
        if (published.status !== "ready") throw new Error("Missing tally");
        expect(published.pluralRankings?.map(({sources}) => sources)).toEqual([[
            { kind: "mapping", label: "Source Mapping", resultStatus: "available", coverage: "complete", mapping: {
                checkpointAt: view.createdAt.toISOString(), inputMode: "live", groupCount: 2,
            } },
            { kind: "linked_mapping_question", label: "District", resultStatus: "available", coverage: "complete",
                question: { semanticVersion: 1, revision: 1, options: ["East", "West"] } },
        ], [{ kind: "unavailable" }]]);
        await db.update(schema.conversationTable).set({ communityResultsVisibility: "facilitators_only" }).where(polisRow);
        const hiddenAgain = await fetchParticipantQvResults(scope);
        if (hiddenAgain.status !== "ready") throw new Error("Missing tally");
        expect(hiddenAgain.pluralRankings?.[0]?.sources).toEqual(hidden);
        expect(hiddenAgain.pluralRankings?.[0]?.items).toEqual(published.pluralRankings?.[0]?.items);
        await db.update(schema.conversationTable).set({ isIndexed: false }).where(polisRow);
        const unlisted = await fetchParticipantQvResults(scope);
        if (unlisted.status !== "ready") throw new Error("Missing tally");
        expect(unlisted.pluralRankings?.[0]?.sources).toEqual([{kind:"unavailable"}, {kind:"unavailable"}]);
        const userId = randomUUID();
        await db.insert(schema.userTable).values({ id: userId, username: randomUUID().slice(0, 8) });
        await grantManagement({ projectId: conversation.projectId, userId });
        expect(await fetchManagedQvResults({ ...scope, userId })).toMatchObject({
            pluralRankings: [{ sources: [
                { kind: "mapping", resultStatus: "available", mapping: {groupCount: 2} },
                { label: "District", coverage: "complete" },
            ] }, { sources: [{ label: "District", coverage: "undisclosed" }] }],
        });
        await db.update(schema.conversationTable).set({ communityResultsVisibility: "everyone", isIndexed: true }).where(polisRow);
        await db.update(schema.conversationViewSnapshotTable).set({ participantCount: 12, totalParticipantCount: 12 })
            .where(eq(schema.conversationViewSnapshotTable.id, view.id));
        await db.update(schema.opinionGroupTable).set({numUsers: 6})
            .where(eq(schema.opinionGroupTable.candidateId, candidate.id));
        await db.update(schema.conversationLinkTable).set({ sourceConversationId: null })
            .where(eq(schema.conversationLinkTable.targetConversationId, conversation.id));
        const detached = await fetchParticipantQvResults(scope);
        if (detached.status !== "ready") throw new Error("Missing tally");
        expect(detached.pluralRankings?.[0]?.sources).toEqual([
            { kind: "mapping", label: "Source Mapping", resultStatus: "available", mapping: {
                checkpointAt: view.createdAt.toISOString(), inputMode: "live", groupCount: 2, participantCount: 12,
                groups: [{key:"A",participantCount:6},{key:"B",participantCount:6}],
            } },
            { kind: "unavailable" },
        ]);
        await db.update(schema.qvPluralMappingInputTable).set({candidateId:null})
            .where(eq(schema.qvPluralMappingInputTable.batchId, batch.id));
        const missing = await fetchParticipantQvResults(scope);
        if (missing.status !== "ready") throw new Error("Missing tally");
        expect(missing.pluralRankings?.[0]?.sources[0]).toEqual({
            kind: "mapping", label: "New Mapping title", resultStatus: "unavailable",
        });
        await db.update(schema.conversationTable)
            .set({ communityResultsVisibility: "facilitators_only" })
            .where(eq(schema.conversationTable.id, conversation.id));
        await expect(fetchParticipantQvResults(scope)).resolves.toEqual({
            status: "restricted",
            reason: "facilitators_only",
        });
    });

    it("commits Plural settings, only confirmed source closes and the attempt receipt together", async ({
        onTestFinished,
    }) => {
        const { conversation } = await fixture();
        const userId = randomUUID();
        const { projectId, slugId: conversationSlugId } = conversation;
        const scope = { db, userId, conversationSlugId };
        await db
            .insert(schema.userTable)
            .values({ id: userId, username: randomUUID().slice(0, 8) });
        await grantManagement({ projectId, userId });
        const createPolisConversation = async () => {
            const [polisConfig] = await db
                .insert(schema.polisConversationConfigTable)
                .values({})
                .returning();
            const [polis] = await db
                .insert(schema.conversationTable)
                .values({
                    projectId,
                    slugId: randomUUID().slice(0, 8),
                    polisConfigId: polisConfig.id,
                    communityResultsVisibility: "facilitators_only",
                })
                .returning();
            const [content] = await db
                .insert(schema.conversationContentTable)
                .values({
                    conversationId: polis.id,
                    title: "Same title",
                })
                .returning();
            await db
                .update(schema.conversationTable)
                .set({ currentContentId: content.id })
                .where(eq(schema.conversationTable.id, polis.id));
            return polis;
        };
        const linked = await createPolisConversation();
        const selected = await createPolisConversation();
        const other = await createPolisConversation();
        await db.insert(schema.conversationLinkTable).values({
            targetConversationId: conversation.id,
            sourceConversationId: linked.id,
            sourceTypeAtPublish: "polis",
            sourceTitleAtPublish: "Same title",
        });
        const { currentQuestionSources } = await setSurveyConfigForConversation({
            db, conversationId: linked.id, conversationSlugId: linked.slugId, now: new Date(),
            sourceLanguageMetadata: {
                sourceLanguageCode: null, sourceRawLanguageCode: null,
                sourceLanguageProvider: null, sourceLanguageConfidence: null,
            },
            surveyConfig: { questions: [{
                questionText: "District", questionType: "choice", choiceDisplay: "list",
                displayOrder: 0, isRequired: false, isPublicAggregateSuppressionEnabled: false,
                constraints: { type: "choice", minSelections: 1, maxSelections: 1 },
                options: [{ optionText: "North", displayOrder: 0 }, { optionText: "South", displayOrder: 1 }],
            }] },
        });
        const question = first(currentQuestionSources);

        const read = async () =>
            Dto.qvPluralConfiguration.parse(
                await manageQvPlural({ ...scope, action: { kind: "read" } }),
            );
        const before = await read();
        const [district] = before.availableSources;
        expect(district).toMatchObject({
            source: {
                kind: "linked_mapping_question",
                questionSlugId: question.questionSlugId,
            },
            mapping: { conversationSlugId: linked.slugId, canClose: true },
            question: { revision: 1, semanticVersion: 1 },
        });
        const optionId = randomUUID();
        const saveId = randomUUID();
        const initial = Dto.saveQvPluralConfiguration.parse({
            conversationSlugId,
            expectedRevision: 0,
            expectedSourceVersion: before.sourceVersion,
            saveId,
            enabled: true,
            closeMappingSlugIds: [],
            choices: [
                {
                    kind: "new",
                    optionId,
                    label: "By district",
                    sources: [district.source],
                },
            ],
        });
        const voteBuffer = createVoteBufferMock();
        const api = Fastify();
        onTestFinished(async () => {
            await api.close();
        });
        api.setValidatorCompiler(validatorCompiler);
        api.setSerializerCompiler(serializerCompiler);
        api.register(qvRoutes, {
            prefix: "/api/v1",
            db,
            voteBuffer,
            auth: {
                requireAuthenticatedUserId: async () => userId,
                optionalDevice: vi.fn(),
                verifyUcan: vi.fn(),
            },
            localizedReader: vi.fn(),
            getContentDisplayLanguagePreferences: vi.fn(),
            getDisplayContentPreferencesForConversation: vi.fn(),
        });
        const save = async (payload: typeof initial) =>
            await api.inject({
                method: "POST",
                url: "/api/v1/conversation/management/qv/plural/save",
                payload,
            });
        const outcome = async (id: string) =>
            await publishedActivitySaveOutcome({
                db,
                userId,
                request: { conversationSlugId, saveId: id },
            });
        expect(
            (await save({ ...initial, closeMappingSlugIds: [other.slugId] }))
                .statusCode,
        ).toBe(409);
        expect(await outcome(saveId)).toEqual({ saved: false });
        const moderation = schema.conversationModerationTable;
        await db.insert(moderation).values({
            conversationId: conversation.id,
            authorId: userId,
            moderationAction: "lock",
            moderationReason: "spam",
            moderationExplanation: "Locked after the editor loaded",
        });
        expect((await save(initial)).statusCode).toBe(403);
        expect(await outcome(saveId)).toEqual({ saved: false });
        await db
            .update(moderation)
            .set({ deletedAt: new Date() })
            .where(eq(moderation.conversationId, conversation.id));
        const settingsOnly = Dto.qvPluralConfiguration.parse(
            (await save(initial)).json(),
        );
        expect(settingsOnly).toMatchObject({
            revision: 1,
            closedMappingSlugIds: [],
        });
        expect(await outcome(saveId)).toEqual({ saved: true });
        const attempt = {
            ...initial,
            expectedRevision: 1,
            expectedSourceVersion: settingsOnly.sourceVersion,
            choices: [
                { kind: "existing" as const, optionId, label: "By district" },
            ],
            closeMappingSlugIds: [linked.slugId],
        };
        // A duplicate receipt fails *after* the close. Both writes and the outbox roll back.
        expect((await save(attempt)).statusCode).toBe(409);
        expect(await read()).toMatchObject({
            revision: 1,
            availableSources: settingsOnly.availableSources,
        });
        expect(voteBuffer.flush).not.toHaveBeenCalled();
        const newId = randomUUID();
        await db
            .update(schema.conversationTable)
            .set({ voteBufferEpoch: randomUUID() })
            .where(eq(schema.conversationTable.id, linked.id));
        expect((await save({ ...attempt, saveId: newId })).statusCode).toBe(
            409,
        );
        expect(await outcome(newId)).toEqual({ saved: false });
        const reviewed = await read();
        const confirmed = {
            ...attempt,
            saveId: newId,
            expectedSourceVersion: reviewed.sourceVersion,
            closeMappingSlugIds: [linked.slugId, selected.slugId],
            choices: [
                ...attempt.choices,
                {
                    kind: "new" as const,
                    optionId: randomUUID(),
                    label: "By opinion group",
                    sources: [
                        {
                            kind: "mapping" as const,
                            conversationSlugId: selected.slugId,
                        },
                    ],
                },
            ],
        };
        expect((await save({ ...confirmed, enabled: false })).statusCode).toBe(
            400,
        );
        voteBuffer.flush.mockRejectedValueOnce(new Error("Flush interrupted"));
        const final = Dto.qvPluralConfiguration.parse(
            (await save(confirmed)).json(),
        );
        expect(final).toMatchObject({
            revision: 2,
            closedMappingSlugIds: [linked.slugId, selected.slugId],
        });
        expect(
            final.availableSources
                .filter(({ mapping }) => mapping?.canClose)
                .map(({ mapping }) => mapping?.conversationSlugId),
        ).toEqual([other.slugId]);
        expect(voteBuffer.flush).toHaveBeenCalledOnce();
        expect(await outcome(newId)).toEqual({ saved: true });
        expect(await outcome(saveId)).toEqual({ saved: true });
        expect(
            await publishedActivitySaveOutcome({
                db,
                userId,
                request: { conversationSlugId: linked.slugId, saveId: newId },
            }),
        ).toEqual({ saved: false });
        expect(
            await db.$count(
                schema.qvPluralBatchTable,
                eq(schema.qvPluralBatchTable.conversationId, conversation.id),
            ),
        ).toBe(0);
        const events = await db
            .select()
            .from(schema.realtimeEventOutboxTable)
            .where(
                eq(
                    schema.realtimeEventOutboxTable.eventType,
                    "conversation_settings_updated",
                ),
            );
        expect(
            events.filter(
                ({ payload }) =>
                    typeof payload === "object" &&
                    payload !== null &&
                    "conversationSlugId" in payload &&
                    payload.conversationSlugId === linked.slugId,
            ),
        ).toHaveLength(1);
        // A retained survey source must not follow a new semantic version,
        // even when the owner remains linked and an editor refreshes Settings.
        await db
            .update(schema.conversationTable)
            .set({ isClosed: false, voteBufferEpoch: randomUUID() })
            .where(eq(schema.conversationTable.id, linked.id));
        await db
            .update(schema.surveyQuestionTable)
            .set({ currentSemanticVersion: 2 })
            .where(eq(schema.surveyQuestionTable.id, question.questionId));
        const changed = await read();
        expect(changed.choices[0].sources).toEqual([{ kind: "unavailable" }]);
        const stale = {
            ...attempt,
            saveId: randomUUID(),
            expectedRevision: 2,
            expectedSourceVersion: changed.sourceVersion,
        };
        expect((await save(stale)).statusCode).toBe(409);
        expect(await outcome(stale.saveId)).toEqual({ saved: false });
        await db
            .update(schema.organizationMembershipTable)
            .set({ deletedAt: new Date() })
            .where(eq(schema.organizationMembershipTable.userId, userId));
        expect(
            (await save({ ...stale, closeMappingSlugIds: [] })).statusCode,
        ).toBe(403);
    });

    it("pins the preference revision committed while a ranking waits for its Polis source", async () => {
        const { conversation, polis } = await rankingFixture();
        const userId = randomUUID();
        await db
            .insert(schema.userTable)
            .values({ id: userId, username: randomUUID().slice(0, 8) });
        await grantManagement({ projectId: conversation.projectId, userId });
        const conversationSlugId = conversation.slugId;
        const scope = { db, userId, conversationSlugId };
        const before = await manageQvPlural({
            ...scope,
            action: { kind: "read" },
        });
        await manageQvPlural({
            ...scope,
            action: {
                kind: "save",
                voteBuffer: createVoteBufferMock(),
                request: Dto.saveQvPluralConfiguration.parse({
                    conversationSlugId,
                    expectedRevision: 0,
                    expectedSourceVersion: before.sourceVersion,
                    saveId: randomUUID(),
                    enabled: true,
                    closeMappingSlugIds: [],
                    choices: [
                        {
                            kind: "new",
                            optionId: randomUUID(),
                            label: "Opinion groups",
                            sources: [first(before.availableSources).source],
                        },
                    ],
                }),
            },
        });
        const request = {
            conversationSlugId,
            requestId: randomUUID(),
            expectedRevision: 1,
        };
        const submit = () =>
            manageQvPlural({ ...scope, action: { kind: "submit", request } });
        const { pending } = await db.transaction(async (tx) => {
            const source = schema.conversationTable;
            await tx
                .select({ id: source.id })
                .from(source)
                .where(eq(source.id, polis.conversation.id))
                .for("update");
            const pending = submit();
            await waitForBlockedQueries({ db, databaseName });
            const config = schema.polisConversationConfigTable;
            await tx
                .update(config)
                .set({
                    preferredOpinionGroupCount: 2,
                    facilitatorPreferenceRevision: 1,
                })
                .where(eq(config.id, polis.config.id));
            return { pending };
        });
        await pending;
        await submit();
        const pin = schema.qvPluralMappingInputTable;
        const rows = await db
            .select()
            .from(pin)
            .where(eq(pin.mappingConversationId, polis.conversation.id));
        expect(rows).toMatchObject([
            {
                viewSnapshotId: polis.view.id,
                candidateId: polis.candidate.id,
                checkedPreferenceRevision: 1,
            },
        ]);
    });

    it("accepts Plural recalculation only for the exact requested Live capture", async () => {
        const { conversation, snapshot } = await fixture({ empty: true });
        if (conversation.closedFinalizedAt === null) throw new Error("Missing close");
        const { id: conversationId, projectId, slugId: conversationSlugId } = conversation;
        const userId = randomUUID();
        await db.insert(schema.userTable).values({ id: userId, username: randomUUID().slice(0, 8) });
        await grantManagement({ projectId, userId });
        const close = first(await db.insert(schema.conversationAnalysisCloseTable).values({
            conversationId,
            closeEpoch: conversation.voteBufferEpoch,
            sourceRevision: 1,
            finalizedAt: conversation.closedFinalizedAt,
        }).returning());
        const questionId = randomUUID();
        const originalQuestion = {
            id:questionId,prompt:"District",required:false,isPublicAggregateSuppressionEnabled:false,
            multiple:false as const,minSelections:1 as const,
            options:[{id:randomUUID(),label:"East"},{id:randomUUID(),label:"West"}],
        };
        await db.transaction(tx=>publishProjectQuestions({db:tx,projectId,revision:1,survey:{questions:[originalQuestion]},now:new Date()}));
        const [content]=await db.select({sourceVersion:schema.surveyQuestionContentTable.publicId,id:schema.surveyQuestionTable.id})
          .from(schema.surveyQuestionTable).innerJoin(schema.surveyQuestionContentTable,eq(schema.surveyQuestionContentTable.id,schema.surveyQuestionTable.currentContentId))
          .where(eq(schema.surveyQuestionTable.projectQuestionId,questionId));
        const labels=await db.select().from(schema.surveyQuestionOptionTable).where(eq(schema.surveyQuestionOptionTable.surveyQuestionId,content.id)).orderBy(schema.surveyQuestionOptionTable.displayOrder);
        const optionId = randomUUID();
        await db.insert(schema.prioritizationRankingOptionTable).values({
            id: optionId, conversationId, rankingRule: "qv_cocm_v1",
        });
        await expect(
            db.insert(schema.prioritizationRankingSourceTable).values({
                conversationId, optionId, position: 0,
                activityQuestionId: content.id, semanticVersion: 1,
            }),
        ).rejects.toMatchObject({
            cause: { code: "23514", constraint_name: "ranking_source_activity_question_scope" },
        });
        await db.insert(schema.prioritizationRankingSourceTable).values({
            conversationId, optionId, position: 0, projectId,
            projectQuestionId: questionId, semanticVersion: 1,
        });
        await db.insert(schema.prioritizationRankingChoiceTable).values({
            conversationId, optionId, revision: 1, position: 0,
            label: "By district",
        });
        await db.insert(schema.prioritizationRankingConfigTable).values({
            conversationId, revision: 1, defaultOptionId: optionId,
        });
        await setClosedAnalysisInputMode({
            db, userId,
            request: { conversationSlugId, closeId: close.id, selectionRevision: 0, inputMode: "live" },
        });
        const scope = { db, userId, conversationSlugId };
        const submit = async (requestId: string) => await manageQvPlural({
            ...scope,
            action: { kind: "submit", request: { conversationSlugId, requestId, expectedRevision: 1 } },
        });
        const original = randomUUID();
        await submit(original);
        const batch = schema.qvPluralBatchTable;
        const ready = first(await db.update(batch).set({ status: "ready" })
            .where(eq(batch.requestId, original)).returning());
        await db.insert(schema.qvPluralResultTable).values({
            batchId: ready.id, optionId, snapshotId: snapshot.id, inputMode: "live",
            sourceVersions: [{ kind: "project_question", questionId, semanticVersion: 1, protected: false,
                sourceVersion: content.sourceVersion,optionContentIds:labels.map(o=>o.currentContentId), revision: 1 }],
            coverage: { by_source: ["no_ballots"] },
        });
        await db.transaction(tx=>publishProjectQuestions({
            db:tx,projectId,revision:2,now:new Date(),
            survey:{questions:[{
                ...originalQuestion,prompt:"Today's district",
                options:originalQuestion.options.map(o=>({...o,label:`District: ${o.label}`})),
            }]},
        }));
        await db.transaction(async (tx) => {
            await refreshClosedQvLiveInputs({ db: tx, conversationIds: [conversationId] });
        });
        expect(await fetchParticipantQvResults(scope)).toMatchObject({
            refreshStatus: "calculating",
            pluralRankings: [{ sources: [{ label: "District", coverage: "no_ballots",
                question: { semanticVersion: 1, revision: 1, options: ["East", "West"] } }] }],
        });
        expect(await manageQvPlural({ ...scope, action: { kind: "read" } })).toMatchObject({
            canSubmit: false,
        });
        await expect(submit(randomUUID())).rejects.toMatchObject({ statusCode: 409 });

        // Publish the requested generation as the tally worker does.
        const work = first(await db.select().from(schema.qvCalculationTable).where(and(
            eq(schema.qvCalculationTable.conversationId, conversationId),
            eq(schema.qvCalculationTable.generation, 2),
        )));
        const next = await db.transaction(async (tx) => {
            const capture = await stageResult({ writer: tx, calculationId: work.id, participantCount: 1 });
            await tx.update(schema.qvCalculationStateTable).set({ currentCalculationId: work.id })
                .where(eq(schema.qvCalculationStateTable.conversationId, conversationId));
            await tx.update(schema.conversationAnalysisCloseTable).set({ servedResultRevision: 2 })
                .where(eq(schema.conversationAnalysisCloseTable.id, close.id));
            return capture;
        });
        const report = await fetchParticipantQvResults(scope);
        expect(report).toMatchObject({ status: "ready", calculationId: work.id });
        expect(report).not.toHaveProperty("pluralRankings");
        await expect(submit(original)).rejects.toMatchObject({ statusCode: 409 });
        const replacement = randomUUID();
        await submit(replacement);
        expect(await submit(replacement)).toMatchObject({ batchStatus: "queued", latestRequestId: replacement });
        await expect(submit(randomUUID())).rejects.toMatchObject({ statusCode: 409 });
        expect(await db.select().from(batch).where(eq(batch.closeId, close.id)).orderBy(batch.id))
            .toMatchObject([
                { snapshotId: snapshot.id, status: "ready" },
                { snapshotId: next.id, status: "queued", inputMode: "live" },
            ]);
    });

    async function addLiveItem(f: Awaited<ReturnType<typeof fixture>>) {
        const frozen = first(
            await db
                .select()
                .from(schema.qvInputItemTable)
                .where(eq(schema.qvInputItemTable.snapshotId, f.snapshot.id)),
        );
        const item = first(
            await db
                .insert(schema.rankingItemTable)
                .values({
                    slugId: frozen.itemSlugId,
                    conversationId: f.conversation.id,
                    position: frozen.position,
                    isSeed: true,
                })
                .returning(),
        );
        const source = first(
            await db
                .insert(schema.rankingItemContentTable)
                .values({
                    publicId: frozen.sourceVersion,
                    rankingItemId: item.id,
                    title: frozen.title,
                    body: frozen.body,
                    bodyPlainText: frozen.body,
                    content: "<p>Frozen document</p>",
                    contentPlainText: "Frozen document",
                    conversationContentId: f.content.id,
                    sourceLanguageCode: "en",
                })
                .returning(),
        );
        await db
            .update(schema.rankingItemTable)
            .set({ currentContentId: source.id })
            .where(eq(schema.rankingItemTable.id, item.id));
        return { item, source, frozen };
    }

    it("localizes the accepted item revision, never a newer working edit or redacted snapshot", async () => {
        const f = await fixture();
        await enableFrenchTranslation(f.conversation.projectId);
        const { item, source, frozen } = await addLiveItem(f);
        const newer = first(
            await db
                .insert(schema.rankingItemContentTable)
                .values({
                    rankingItemId: item.id,
                    title: "Newer working edit",
                    conversationContentId: source.conversationContentId,
                    sourceLanguageCode: "en",
                })
                .returning(),
        );
        await db
            .update(schema.rankingItemTable)
            .set({ currentContentId: newer.id })
            .where(eq(schema.rankingItemTable.id, item.id));
        await db.insert(schema.rankingItemContentTranslationTable).values({
            rankingItemContentId: source.id,
            displayLanguageCode: "fr",
            translatedTitle: "Ancienne proposition traduite",
            translatedBodyHtml: "Ancienne description traduite",
            translatedBodyPlainText: "Ancienne description traduite",
            sourceLanguageCode: "en",
        });
        const params = {
            db,
            conversationSlugId: f.conversation.slugId,
            displayPreferences: {
                kind: "localized" as const,
                displayLanguage: "fr" as const,
                spokenLanguages: ["fr" as const],
            },
        };
        const result = await fetchQvResults(params);
        expect(result).toMatchObject({
            status: "ready",
            calculationId: f.calculation.id,
            participantCount: 3,
            items: expect.arrayContaining([
                expect.objectContaining({
                    itemSlugId: frozen.itemSlugId,
                    sourceVersion: frozen.sourceVersion,
                    displayContent: {
                        sourceVersion: frozen.sourceVersion,
                        status: "available",
                        mode: "translated",
                        content: {
                            content:
                                "<div><strong>Ancienne proposition traduite</strong></div>Ancienne description traduite",
                        },
                        translationControl: expect.objectContaining({
                            status: "completed",
                        }),
                    },
                    netUnits: 2,
                }),
            ]),
        });
        expect(JSON.stringify(result)).not.toContain("Newer working edit");
        // A localized report can have a different display language from the
        // account. Only the spoken languages affect its default variant.
        const userId = randomUUID();
        await db.insert(schema.userTable).values({ id: userId, username: userId.slice(0, 8) });
        await db.insert(schema.userDisplayLanguageTable).values({ userId, languageCode: "de" });
        const availability = createContentTranslationAvailabilityService(db);
        const localizedItem = async () => {
            const report = await fetchParticipantQvResults({
                ...params,
                displayPreferences: {
                    kind: "localized",
                    ...(await availability.getContentDisplayLanguagePreferences({
                        personalizationUserId: userId,
                        headerDisplayLanguage: "fr",
                        displayLanguageSource: "request",
                    })),
                },
            });
            if (report.status !== "ready") throw new Error("Expected published QV results");
            return report.items.find((row) => row.itemSlugId === frozen.itemSlugId)?.displayContent;
        };
        expect(await localizedItem()).toMatchObject({ mode: "translated" });
        await db.insert(schema.userSpokenLanguagesTable).values({ userId, languageCode: "en" });
        expect(await localizedItem()).toMatchObject({
            mode: "original",
            translationControl: { alternateMode: "translated" },
        });
        await db.update(schema.projectTable).set({ dynamicTranslationEnabled: false })
            .where(eq(schema.projectTable.id, f.conversation.projectId));
        expect(await localizedItem()).toMatchObject({ mode: "original", translationControl: null });
        await db.update(schema.projectTable).set({ dynamicTranslationEnabled: true })
            .where(eq(schema.projectTable.id, f.conversation.projectId));
        await db
            .update(schema.qvInputItemTable)
            .set({ content: "<p>Captured document</p>" })
            .where(
                eq(schema.qvInputItemTable.sourceVersion, frozen.sourceVersion),
            );
        const mismatched = await fetchQvResults(params);
        expect(mismatched).toMatchObject({
            status: "ready",
            items: expect.arrayContaining([
                expect.objectContaining({
                    itemSlugId: frozen.itemSlugId,
                    displayContent: {
                        sourceVersion: frozen.sourceVersion,
                        status: "available",
                        mode: "original",
                        content: { content: "<p>Captured document</p>" },
                        translationControl: null,
                    },
                    netUnits: 2,
                }),
            ]),
        });
        expect(JSON.stringify(mismatched)).not.toContain("Ancienne");
        await db
            .update(schema.qvInputItemTable)
            .set({ content: source.content })
            .where(
                eq(schema.qvInputItemTable.sourceVersion, frozen.sourceVersion),
            );
        expect(await fetchQvResults(params)).toEqual(result);
        await db
            .update(schema.qvInputItemTable)
            .set({ title: "", body: null, content: null })
            .where(eq(schema.qvInputItemTable.snapshotId, f.snapshot.id));
        const redacted = await fetchQvResults(params);
        expect(JSON.stringify(redacted)).not.toContain("Ancienne");
        expect(JSON.stringify(redacted)).not.toContain("Frozen");
    });

    it("applies a seed takedown to both served populations without revising their evidence", async () => {
        const { conversation, snapshot } = await fixture();
        const read = { db, conversationSlugId: conversation.slugId };
        const catalogue = await db
            .select()
            .from(schema.qvInputItemTable)
            .where(eq(schema.qvInputItemTable.snapshotId, snapshot.id))
            .orderBy(schema.qvInputItemTable.position);
        const hidden = first(catalogue);
        const other = first(catalogue.slice(1));
        const totals = schema.qvResultItemTable;
        await db
            .update(totals)
            .set({ rank: 2, supportUnits: 2, netUnits: 1 })
            .where(
                and(
                    eq(totals.snapshotId, snapshot.id),
                    eq(totals.itemSlugId, other.itemSlugId),
                ),
            );
        const item = first(
            await db
                .insert(schema.rankingItemTable)
                .values({
                    conversationId: conversation.id,
                    slugId: hidden.itemSlugId,
                    isSeed: true,
                })
                .returning(),
        );
        const parent = first(
            await db
                .select()
                .from(schema.conversationContentTable)
                .where(
                    eq(
                        schema.conversationContentTable.conversationId,
                        conversation.id,
                    ),
                ),
        );
        const content = {
            rankingItemId: item.id,
            conversationContentId: parent.id,
            title: hidden.title,
            body: hidden.body,
            bodyPlainText: hidden.body,
            content: "Closing statement",
            contentPlainText: "Closing statement",
        };
        await db
            .insert(schema.rankingItemContentTable)
            .values({ ...content, publicId: hidden.sourceVersion });
        const edit = first(
            await db
                .insert(schema.rankingItemContentTable)
                .values({ ...content, title: "Working edit" })
                .returning(),
        );
        await db
            .update(schema.rankingItemTable)
            .set({ currentContentId: edit.id })
            .where(eq(schema.rankingItemTable.id, item.id));
        const translation = () =>
            requestContentTranslation({
                db,
                valkey: undefined,
                queueScript: new Script(""),
                subject: {
                    kind: "ranking_item",
                    conversationSlugId: conversation.slugId,
                    itemSlugId: hidden.itemSlugId,
                    sourceVersion: hidden.sourceVersion,
                },
                targetLanguageCode: "fr",
                requestMode: "read_existing",
                requesterIsSiteModerator: false,
                now: new Date(),
                log: pino({ enabled: false }),
                beforeQueueTranslationWork: async () => {
                    throw new Error("Unexpected enqueue");
                },
            });
        const live = await requestCorrection({
            conversationId: conversation.id,
        });
        await expect(translation()).resolves.toBeDefined();
        await stageResult({
            writer: db,
            calculationId: live.id,
            participantCount: 2,
            itemSlugs: catalogue.map((row) => row.itemSlugId),
        });
        // A ready but unactivated replacement is not a publishable legacy fallback.
        await expect(translation()).resolves.toBeUndefined();
        await db
            .update(schema.qvCalculationStateTable)
            .set({ currentCalculationId: live.id })
            .where(
                eq(
                    schema.qvCalculationStateTable.conversationId,
                    conversation.id,
                ),
            );
        if (conversation.closedFinalizedAt === null)
            throw new Error("Missing finalized close");
        const close = first(
            await db
                .insert(schema.conversationAnalysisCloseTable)
                .values({
                    conversationId: conversation.id,
                    closeEpoch: conversation.voteBufferEpoch,
                    sourceRevision: 1,
                    finalizedAt: conversation.closedFinalizedAt,
                })
                .returning(),
        );
        const userId = randomUUID();
        await db
            .insert(schema.userTable)
            .values({ id: userId, username: userId.slice(0, 20) });
        const moderate = (action: "move" | "hide" | "restore") =>
            moderateRankingItem({
                db,
                userId,
                method: "qv",
                valkey: undefined,
                request: {
                    conversationSlugId: conversation.slugId,
                    itemSlugId: item.slugId,
                    reason: "Platform rules",
                    action,
                },
            });
        await expect(translation()).resolves.toBeDefined();
        await expect(moderate("hide")).rejects.toMatchObject({
            statusCode: 403,
        });
        await db
            .update(schema.userTable)
            .set({ isSiteModerator: true })
            .where(eq(schema.userTable.id, userId));
        await expect(moderate("move")).rejects.toMatchObject({
            statusCode: 403,
        });
        await moderate("hide");
        await moderate("hide");
        const history = (viewer?: string) =>
            readRankingItemModerationHistory({
                db,
                userId: viewer,
                method: "qv",
                request: { conversationSlugId: conversation.slugId },
            });
        expect((await history()).items).toEqual([]);
        expect((await history(userId)).items).toMatchObject([
            { itemSlugId: item.slugId, action: "hide" },
        ]);
        await db
            .update(schema.userTable)
            .set({ isDeleted: true })
            .where(eq(schema.userTable.id, userId));
        expect((await history(userId)).items).toEqual([]);
        await expect(moderate("restore")).rejects.toMatchObject({
            statusCode: 403,
        });
        await db
            .update(schema.userTable)
            .set({ isDeleted: false })
            .where(eq(schema.userTable.id, userId));
        await expect(translation()).resolves.toBeUndefined();
        await expect(fetchQvResults(read)).resolves.toMatchObject({
            participantCount: 3,
            items: [{ itemSlugId: other.itemSlugId, netUnits: 1, rank: 1 }],
        });
        await db
            .update(schema.conversationAnalysisCloseTable)
            .set({
                selectedInputMode: "live",
                servedInputMode: "live",
                requestedResultRevision: 2,
                servedResultRevision: 2,
            })
            .where(eq(schema.conversationAnalysisCloseTable.id, close.id));
        await expect(fetchQvResults(read)).resolves.toMatchObject({
            participantCount: 2,
            items: [{ itemSlugId: other.itemSlugId, netUnits: 1, rank: 1 }],
        });
        await moderate("restore");
        await expect(translation()).resolves.toBeUndefined(); // Closing's version is no longer served.
        await expect(fetchQvResults(read)).resolves.toMatchObject({
            participantCount: 2,
            items: [
                { netUnits: 1, rank: 1 },
                { netUnits: 1, rank: 1 },
            ],
        });
        await db
            .update(schema.rankingItemTable)
            .set({ currentContentId: null, deletedAt: new Date() })
            .where(eq(schema.rankingItemTable.id, item.id));
        const redacted = await fetchQvResults(read);
        expect(redacted).toMatchObject({
            items: expect.arrayContaining([
                expect.objectContaining({
                    itemSlugId: item.slugId,
                    netUnits: 1,
                    displayContent: {
                        status: "available",
                        mode: "original",
                        sourceVersion: expect.any(String),
                        content: { content: "" },
                        translationControl: null,
                    },
                }),
            ]),
        });
    });

    it("does not expose retained results after the owning project is deleted", async () => {
        const f = await fixture();
        await db
            .update(schema.projectTable)
            .set({ deletedAt: new Date() })
            .where(eq(schema.projectTable.id, f.conversation.projectId));
        await expect(
            fetchQvResults({
                db,
                conversationSlugId: f.conversation.slugId,
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
    });

    it.each(["queued", "running", "failed"] as const)(
        "keeps one coherent accepted result during a %s correction",
        async (status) => {
            const f = await fixture();
            const accepted = await fetchQvResults({
                db,
                conversationSlugId: f.conversation.slugId,
            });
            await requestCorrection({
                conversationId: f.conversation.id,
                status,
            });
            const result = await fetchQvResults({
                db,
                conversationSlugId: f.conversation.slugId,
            });
            expect(result).toEqual({
                ...accepted,
                generation: 2,
                refreshStatus: status === "failed" ? "failed" : "calculating",
            });
            expect(Dto.qvResultsResponse.parse(result)).toEqual(result);
        },
    );

    it("keeps an explicitly empty accepted result through coalesced corrections", async () => {
        const f = await fixture({ empty: true });
        for (const generation of [2, 3])
            await requestCorrection({
                conversationId: f.conversation.id,
                generation,
            });
        expect(
            await fetchQvResults({
                db,
                conversationSlugId: f.conversation.slugId,
            }),
        ).toMatchObject({
            status: "ready",
            generation: 3,
            calculationId: f.calculation.id,
            participantCount: 0,
            items: [],
            refreshStatus: "calculating",
        });
    });

    it.each(["queued", "failed"] as const)(
        "does not use old results during initial finalization (%s)",
        async (status) => {
            const f = await fixture();
            await requestCorrection({
                conversationId: f.conversation.id,
                status,
            });
            await db
                .update(schema.conversationTable)
                .set({ closedFinalizedAt: null, closingTargetRevision: null })
                .where(eq(schema.conversationTable.id, f.conversation.id));
            expect(
                await fetchQvResults({
                    db,
                    conversationSlugId: f.conversation.slugId,
                }),
            ).toEqual({
                status: status === "failed" ? "failed" : "calculating",
                generation: 2,
            });
        },
    );

    it("never carries a fallback across reopening and reclosing", async () => {
        const f = await fixture();
        await requestCorrection({ conversationId: f.conversation.id });
        const params = {
            db,
            conversationSlugId: f.conversation.slugId,
            valkey: undefined,
        };
        await expect(openConversation(params)).rejects.toMatchObject({ statusCode: 422 });
        await addLiveItem(f);
        expect(await openConversation(params)).toEqual({ success: true });
        expect(await fetchQvResults(params)).toEqual({
            status: "open",
            generation: 3,
        });
        const voteBuffer = createVoteBufferMock();
        expect(await closeConversation({ ...params, voteBuffer })).toEqual({
            success: true,
        });
        expect(await fetchQvResults(params)).toEqual({
            status: "calculating",
            generation: 4,
        });
    });

    it.each(["missing_pointer", "wrong_revision", "unready_result"] as const)(
        "rejects an invalid accepted reference (%s)",
        async (defect) => {
            const f = await fixture();
            await requestCorrection({ conversationId: f.conversation.id });
            if (defect === "missing_pointer")
                await db
                    .update(schema.qvCalculationStateTable)
                    .set({ currentCalculationId: null })
                    .where(
                        eq(
                            schema.qvCalculationStateTable.conversationId,
                            f.conversation.id,
                        ),
                    );
            else if (defect === "wrong_revision")
                await db
                    .update(schema.conversationTable)
                    .set({ closingTargetRevision: 2 })
                    .where(eq(schema.conversationTable.id, f.conversation.id));
            else
                await db
                    .update(schema.qvCalculationTable)
                    .set({ status: "failed", readyAt: null })
                    .where(eq(schema.qvCalculationTable.id, f.calculation.id));
            await expect(
                fetchQvResults({
                    db,
                    conversationSlugId: f.conversation.slugId,
                }),
            ).rejects.toMatchObject({ statusCode: 503 });
        },
    );

    it("does not substitute a previous result for an unactivated ready publication", async () => {
        const f = await fixture();
        const work = await requestCorrection({
            conversationId: f.conversation.id,
        });
        await db.transaction(async (tx) => {
            await stageResult({
                writer: tx,
                calculationId: work.id,
                participantCount: 2,
            });
        });
        await expect(
            fetchQvResults({
                db,
                conversationSlugId: f.conversation.slugId,
            }),
        ).rejects.toMatchObject({ statusCode: 503 });
    });

    it("uses current text redaction without changing fallback mathematics", async () => {
        const f = await fixture();
        await requestCorrection({ conversationId: f.conversation.id });
        await db
            .update(schema.qvInputItemTable)
            .set({ title: "", body: null })
            .where(eq(schema.qvInputItemTable.snapshotId, f.snapshot.id));
        const result = await fetchQvResults({
            db,
            conversationSlugId: f.conversation.slugId,
        });
        expect(result).toMatchObject({
            status: "ready",
            participantCount: 3,
            items: [
                { displayContent: { content: { content: "" } }, netUnits: 2 },
                { displayContent: { content: { content: "" } }, netUnits: 2 },
            ],
        });
        expect(JSON.stringify(result)).not.toContain("Frozen");
        await db
            .update(schema.conversationTable)
            .set({ currentContentId: null })
            .where(eq(schema.conversationTable.id, f.conversation.id));
        await expect(
            fetchQvResults({
                db,
                conversationSlugId: f.conversation.slugId,
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
    });

    it("rejects an incomplete accepted aggregate instead of silently dropping its items", async () => {
        const f = await fixture();
        const work = await requestCorrection({
            conversationId: f.conversation.id,
        });
        await db.transaction(async (tx) => {
            await stageResult({
                writer: tx,
                calculationId: work.id,
                participantCount: 2,
                includeResults: false,
            });
            await tx
                .update(schema.qvCalculationStateTable)
                .set({ currentCalculationId: work.id })
                .where(
                    eq(
                        schema.qvCalculationStateTable.conversationId,
                        f.conversation.id,
                    ),
                );
        });
        await expect(
            fetchQvResults({
                db,
                conversationSlugId: f.conversation.slugId,
            }),
        ).rejects.toMatchObject({ statusCode: 503 });
    });

    it("rolls back replacement activation without losing the fallback", async () => {
        const f = await fixture();
        const work = await requestCorrection({
            conversationId: f.conversation.id,
        });
        const before = await fetchQvResults({
            db,
            conversationSlugId: f.conversation.slugId,
        });
        await expect(
            db.transaction(async (tx) => {
                await stageResult({
                    writer: tx,
                    calculationId: work.id,
                    participantCount: 2,
                });
                await tx
                    .update(schema.qvCalculationStateTable)
                    .set({ currentCalculationId: work.id })
                    .where(
                        eq(
                            schema.qvCalculationStateTable.conversationId,
                            f.conversation.id,
                        ),
                    );
                throw new Error("Rollback correction");
            }),
        ).rejects.toThrow("Rollback correction");
        expect(
            await fetchQvResults({
                db,
                conversationSlugId: f.conversation.slugId,
            }),
        ).toEqual(before);
    });

    it("reads references after waiting for atomic replacement, never new counts with old scores", async () => {
        const f = await fixture();
        const work = await requestCorrection({
            conversationId: f.conversation.id,
        });
        const staged = barrier();
        const release = barrier();
        const publishing = db.transaction(async (tx) => {
            await tx
                .select({ id: schema.conversationTable.id })
                .from(schema.conversationTable)
                .where(eq(schema.conversationTable.id, f.conversation.id))
                .for("no key update");
            await stageResult({
                writer: tx,
                calculationId: work.id,
                participantCount: 2,
            });
            await tx
                .update(schema.qvCalculationStateTable)
                .set({ currentCalculationId: work.id })
                .where(
                    eq(
                        schema.qvCalculationStateTable.conversationId,
                        f.conversation.id,
                    ),
                );
            await tx
                .update(schema.conversationTable)
                .set({ closingTargetRevision: 2 })
                .where(eq(schema.conversationTable.id, f.conversation.id));
            staged.resolve();
            await release.promise;
        });
        await staged.promise;
        recordedQueries = [];
        const reading = Promise.allSettled([
            fetchQvResults({
                db,
                conversationSlugId: f.conversation.slugId,
            }),
        ]);
        try {
            await vi.waitFor(() => {
                expect(
                    recordedQueries?.some(
                        (query) =>
                            query.includes('from "conversation"') &&
                            query.includes("for share"),
                    ),
                ).toBe(true);
            });
        } finally {
            release.resolve();
            recordedQueries = undefined;
        }
        await publishing;
        const outcome = first(await reading);
        expect(outcome).toMatchObject({
            status: "fulfilled",
            value: {
                status: "ready",
                generation: 2,
                calculationId: work.id,
                participantCount: 2,
                items: [{ netUnits: 1 }, { netUnits: 1 }],
            },
        });
        if (outcome.status === "fulfilled")
            expect(outcome.value).not.toHaveProperty("refreshStatus");
    });
});
