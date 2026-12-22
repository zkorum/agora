import { and, eq, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { PostgresTransaction } from "../src/shared-backend/db.js";
import {
    lockActiveSurveyParticipant,
    withdrawProjectSurveyResponse,
} from "../src/service/participantProjectSurvey.js";
import { publishProjectQuestions } from "../src/service/survey/definition.js";
import { getEligibleParticipantIdsForAnalysis } from "../src/shared-backend/surveyAnalysis.js";
import { withReplicas } from "drizzle-orm/pg-core";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { readFileSync } from "node:fs";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import {
    contentTranslationWorkTable,
    conversationContentTable,
    conversationTable,
    polisConversationConfigTable,
    projectTable,
    rankingConversationConfigTable,
    opinionTable,
    opinionContentTable,
    surveyAnswerOptionTable,
    surveyAnswerTable,
    surveyExportAnswerTable,
    surveyQuestionContentTranslationTable,
    surveyQuestionOptionContentTranslationTable,
    surveyResponseTable,
    userTable,
    voteTable,
    voteContentTable,
} from "../src/shared-backend/schema.js";
import type {
    SurveyAnswerSubmission,
    SurveyConfig,
} from "../src/shared/types/zod.js";
import { readDbFixtureSql } from "./dbFixture.js";
import { Dto, type SurveyAnswerSaveRequest } from "../src/shared/types/dto.js";
import {
    legacySurveyConfig,
    legacySurveySave,
} from "../src/controller/legacySurvey.js";

process.env.NODE_ENV = "test";
process.env.CORS_ORIGIN_LIST = "http://localhost:9000";
process.env.PEPPERS = Buffer.from("0123456789abcdef0123456789abcdef").toString(
    "base64",
);
process.env.VERIFICATOR_SVC_BASE_URL = "http://localhost:3000";
process.env.TESTCONTAINERS_RYUK_DISABLED ??= "true";

const { participationCheck, deviceOwner } = vi.hoisted(() => ({
    participationCheck: vi.fn(),
    deviceOwner: vi.fn<(didWrite: string) => string>(),
}));
vi.mock(
    import("../src/service/participationGate.js"),
    async (importOriginal) => ({
        ...(await importOriginal()),
        checkConversationParticipation: participationCheck,
    }),
);
const surveyModulePromise = import("../src/service/survey.js");
const participationModulePromise =
    import("../src/service/surveyParticipation.js");
const resultsModulePromise = import("../src/service/surveyResults.js");

const participantId = "00000000-0000-4000-8000-000000000001";
vi.mock("../src/service/gatheringAccess.js", () => ({
    lockGatheringIdentity: async ({
        tx,
        didWrite,
    }: {
        tx: PostgresTransaction;
        didWrite: string;
    }) => {
        const userId = deviceOwner(didWrite);
        await lockActiveSurveyParticipant({ db: tx, userId });
        return { userId, isKnown: true, isRegistered: true, isLoggedIn: true };
    },
}));
const conversationSlugId = "survey01";
const now = new Date("2026-10-10T12:00:00Z");
const sourceLanguageMetadata = {
    sourceLanguageCode: null,
    sourceRawLanguageCode: null,
    sourceLanguageProvider: null,
    sourceLanguageConfidence: null,
};

describe("survey participation and persistence", () => {
    let container: StartedTestContainer;
    let client: postgres.Sql;
    let db: PostgresJsDatabase;
    let conversationId: number;
    const queries: string[] = [];

    beforeAll(async () => {
        container = await new GenericContainer(
            process.env.AGORA_TEST_POSTGRES_IMAGE ?? "postgres:16-alpine",
        )
            .withEnvironment({
                POSTGRES_USER: "postgres",
                POSTGRES_PASSWORD: "postgres",
                POSTGRES_DB: "agora_test",
            })
            .withExposedPorts(5432)
            .start();
        client = postgres({
            host: container.getHost(),
            port: container.getMappedPort(5432),
            database: "agora_test",
            username: "postgres",
            password: "postgres",
        });
        db = drizzle({
            client,
            logger: {
                logQuery: (query) => {
                    queries.push(query);
                },
            },
        });
        await db.execute(sql.raw(readDbFixtureSql("survey-participation.sql")));
        const writeIns = readFileSync(
            new URL(
                "../database/flyway/V0134.1__revoke_survey_write_ins.sql",
                import.meta.url,
            ),
            "utf8",
        );
        const start = writeIns.indexOf(
            "CREATE FUNCTION clear_disabled_activity_write_ins()",
        );
        if (start < 0) throw new Error("Missing write-in triggers");
        const end = writeIns.indexOf(
            "CREATE FUNCTION clear_disabled_project_write_ins()",
        );
        await db.execute(sql.raw(writeIns.slice(start, end)));
        await db.execute(
            sql`ALTER TABLE survey_question ALTER COLUMN id RESTART WITH 40000`,
        );
        await db.execute(
            sql`ALTER TABLE survey_question_option ALTER COLUMN id RESTART WITH 80000`,
        );
        for (const migration of [
            "V0082.1__track_ranking_scoring_inputs.sql",
            "V0089.1__separate_ranking_scoring_invalidations.sql",
            "V0105__exclude_survey_annotations_from_scoring.sql",
            "V0123.4__score_survey_selections_only.sql",
        ]) {
            // The fixture uses current table names, not the pre-rename schema.
            const scoringTriggers = readFileSync(
                new URL(`../database/flyway/${migration}`, import.meta.url),
                "utf8",
            )
                .replaceAll("maxdiff_result_id", "comparison_response_id")
                .replaceAll("maxdiff_result", "comparison_response")
                .replaceAll("maxdiff_comparison", "comparison_answer")
                .replaceAll(
                    "conversation.conversation_type = 'ranking'",
                    "conversation.prioritization_type = 'comparisons'",
                );
            await db.execute(sql.raw(scoringTriggers));
        }
    }, 120_000);

    afterAll(async () => {
        await client?.end({ timeout: 5 });
        await container?.stop();
    }, 120_000);

    beforeEach(async () => {
        await db.execute(sql`TRUNCATE TABLE
            content_translation_work, survey_question_content_translation,
            survey_question_option_content_translation,
            survey_export_answer, survey_answer_option, survey_answer, survey_response,
            survey_question_option_content, survey_question_option,
            survey_question_content, survey_question, survey_config,
            conversation_content, conversation, polis_conversation_config,
            project, "user", realtime_event_outbox_topic, realtime_event_outbox
            , opinion, opinion_content, vote, vote_content
            , ranking_conversation_config
        CASCADE`);
        await db
            .insert(userTable)
            .values({ id: participantId, username: "surveyor" });
        const [project] = await db
            .insert(projectTable)
            .values({
                slug: "survey-project",
                title: "Survey project",
                directoryVisibility: "listed",
            })
            .returning();
        const [polisConfig] = await db
            .insert(polisConversationConfigTable)
            .values({})
            .returning();
        if (project === undefined || polisConfig === undefined)
            throw new Error("Missing fixture project or config");
        const [conversation] = await db
            .insert(conversationTable)
            .values({
                slugId: conversationSlugId,
                projectId: project.id,
                polisConfigId: polisConfig.id,
            })
            .returning();
        if (conversation === undefined)
            throw new Error("Missing fixture conversation");
        conversationId = conversation.id;
        const [content] = await db
            .insert(conversationContentTable)
            .values({ conversationId, title: "Survey participation test" })
            .returning();
        if (content === undefined) throw new Error("Missing fixture content");
        await db
            .update(conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(conversationTable.id, conversationId));
        participateAs(participantId);
    });

    function participateAs(userId: string) {
        deviceOwner.mockReturnValue(userId);
        participationCheck.mockResolvedValue({
            success: true,
            participantId: userId,
            conversationId,
            conversationType: "polis",
            rankingMode: null,
            participationMode: "account_required",
        });
    }

    async function eligible(candidateParticipantIds = [participantId]) {
        return await getEligibleParticipantIdsForAnalysis({
            db,
            conversationId,
            candidateParticipantIds,
        });
    }

    async function withdrawActivity(database = db) {
        const { withdrawSurveyResponse } = await surveyModulePromise;
        return await withdrawSurveyResponse({
            db: database,
            conversationSlugId,
            didWrite: "did:test:survey",
            userAgent: "Vitest",
            now,
            currentDisplayLanguage: "en",
            skipEmailUpdateConsent: false,
            getEmailUpdateOnboardingAction: async () => undefined,
        });
    }

    async function configure({
        questionCount = 1,
        maxSelections = 1,
        optionalQuestion = false,
        allowsText = true,
    }: {
        questionCount?: number;
        maxSelections?: number;
        optionalQuestion?: boolean;
        allowsText?: boolean;
    } = {}) {
        const { setSurveyConfigForConversation } = await surveyModulePromise;
        const surveyConfig: SurveyConfig = {
            questions: Array.from({ length: questionCount }, (_, index) => ({
                questionType: "choice",
                choiceDisplay: "list",
                questionText: `Question ${String(index + 1)}`,
                isRequired: !optionalQuestion,
                isPublicAggregateSuppressionEnabled: false,
                displayOrder: index,
                constraints: {
                    type: "choice",
                    minSelections: 1,
                    maxSelections,
                },
                options: [
                    { optionText: "Bicycle", displayOrder: 0 },
                    { optionText: "Other", displayOrder: 1, allowsText },
                ],
            })),
        };
        await db.transaction(
            async (tx) =>
                await setSurveyConfigForConversation({
                    db: tx,
                    conversationSlugId,
                    conversationId,
                    surveyConfig,
                    now,
                    sourceLanguageMetadata,
                }),
        );
    }

    async function readForm() {
        const { fetchSurveyForm } = await surveyModulePromise;
        return await fetchSurveyForm({ db, conversationSlugId, participantId });
    }

    async function save({
        questionSlugId,
        answer,
        expectedQuestionSemanticVersion,
        knownSurveyRevision,
        reviewToken,
    }: {
        questionSlugId: string;
        answer: SurveyAnswerSubmission | null;
        expectedQuestionSemanticVersion?: number;
        knownSurveyRevision?: SurveyAnswerSaveRequest["knownSurveyRevision"];
        reviewToken?: string;
    }) {
        const { saveSurveyAnswer } = await surveyModulePromise;
        if (
            expectedQuestionSemanticVersion === undefined ||
            knownSurveyRevision === undefined
        ) {
            const form = await readForm();
            const question = form.questions.find(
                (item) => item.questionSlugId === questionSlugId,
            );
            if (question === undefined)
                throw new Error("Missing fixture survey version");
            expectedQuestionSemanticVersion ??= question.currentSemanticVersion;
            if (knownSurveyRevision === undefined) {
                knownSurveyRevision = form.currentRevision;
                reviewToken = form.reviewToken;
            }
        }
        return await saveSurveyAnswer({
            db,
            conversationSlugId,
            questionSlugId,
            expectedQuestionSemanticVersion,
            knownSurveyRevision,
            reviewToken,
            answer,
            didWrite: "did:test:survey",
            userAgent: "Vitest",
            now,
            currentDisplayLanguage: "en",
            skipEmailUpdateConsent: false,
            getEmailUpdateOnboardingAction: async () => undefined,
        });
    }

    async function loadState() {
        const { loadSurveyParticipantState, getActiveSurveyConfigRecord } =
            await participationModulePromise;
        return await loadSurveyParticipantState({
            db,
            conversationId,
            participantId,
            activeSurveyConfig: await getActiveSurveyConfigRecord({
                db,
                conversationId,
            }),
        });
    }

    it("rejects a survey save before opening a transaction when account access is required", async () => {
        participationCheck.mockResolvedValueOnce({
            success: false,
            reason: "account_required",
        });
        queries.length = 0;
        const result = await save({
            questionSlugId: "question",
            expectedQuestionSemanticVersion: 1,
            knownSurveyRevision: 1,
            answer: null,
        });
        expect(result).toEqual({ success: false, reason: "account_required" });
        expect(participationCheck).toHaveBeenCalledWith(
            expect.objectContaining({ action: "survey", conversationSlugId }),
        );
        expect(queries).toHaveLength(0);
    });

    it("denies the form and admission after the project is deleted", async () => {
        await configure();
        await db.update(projectTable).set({ deletedAt: now });
        const { getSurveyParticipationStatus } =
            await participationModulePromise;
        await expect(readForm()).rejects.toMatchObject({ statusCode: 404 });
        await expect(
            getSurveyParticipationStatus({ db, conversationId, participantId }),
        ).rejects.toMatchObject({ statusCode: 404 });
    });

    it("checks an unconfigured activity with one primary SELECT", async () => {
        const { getSurveyParticipationStatus } =
            await participationModulePromise;
        const replica = vi.fn(() => db);
        queries.length = 0;
        const result = await getSurveyParticipationStatus({
            db: withReplicas(db, [db], replica),
            conversationSlugId,
            participantId,
        });
        expect(result).toMatchObject({
            surveyGate: { canParticipate: true, status: "no_survey" },
            routeResolution: { kind: "none" },
        });
        expect(
            queries.filter((query) => query.startsWith("select ")),
        ).toHaveLength(1);
        expect(replica).not.toHaveBeenCalled();
    });

    it("localizes a form in bounded primary reads using only the current option revisions", async () => {
        const { createSurveyPresentationService } =
            await import("../src/service/surveyPresentation.js");
        const { fetchCurrentSurveyQuestionSources } =
            await import("../src/service/contentTranslation.js");
        await configure({ questionCount: 20 });
        const readSources = async () =>
            await fetchCurrentSurveyQuestionSources({
                db,
                conversationId,
                conversationSlugId,
            });
        const original = await readSources();
        const translated = original.slice(0, 4);
        await db.insert(surveyQuestionContentTranslationTable).values(
            translated.map<
                typeof surveyQuestionContentTranslationTable.$inferInsert
            >((source) => ({
                surveyQuestionContentId: source.contentId,
                displayLanguageCode: "fr",
                translatedQuestionText: `Traduction ${source.questionText}`,
            })),
        );
        await db.insert(surveyQuestionOptionContentTranslationTable).values(
            translated.flatMap((source, index) =>
                source.options.map<
                    typeof surveyQuestionOptionContentTranslationTable.$inferInsert
                >((option) => ({
                    surveyQuestionOptionContentId: option.contentId,
                    displayLanguageCode: "fr",
                    translatedOptionText:
                        option.optionText === "Bicycle" ? "Vélo" : "Autre",
                    sourceLanguageCode: index === 3 ? "en" : null,
                })),
            ),
        );
        // Change just the first option of questions 2 and 3. Their new IDs
        // now sort after the second option, unlike their display positions.
        await editSurvey((config) => ({
            questions: config.questions.map((question, index) =>
                index === 1 || index === 2
                    ? {
                          ...question,
                          options: question.options.map((option, position) =>
                              position === 0
                                  ? { ...option, optionText: "Train" }
                                  : option,
                          ),
                      }
                    : question,
            ),
        }));
        const [, pending] = await readSources();
        const [, , obsolete] = original;
        await db.insert(contentTranslationWorkTable).values([
            {
                conversationId,
                sourceKind: "survey_question",
                displayLanguageCode: "fr",
                surveyQuestionContentId: pending.contentId,
                surveyQuestionOptionContentIds: [
                    pending.options[1].contentId,
                    pending.options[0].contentId,
                ],
            },
            {
                conversationId,
                sourceKind: "survey_question",
                displayLanguageCode: "fr",
                surveyQuestionContentId: obsolete.contentId,
                surveyQuestionOptionContentIds: obsolete.options.map(
                    (option) => option.contentId,
                ),
                status: "failed",
            },
        ]);
        const replica = vi.fn(() => db);
        const service = createSurveyPresentationService({
            db: withReplicas(db, [db], replica),
            resolvePreferences: () =>
                Promise.resolve({
                    displayLanguage: "fr",
                    targetLanguage: "fr",
                    spokenLanguages: ["fr"],
                    translationAllowed: true,
                }),
        });
        queries.length = 0;
        const result = Dto.surveyFormFetchResponse.parse(
            await service.readForm({
                conversationSlugId,
                headerDisplayLanguage: "fr",
                personalizationUserId: undefined,
            }),
        );
        expect(replica).not.toHaveBeenCalled();
        expect(queries.length).toBeLessThanOrEqual(10);
        expect(queries.every((query) => /^(select|set) /i.test(query))).toBe(
            true,
        );
        if (!result.success) throw new Error(result.reason);
        expect(result.questions).toHaveLength(20);
        expect(result.questions[0].displayContent).toMatchObject({
            mode: "translated",
            sourceVersion: original[0].publicId,
            content: {
                questionText: "Traduction Question 1",
                options: [{ optionText: "Vélo" }, { optionText: "Autre" }],
            },
        });
        expect(result.questions[1].displayContent).toMatchObject({
            mode: "original",
            translationControl: { status: "pending" },
            content: {
                options: [{ optionText: "Train" }, { optionText: "Other" }],
            },
        });
        for (const question of result.questions.slice(2)) {
            expect(question.displayContent).toMatchObject({
                mode: "original",
                translationControl: { status: "not_requested" },
            });
        }
    });

    it("rejects a save when the device changes owners after admission", async () => {
        await configure();
        const { question, first } = await firstQuestion();
        const userId = randomUUID();
        await db
            .insert(userTable)
            .values({ id: userId, username: "new-owner" });
        deviceOwner.mockReturnValueOnce(userId);
        await expect(
            save({
                questionSlugId: question.slugId,
                answer: {
                    questionType: "choice",
                    optionSlugIds: [first.slugId],
                },
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        expect(await db.select().from(surveyResponseTable)).toHaveLength(0);
    });

    it("rejects a pending save if its owner retires while it waits", async () => {
        await configure();
        const { question, first } = await firstQuestion();
        let pending: Promise<unknown> | undefined;
        await db.transaction(async (tx) => {
            await tx
                .update(userTable)
                .set({ isDeleted: true })
                .where(eq(userTable.id, participantId));
            queries.length = 0;
            pending = expect(
                save({
                    questionSlugId: question.slugId,
                    expectedQuestionSemanticVersion: 1,
                    knownSurveyRevision: 1,
                    answer: {
                        questionType: "choice",
                        optionSlugIds: [first.slugId],
                    },
                }),
            ).rejects.toMatchObject({ statusCode: 401 });
            await vi.waitFor(() =>
                expect(
                    queries.some(
                        (query) =>
                            query.includes('from "user"') &&
                            query.includes("for no key update"),
                    ),
                ).toBe(true),
            );
        });
        await pending;
        expect(await db.select().from(surveyResponseTable)).toHaveLength(0);
    });

    async function configureProjectSurvey() {
        const project = (
            await db.select({ id: projectTable.id }).from(projectTable)
        ).at(0);
        if (!project) throw new Error("Missing project");
        const questionId = randomUUID();
        const options = ["Yes", "No"].map((label) => ({
            id: randomUUID(),
            label,
            allowsText: label === "Yes",
        }));
        const revision = {
            projectId: project.id,
            revision: 1,
            definition: {
                questions: [
                    {
                        id: questionId,
                        prompt: "Project question",
                        required: false,
                        multiple: false,
                        minSelections: 1,
                        isPublicAggregateSuppressionEnabled: true,
                        options,
                    },
                ],
            },
        } satisfies {
            projectId: number;
            revision: number;
            definition: import("../src/shared/projectSurvey.js").ProjectSurvey;
        };
        await db.transaction((tx) =>
            publishProjectQuestions({
                db: tx,
                projectId: project.id,
                revision: 1,
                survey: revision.definition,
                now: new Date(),
            }),
        );
        return { project, options, revision };
    }

    it("rejects a project draft when its write-in was disabled before submission", async () => {
        const { fetchSurveyForm } = await surveyModulePromise;
        const { revision, options } = await configureProjectSurvey();
        const form = await fetchSurveyForm({
            db,
            conversationSlugId,
            participantId,
        });
        const option = options[0];
        const question = form.questions[0];
        const submission = {
            questionSlugId: question.questionSlugId,
            expectedQuestionSemanticVersion: question.currentSemanticVersion,
            knownSurveyRevision: form.currentRevision,
            reviewToken: form.reviewToken,
            answer: {
                questionType: "choice",
                optionSlugIds: [option.id],
                optionTextValues: { [option.id]: "Details" },
            } satisfies SurveyAnswerSubmission,
        };
        expect((await save(submission)).success).toBe(true);
        const updated = {
            questions: revision.definition.questions.map((q) => ({
                ...q,
                options: options.map((o) => ({ ...o, allowsText: false })),
            })),
        };
        await db.transaction((tx) =>
            publishProjectQuestions({
                db: tx,
                projectId: revision.projectId,
                revision: 2,
                survey: updated,
                now: new Date(),
            }),
        );
        await expect(save(submission)).rejects.toMatchObject({
            statusCode: 409,
        });
        const current = await readForm();
        expect(current.projectSurvey?.revision).toBe(2);
        expect(current.questions[0].currentAnswer).toEqual({
            questionType: "choice",
            optionSlugIds: [option.id],
        });
    });

    it("resumes one project-first walkthrough and withdraws each scope independently", async () => {
        const { fetchSurveyForm, withdrawSurveyResponse } =
            await surveyModulePromise;
        const { getSurveyParticipationStatus } =
            await participationModulePromise;
        const { project, options } = await configureProjectSurvey();
        const [otherPolis] = await db
            .insert(polisConversationConfigTable)
            .values({})
            .returning({ id: polisConversationConfigTable.id });
        if (!otherPolis) throw new Error("Missing second configuration");
        const other = (
            await db
                .insert(conversationTable)
                .values({
                    projectId: project.id,
                    slugId: "survey02",
                    polisConfigId: otherPolis.id,
                })
                .returning({ id: conversationTable.id })
        ).at(0);
        if (!other) throw new Error("Missing second activity");
        const otherStatus = () =>
            getSurveyParticipationStatus({
                db,
                conversationId: other.id,
                participantId,
            });
        const scopeStatus = () =>
            getSurveyParticipationStatus({ db, conversationId, participantId });
        await configure({ optionalQuestion: true });
        const form = await fetchSurveyForm({
            db,
            conversationSlugId,
            participantId,
        });
        expect(form.questions.map((q) => q.scope)).toEqual([
            "project",
            "activity",
        ]);
        const [first, second] = form.questions;
        const selected = options.at(0);
        if (!first || !second || !selected)
            throw new Error("Missing survey fixture questions");
        expect((await scopeStatus()).routeResolution).toEqual({
            kind: "question",
            questionSlugId: first.questionSlugId,
        });
        const submit = (
            q: typeof first,
            answer: SurveyAnswerSubmission | null,
        ) =>
            save({
                questionSlugId: q.questionSlugId,
                answer,
            });
        const saved = Dto.surveyAnswerSaveResponse.parse(
            await submit(first, {
                questionType: "choice",
                optionSlugIds: [selected.id],
                optionTextValues: { [selected.id]: "Project detail" },
            }),
        );
        expect(saved).toMatchObject({
            success: true,
            savedQuestion: {
                currentAnswer: {
                    optionTextValues: { [selected.id]: "Project detail" },
                },
            },
            justCompleted: false,
            routeResolution: {
                kind: "question",
                questionSlugId: second.questionSlugId,
            },
        });
        expect((await otherStatus()).surveyGate.canParticipate).toBe(true);
        const stranger = randomUUID();
        await db
            .insert(userTable)
            .values({ id: stranger, username: "other-surveyor" });
        await withdrawProjectSurveyResponse({
            db,
            projectId: project.id,
            userId: stranger,
            now,
        });
        expect(
            (
                await getSurveyParticipationStatus({
                    db,
                    conversationId,
                    participantId: stranger,
                })
            ).routeResolution,
        ).toEqual({ kind: "question", questionSlugId: first.questionSlugId });
        expect((await otherStatus()).surveyGate.canParticipate).toBe(true);
        expect(await submit(second, null)).toMatchObject({
            success: true,
            justCompleted: true,
            participationStatus: { status: "ready" },
        });
        const common = {
            db,
            conversationSlugId,
            now,
            skipEmailUpdateConsent: true,
            getEmailUpdateOnboardingAction: async () => undefined,
        };
        const withdrawn = await withdrawSurveyResponse({
            ...common,
            didWrite: "did:test:survey",
            userAgent: "Vitest",
            currentDisplayLanguage: "en",
        });
        expect(withdrawn).toMatchObject({
            success: true,
            recovery: {
                routeResolution: {
                    kind: "question",
                    questionSlugId: second.questionSlugId,
                },
            },
        });
        expect((await otherStatus()).surveyGate.canParticipate).toBe(true);
        await submit(second, null);
        await withdrawProjectSurveyResponse({
            ...common,
            userId: participantId,
            projectId: project.id,
        });
        expect(
            await fetchSurveyForm({ db, conversationSlugId, participantId }),
        ).toMatchObject({
            questions: [
                { isPassed: false, isCurrentAnswerValid: false },
                { isPassed: true },
            ],
        });
        expect((await otherStatus()).surveyGate.canParticipate).toBe(false);
        expect(await submit(first, null)).toMatchObject({
            success: true,
            justCompleted: true,
            participationStatus: { status: "ready" },
        });
        expect((await otherStatus()).surveyGate.canParticipate).toBe(true);
        const inActivity = await withdrawSurveyResponse({
            ...common,
            projectId: project.id,
            expectedForm: {
                surveyConfigId: form.surveyConfigId,
                currentRevision: form.currentRevision,
            },
            didWrite: "did:test:survey",
            userAgent: "Vitest",
            currentDisplayLanguage: "en",
        });
        expect(
            Dto.projectSurveyResponseWithdrawResponse.parse(inActivity),
        ).toMatchObject({
            success: true,
            recovery: {
                routeResolution: {
                    kind: "question",
                    questionSlugId: first.questionSlugId,
                },
            },
        });
        expect((await otherStatus()).surveyGate.canParticipate).toBe(false);
    });

    async function editSurvey(
        transform: (config: SurveyConfig) => SurveyConfig | null,
    ) {
        const {
            getSurveyConfigForConversation,
            setSurveyConfigForConversation,
        } = await surveyModulePromise;
        await db.transaction(async (tx) => {
            await tx
                .select({ id: conversationTable.id })
                .from(conversationTable)
                .where(eq(conversationTable.id, conversationId))
                .for("update");
            const config = await getSurveyConfigForConversation({
                db: tx,
                conversationId,
            });
            if (config === undefined) throw new Error("Missing fixture config");
            await setSurveyConfigForConversation({
                db: tx,
                conversationSlugId,
                conversationId,
                surveyConfig: transform(config),
                now,
                sourceLanguageMetadata,
            });
        });
    }

    it("distinguishes voters, completions and respondents when an optional question becomes required", async () => {
        const {
            loadSurveyResultsContext,
            buildSurveyAggregateResultRows,
            buildSurveyCompletionCounts,
        } = await resultsModulePromise;
        const skipped = randomUUID();
        const untouched = randomUUID();
        const voters = [participantId, skipped, untouched];
        await db.insert(userTable).values([
            { id: skipped, username: "skipped" },
            { id: untouched, username: "untouched" },
        ]);
        await configure({ optionalQuestion: true });
        const { question, first } = await firstQuestion();
        await save({
            questionSlugId: question.slugId,
            answer: { questionType: "choice", optionSlugIds: [first.slugId] },
        });
        participateAs(skipped);
        await save({
            questionSlugId: question.slugId,
            expectedQuestionSemanticVersion: question.currentSemanticVersion,
            knownSurveyRevision: 1,
            answer: null,
        });
        expect(await eligible(voters)).toEqual(new Set(voters));
        const context = await loadSurveyResultsContext({
            db,
            conversationId,
            participantIds: new Set(voters),
        });
        expect(buildSurveyCompletionCounts({ context })).toMatchObject({
            total: 3,
            completeValid: 2,
            notStarted: 1,
        });
        expect(
            buildSurveyAggregateResultRows({ context, includeFullRows: true })
                .fullRows,
        ).toMatchObject([
            { count: 1, respondentCount: 1, percentage: 100 },
            { count: 0, respondentCount: 1, percentage: 0 },
        ]);
        await editSurvey(({ questions }) => ({
            questions: questions.map((q) => ({ ...q, isRequired: true })),
        }));
        expect(await eligible(voters)).toEqual(new Set([participantId]));
        await editSurvey(({ questions }) => ({
            questions: questions.map((q) => ({
                ...q,
                options: [
                    ...q.options,
                    { optionText: "Train", displayOrder: 2 },
                ],
            })),
        }));
        expect(await eligible(voters)).toEqual(new Set());
        await editSurvey(({ questions }) => ({
            questions: questions.map((q) => ({ ...q, isRequired: false })),
        }));
        expect(await eligible(voters)).toEqual(new Set(voters));
    });

    it("lets a superseded optional answer be withdrawn only by the viewer who reviewed it", async () => {
        const { fetchSurveyForm, surveyReviewToken, withdrawSurveyResponse } =
            await surveyModulePromise;
        await configure({ optionalQuestion: true });
        const { question, first } = await firstQuestion();
        await save({
            questionSlugId: question.slugId,
            answer: { questionType: "choice", optionSlugIds: [first.slugId] },
        });
        const read = () =>
            fetchSurveyForm({ db, conversationSlugId, participantId });
        const before = await read();
        await editSurvey(({ questions }) => ({
            questions: questions.map((q) => ({
                ...q,
                questionText: "Which do you prefer?",
                textChangeIsSemantic: true,
            })),
        }));
        const form = await read();
        expect(form.surveyGate.canParticipate).toBe(false);
        expect(form.questions[0]).toMatchObject({
            currentSemanticVersion: 2,
            isPassed: false,
            isStale: true,
            isCurrentAnswerValid: false,
        });
        expect(form.questions[0].currentAnswer).toBeUndefined();
        expect(await eligible()).toEqual(new Set([participantId]));
        const withdraw = (reviewToken: string) =>
            withdrawSurveyResponse({
                db,
                conversationSlugId,
                now,
                didWrite: "did:test:survey",
                review: { scope: "activity", reviewToken, conversationSlugId },
                skipEmailUpdateConsent: true,
                getEmailUpdateOnboardingAction: async () => undefined,
            });
        for (const token of [
            surveyReviewToken({ form: before, userId: participantId }),
            surveyReviewToken({ form, userId: randomUUID() }),
        ])
            await expect(withdraw(token)).rejects.toMatchObject({
                statusCode: 409,
            });
        await withdraw(surveyReviewToken({ form, userId: participantId }));
        expect((await read()).surveyGate.canParticipate).toBe(false);
    });

    it("gives a fresh identity to each skip and reselected choice", async () => {
        await configure({ optionalQuestion: true });
        const { question, first } = await firstQuestion();
        const questionSlugId = question.slugId;
        const choice = {
            questionType: "choice",
            optionSlugIds: [first.slugId],
        } satisfies SurveyAnswerSubmission;
        const saveStep = async (answer: SurveyAnswerSubmission | null) => {
            expect(await save({ questionSlugId, answer })).toMatchObject({
                success: true,
            });
            return (await loadState()).answersByQuestionId.get(question.id)
                ?.answerId;
        };
        const firstSkip = await saveStep(null);
        expect(await saveStep(null)).toBe(firstSkip);
        const selected = await saveStep(choice);
        const secondSkip = await saveStep(null);
        const reselected = await saveStep(choice);
        expect(
            new Set([firstSkip, selected, secondSkip, reselected]).size,
        ).toBe(4);
        const selections = await db
            .select()
            .from(surveyAnswerOptionTable)
            .orderBy(surveyAnswerOptionTable.id);
        expect(selections).toMatchObject([
            { surveyAnswerId: selected, deletedAt: expect.any(Date) },
            { surveyAnswerId: reselected, deletedAt: null },
        ]);
        expect(await db.select().from(surveyResponseTable)).toHaveLength(1);
    });

    it("retiring the activity survey preserves project disclosure and rejects stale project saves", async () => {
        const { fetchSurveyForm } = await surveyModulePromise;
        const { project } = await configureProjectSurvey();
        await configure({ optionalQuestion: true });
        const form = await fetchSurveyForm({
            db,
            conversationSlugId,
            participantId,
        });
        const [projectResponse, activityResponse] = await db
            .insert(surveyResponseTable)
            .values([
                { participantId, projectId: project.id },
                { participantId, conversationId },
            ])
            .returning({ id: surveyResponseTable.id });
        await db.insert(surveyExportAnswerTable).values(
            [projectResponse, activityResponse].map(({ id }) => ({
                responseId: id,
                snapshotId: 1,
                completed: true,
            })),
        );
        await editSurvey(() => null);
        const links = await db
            .select({ id: surveyExportAnswerTable.responseId })
            .from(surveyExportAnswerTable)
            .orderBy(surveyExportAnswerTable.id);
        expect(links).toEqual([{ id: projectResponse.id }, { id: null }]);
        await expect(
            save({
                questionSlugId: form.questions[0].questionSlugId,
                expectedQuestionSemanticVersion: 1,
                knownSurveyRevision: form.currentRevision,
                reviewToken: form.reviewToken,
                answer: null,
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        expect((await readForm()).currentRevision).toMatchObject({
            activityRevision: 2,
        });
        expect(await db.select().from(surveyAnswerTable)).toHaveLength(0);
    });

    it("erases project write-ins on withdrawal and tolerates a retry", async () => {
        const { project, options, revision } = await configureProjectSurvey();
        await save({
            questionSlugId: `${String(project.id)}:${revision.definition.questions[0].id}`,
            expectedQuestionSemanticVersion: 1,
            knownSurveyRevision: 1,
            answer: {
                questionType: "choice",
                optionSlugIds: [options[0].id],
                optionTextValues: { [options[0].id]: "Train" },
            },
        });
        const withdraw = async () =>
            await withdrawProjectSurveyResponse({
                db,
                userId: participantId,
                projectId: project.id,
                now,
            });
        await withdraw();
        await withdraw();
        expect(await db.select().from(surveyAnswerOptionTable)).toMatchObject([
            { deletedAt: now, writeIn: null, writeInVersion: null },
        ]);
    });

    it.each([false, true])(
        "rejects a draft from older wording without invalidating optional saved answers (optional=%s)",
        async (optionalQuestion) => {
            await configure({ optionalQuestion });
            const { question, first } = await firstQuestion();
            const answer: SurveyAnswerSubmission = {
                questionType: "choice",
                optionSlugIds: [first.slugId],
            };
            if (optionalQuestion)
                await save({ questionSlugId: question.slugId, answer });
            await editSurvey((config) => ({
                ...config,
                questions: config.questions.map((item) => ({
                    ...item,
                    questionText: "Different meaning",
                    textChangeIsSemantic: true,
                })),
            }));
            await expect(
                save({
                    questionSlugId: question.slugId,
                    answer,
                    expectedQuestionSemanticVersion: 1,
                    knownSurveyRevision: 1,
                }),
            ).rejects.toMatchObject({ statusCode: 409 });
            expect(await readForm()).toMatchObject({
                currentRevision: { activityRevision: 2 },
                surveyGate: { canParticipate: false },
                questions: [
                    {
                        questionSlugId: question.slugId,
                        questionText: "Different meaning",
                        currentSemanticVersion: 2,
                    },
                ],
            });
            const state = await loadState();
            if (optionalQuestion) {
                expect(
                    state.answersByQuestionId.get(question.id)
                        ?.answeredQuestionSemanticVersion,
                ).toBe(1);
            } else {
                expect(state.response).toBeUndefined();
                expect(state.answersByQuestionId.size).toBe(0);
            }
        },
    );

    it("requires a fresh review when only a different question changed", async () => {
        await configure({ questionCount: 2 });
        const { question, first } = await firstQuestion();
        await editSurvey((config) => ({
            ...config,
            questions: config.questions.map((item) =>
                item.questionSlugId === question.slugId
                    ? item
                    : {
                          ...item,
                          questionText: "New second question",
                          textChangeIsSemantic: true,
                      },
            ),
        }));
        const submission = {
            questionSlugId: question.slugId,
            answer: {
                questionType: "choice",
                optionSlugIds: [first.slugId],
            } satisfies SurveyAnswerSubmission,
        };
        await expect(
            save({
                ...submission,
                expectedQuestionSemanticVersion: 1,
                knownSurveyRevision: 1,
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        expect((await loadState()).response).toBeUndefined();
        expect(await save(submission)).toMatchObject({
            success: true,
            currentRevision: { activityRevision: 2 },
            savedQuestion: {
                currentSemanticVersion: 1,
                answeredQuestionSemanticVersion: 1,
            },
            recovery: { kind: "survey" },
        });
        expect(
            (await loadState()).answersByQuestionId.get(question.id)
                ?.optionSlugIds,
        ).toEqual([first.slugId]);
    });

    it("keeps the semantic version after a reviewed cosmetic edit", async () => {
        await configure();
        const { question, first } = await firstQuestion();
        await editSurvey((config) => ({
            ...config,
            questions: config.questions.map((item) => ({
                ...item,
                questionText: "Corrected spelling",
                textChangeIsSemantic: false,
            })),
        }));
        expect(
            await save({
                questionSlugId: question.slugId,
                answer: {
                    questionType: "choice",
                    optionSlugIds: [first.slugId],
                },
            }),
        ).toMatchObject({
            success: true,
            currentRevision: { activityRevision: 2 },
            savedQuestion: {
                questionText: "Corrected spelling",
                currentSemanticVersion: 1,
            },
        });
    });

    it("routes to a surviving question if the requested question is absent from the current revision", async () => {
        await configure({ questionCount: 2 });
        const { question, first } = await firstQuestion();
        await editSurvey((config) => ({
            ...config,
            questions: config.questions.filter(
                (item) => item.questionSlugId !== question.slugId,
            ),
        }));
        const result = await save({
            questionSlugId: question.slugId,
            expectedQuestionSemanticVersion: 1,
            knownSurveyRevision: 2,
            answer: { questionType: "choice", optionSlugIds: [first.slugId] },
        });
        expect(result.success).toBe(false);
        if (
            result.success ||
            result.reason !== "survey_changed" ||
            result.recovery.kind !== "survey"
        )
            throw new Error("Expected a recovery form");
        expect(result.recovery.form.questions).toHaveLength(1);
        expect(result.recovery.routeResolution).toEqual({
            kind: "question",
            questionSlugId: result.recovery.form.questions[0]?.questionSlugId,
        });
        expect((await loadState()).response).toBeUndefined();
    });

    it("rejects a stale draft and allows participation after the survey was removed", async () => {
        const { getSurveyParticipationStatus } =
            await participationModulePromise;
        await configure();
        const { question, first } = await firstQuestion();
        await editSurvey(() => null);
        await expect(
            save({
                questionSlugId: question.slugId,
                expectedQuestionSemanticVersion: 1,
                knownSurveyRevision: 1,
                answer: {
                    questionType: "choice",
                    optionSlugIds: [first.slugId],
                },
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        expect(
            await getSurveyParticipationStatus({
                db,
                conversationId,
                participantId,
            }),
        ).toMatchObject({
            routeResolution: { kind: "none" },
            surveyGate: { hasSurvey: false, canParticipate: true },
        });
        expect((await loadState()).response).toBeUndefined();
    });

    it("advances the revision on both removal and recreation", async () => {
        await configure();
        const { question, first } = await firstQuestion();
        await editSurvey((config) => ({
            ...config,
            questions: config.questions.map((item) => ({
                ...item,
                questionText: "Cosmetic edit",
                textChangeIsSemantic: false,
            })),
        }));
        const original = (await loadState()).activeSurveyConfig;
        if (original === undefined) throw new Error("Missing original config");
        await editSurvey(() => null);
        await configure();
        await expect(
            save({
                questionSlugId: question.slugId,
                expectedQuestionSemanticVersion: 1,
                knownSurveyRevision: original.currentRevision,
                answer: {
                    questionType: "choice",
                    optionSlugIds: [first.slugId],
                },
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        const recreated = await readForm();
        expect(recreated.currentRevision).toMatchObject({
            activityRevision: 4,
        });
        expect(recreated.surveyConfigId).toBeGreaterThan(original.id);
    });

    it("waits for an author edit to commit before validating the submitted version", async () => {
        const {
            setSurveyConfigForConversation,
            getSurveyConfigForConversation,
        } = await surveyModulePromise;
        await configure();
        const { question, first } = await firstQuestion();
        let notifyEdited = () => {};
        const edited = new Promise<void>((resolve) => {
            notifyEdited = resolve;
        });
        let releaseEdit = () => {};
        const release = new Promise<void>((resolve) => {
            releaseEdit = resolve;
        });
        const editing = db.transaction(async (tx) => {
            await tx
                .select({ id: conversationTable.id })
                .from(conversationTable)
                .where(eq(conversationTable.id, conversationId))
                .for("update");
            const config = await getSurveyConfigForConversation({
                db: tx,
                conversationId,
            });
            if (config === undefined) throw new Error("Missing fixture config");
            await setSurveyConfigForConversation({
                db: tx,
                conversationSlugId,
                conversationId,
                surveyConfig: {
                    ...config,
                    questions: config.questions.map((item) => ({
                        ...item,
                        questionText: "Concurrent edit",
                        textChangeIsSemantic: true,
                    })),
                },
                now,
                sourceLanguageMetadata,
            });
            notifyEdited();
            await release;
        });
        await edited;
        queries.length = 0;
        const saving = expect(
            save({
                questionSlugId: question.slugId,
                expectedQuestionSemanticVersion: 1,
                knownSurveyRevision: 1,
                answer: {
                    questionType: "choice",
                    optionSlugIds: [first.slugId],
                },
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        try {
            await vi.waitFor(() =>
                expect(
                    queries.some(
                        (query) =>
                            query.includes('from "conversation"') &&
                            query.includes("for key share"),
                    ),
                ).toBe(true),
            );
        } finally {
            releaseEdit();
        }
        await editing;
        await saving;
        expect((await loadState()).answersByQuestionId.size).toBe(0);
    });

    async function firstQuestion() {
        const state = await loadState();
        const question = state.activeSurveyConfig?.questions[0];
        const [first, other] = question?.options ?? [];
        if (
            question === undefined ||
            first === undefined ||
            other === undefined
        )
            throw new Error("Missing fixture question or options");
        return { question, first, other };
    }

    it("rejects stale answer and withdrawal reviews even when only the saved text changed", async () => {
        const { fetchSurveyForm, withdrawSurveyResponse } =
            await surveyModulePromise;
        await configure();
        const { question, other } = await firstQuestion();
        const read = () =>
            fetchSurveyForm({
                db,
                conversationSlugId,
                participantId,
                scopedRevision: true,
            });
        const submit = (text: string, reviewToken?: string) =>
            save({
                questionSlugId: question.slugId,
                expectedQuestionSemanticVersion:
                    question.currentSemanticVersion,
                reviewToken,
                knownSurveyRevision: initial.currentRevision,
                answer: {
                    questionType: "choice",
                    optionSlugIds: [other.slugId],
                    optionTextValues: { [other.slugId]: text },
                },
            });
        const initial = await read();
        const saved = await submit("first", initial.reviewToken);
        if (!saved.success || !saved.reviewToken)
            throw new Error("Missing survey review");
        const latest = await submit("second", saved.reviewToken);
        expect(latest.success).toBe(true);
        for (const token of [undefined, saved.reviewToken])
            await expect(submit("old draft", token)).rejects.toMatchObject({
                statusCode: 409,
            });
        await expect(
            withdrawSurveyResponse({
                db,
                conversationSlugId,
                now,
                didWrite: "did:test:survey",
                expectedForm: {
                    surveyConfigId: saved.surveyConfigId,
                    currentRevision: saved.currentRevision,
                    reviewToken: saved.reviewToken,
                },
                skipEmailUpdateConsent: true,
                getEmailUpdateOnboardingAction: async () => undefined,
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        expect(
            (await read()).questions[0]?.currentAnswer?.optionTextValues,
        ).toEqual({ [other.slugId]: "second" });
    });

    it("keeps a completed survey when optional text is enabled on the existing Other choice", async () => {
        const { fetchSurveyForm } = await surveyModulePromise;
        const { getSurveyParticipationStatus } =
            await participationModulePromise;
        await configure({ allowsText: false });
        const { question, other } = await firstQuestion();
        const answer: SurveyAnswerSubmission = {
            questionType: "choice",
            optionSlugIds: [other.slugId],
        };
        await save({ questionSlugId: question.slugId, answer });
        await editSurvey(({ questions }) => ({
            questions: questions.map((q) => ({
                ...q,
                options: q.options.map((option) =>
                    option.optionSlugId === other.slugId
                        ? { ...option, allowsText: true }
                        : option,
                ),
            })),
        }));
        const reader = { db, conversationSlugId, participantId };
        expect(await getSurveyParticipationStatus(reader)).toMatchObject({
            surveyGate: { canParticipate: true, status: "complete_valid" },
            routeResolution: { kind: "summary" },
        });
        const form = await fetchSurveyForm(reader);
        expect(form.questions[0]).toMatchObject({
            currentAnswer: answer,
            isCurrentAnswerValid: true,
            isStale: false,
            currentSemanticVersion: question.currentSemanticVersion,
        });
        expect(form.questions[0].options).toContainEqual(
            expect.objectContaining({
                optionSlugId: other.slugId,
                allowsText: true,
            }),
        );
    });

    it("rejects a stale write-in without restoring cleared text after a field is reopened", async () => {
        await configure();
        const { question, other } = await firstQuestion();
        const submission = {
            questionSlugId: question.slugId,
            expectedQuestionSemanticVersion: question.currentSemanticVersion,
            knownSurveyRevision: 1,
            answer: {
                questionType: "choice",
                optionSlugIds: [other.slugId],
                optionTextValues: { [other.slugId]: "Train" },
            } satisfies SurveyAnswerSubmission,
        };
        await save(submission);
        for (const allowsText of [false, true]) {
            await editSurvey(({ questions }) => ({
                questions: questions.map((q) => ({
                    ...q,
                    options: q.options.map((option) =>
                        option.optionSlugId === other.slugId
                            ? { ...option, allowsText }
                            : option,
                    ),
                })),
            }));
            await expect(save(submission)).rejects.toMatchObject({
                statusCode: 409,
            });
            const saved = (await loadState()).answersByQuestionId.get(
                question.id,
            );
            expect(saved?.optionSlugIds).toEqual([other.slugId]);
            expect(saved?.optionTextValues).toBeUndefined();
        }
    });

    it("preserves write-ins across legacy edits and saves without returning them to older Vue clients", async () => {
        await configure({ maxSelections: 2 });
        const { question, first, other } = await firstQuestion();
        const questionSlugId = question.slugId;
        const optionTextValues = { [other.slugId]: "Train" };
        const initial = await save({
            questionSlugId,
            answer: {
                questionType: "choice",
                optionSlugIds: [other.slugId],
                optionTextValues,
            },
        });
        const legacy = legacySurveySave(initial);
        if (!legacy.success || legacy.recovery?.kind !== "survey")
            throw new Error("Missing first survey recovery");
        expect(legacy.recovery.form.questions[0].currentAnswer).toEqual({
            questionType: "choice",
            optionSlugIds: [other.slugId],
        });
        await editSurvey((config) => {
            const legacy = legacySurveyConfig(config);
            expect(legacy.questions[0].options[1]).not.toHaveProperty(
                "allowsText",
            );
            legacy.questions[0].choiceDisplay = "dropdown";
            return legacy;
        });
        const answer: SurveyAnswerSubmission = {
            questionType: "choice",
            optionSlugIds: [first.slugId, other.slugId],
        };
        const result = legacySurveySave(await save({ questionSlugId, answer }));
        if (!result.success) throw new Error("Expected a saved answer");
        expect(result.savedQuestion.options[1]).not.toHaveProperty(
            "allowsText",
        );
        expect(result.savedQuestion.currentAnswer).toEqual(answer);
        expect((await firstQuestion()).other.allowsText).toBe(true);
        expect(
            (await loadState()).answersByQuestionId.get(question.id)
                ?.optionTextValues,
        ).toEqual(optionTextValues);
    });

    it("keeps an optional write-in on its selected choice and clears it independently", async () => {
        await configure({ maxSelections: 2 });
        const { question, first, other } = await firstQuestion();
        const submit = (optionTextValues?: Record<string, string>) =>
            save({
                questionSlugId: question.slugId,
                answer: {
                    questionType: "choice",
                    optionSlugIds: [first.slugId, other.slugId],
                    optionTextValues,
                },
            });
        const saved = async () =>
            (await loadState()).answersByQuestionId.get(question.id);
        expect(other.allowsText).toBe(true);
        await expect(
            submit({ [first.slugId]: "No field here" }),
        ).rejects.toMatchObject({
            statusCode: 400,
        });
        await submit({ [other.slugId]: "Train" });
        expect((await saved())?.optionTextValues).toEqual({
            [other.slugId]: "Train",
        });
        await submit({ [other.slugId]: "Bus" });
        await submit();
        expect((await saved())?.optionTextValues).toEqual({
            [other.slugId]: "Bus",
        });
        await submit({});
        expect((await saved())?.optionTextValues).toBeUndefined();
        expect((await saved())?.optionSlugIds).toEqual([
            first.slugId,
            other.slugId,
        ]);
    });

    it("lets another participant finish while the first participant's transaction is still open", async () => {
        const { saveSurveyAnswer } = await surveyModulePromise;
        await configure();
        const { question, first } = await firstQuestion();
        const secondParticipant = "00000000-0000-4000-8000-000000000002";
        await db
            .insert(userTable)
            .values({ id: secondParticipant, username: "second-surveyor" });
        deviceOwner.mockImplementation((didWrite) =>
            didWrite === "did:test:second" ? secondParticipant : participantId,
        );
        participationCheck.mockImplementation(
            ({ didWrite }: { didWrite: string }) =>
                Promise.resolve({
                    success: true,
                    participantId: deviceOwner(didWrite),
                    conversationId,
                    conversationType: "polis",
                    rankingMode: null,
                    participationMode: "account_required",
                }),
        );
        let announceFirst = () => {};
        const firstStarted = new Promise<void>((resolve) => {
            announceFirst = resolve;
        });
        let releaseFirst = () => {};
        const held = new Promise<void>((resolve) => {
            releaseFirst = resolve;
        });
        const request = {
            db,
            conversationSlugId,
            questionSlugId: question.slugId,
            expectedQuestionSemanticVersion: question.currentSemanticVersion,
            knownSurveyRevision: 1,
            answer: { questionType: "choice", optionSlugIds: [first.slugId] },
            didWrite: "did:test:first",
            userAgent: "Vitest",
            now,
            currentDisplayLanguage: "en",
            skipEmailUpdateConsent: false,
            getEmailUpdateOnboardingAction: async () => {
                announceFirst();
                await held;
                return undefined;
            },
        } satisfies Parameters<typeof saveSurveyAnswer>[0];
        const firstSave = saveSurveyAnswer(request);
        await firstStarted;
        let secondFinished = false;
        const secondSave = (async () => {
            const result = await saveSurveyAnswer({
                ...request,
                didWrite: "did:test:second",
                getEmailUpdateOnboardingAction: async ({ database }) => {
                    // Participant KEY SHARE locks must remain compatible with
                    // the scheduler's NO KEY UPDATE while another write is open.
                    await database
                        .select({ id: conversationTable.id })
                        .from(conversationTable)
                        .where(eq(conversationTable.id, conversationId))
                        .for("no key update");
                    return undefined;
                },
            });
            secondFinished = true;
            return result;
        })();
        try {
            await vi.waitFor(() => expect(secondFinished).toBe(true));
        } finally {
            releaseFirst();
        }
        expect((await firstSave).success).toBe(true);
        expect((await secondSave).success).toBe(true);
        expect(await db.select().from(surveyResponseTable)).toHaveLength(2);
    });

    it("accepts only one unreviewed first save and resumes after review", async () => {
        const { deriveSurveyGate } = await participationModulePromise;
        await configure({ questionCount: 2 });
        const state = await loadState();
        const questions = state.activeSurveyConfig?.questions ?? [];
        expect(questions).toHaveLength(2);
        queries.length = 0;
        const results = await Promise.allSettled(
            questions.map(async (question) => {
                const [option] = question.options;
                if (option === undefined)
                    throw new Error("Missing fixture option");
                return await save({
                    questionSlugId: question.slugId,
                    expectedQuestionSemanticVersion:
                        question.currentSemanticVersion,
                    knownSurveyRevision: 1,
                    answer: {
                        questionType: "choice",
                        optionSlugIds: [option.slugId],
                    },
                });
            }),
        );
        expect(
            queries.filter((query) => query.includes('from "survey_config"')),
        ).toHaveLength(2);
        expect(await db.select().from(surveyResponseTable)).toHaveLength(1);
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        expect(
            results.find((r) => r.status === "rejected")?.reason,
        ).toMatchObject({
            statusCode: 409,
        });
        const pending = (await readForm()).questions.find(
            (q) => q.isMissingRequired,
        );
        if (!pending) throw new Error("Expected one pending question");
        await save({
            questionSlugId: pending.questionSlugId,
            answer: {
                questionType: "choice",
                optionSlugIds: [pending.options[0].optionSlugId],
            },
        });
        const completed = await loadState();
        expect(completed.answersByQuestionId.size).toBe(2);
        expect(
            deriveSurveyGate({ surveyState: completed, participantId }).status,
        ).toBe("complete_valid");
        for (const question of questions) {
            expect(
                completed.answersByQuestionId.get(question.id)?.optionSlugIds,
            ).toEqual([question.options[0]?.slugId]);
        }
    });

    it("keeps scoring current for repeated selections and invalidates it when selections change", async () => {
        const [rankingConfig] = await db
            .insert(rankingConversationConfigTable)
            .values({ rankingMode: "bws" })
            .returning();
        if (rankingConfig === undefined)
            throw new Error("Missing fixture ranking config");
        await db
            .update(conversationTable)
            .set({
                conversationType: "prioritizing",
                prioritizationType: "comparisons",
                polisConfigId: null,
                rankingConfigId: rankingConfig.id,
            })
            .where(eq(conversationTable.id, conversationId));
        participationCheck.mockResolvedValue({
            success: true,
            participantId,
            conversationId,
            conversationType: "prioritizing",
            prioritizationType: "comparisons",
            rankingMode: "bws",
            participationMode: "account_required",
        });
        await configure();
        const { question, first, other } = await firstQuestion();
        const answer = {
            questionType: "choice",
            optionSlugIds: [other.slugId],
        } satisfies SurveyAnswerSubmission;
        await save({ questionSlugId: question.slugId, answer });
        const selectionsBefore = await db
            .select()
            .from(surveyAnswerOptionTable)
            .where(isNull(surveyAnswerOptionTable.deletedAt));
        const [before] = await db
            .select()
            .from(rankingConversationConfigTable)
            .where(eq(rankingConversationConfigTable.id, rankingConfig.id));
        await save({
            questionSlugId: question.slugId,
            answer: {
                ...answer,
            },
        });
        const [after] = await db
            .select()
            .from(rankingConversationConfigTable)
            .where(eq(rankingConversationConfigTable.id, rankingConfig.id));
        expect(after?.scoringInputRevision).toBe(before?.scoringInputRevision);
        expect(after?.scoringInvalidationRevision).toBe(
            before?.scoringInvalidationRevision,
        );
        const selectionsAfter = await db
            .select()
            .from(surveyAnswerOptionTable)
            .where(isNull(surveyAnswerOptionTable.deletedAt));
        expect(selectionsAfter.map((selection) => selection.id)).toEqual(
            selectionsBefore.map((selection) => selection.id),
        );
        await save({
            questionSlugId: question.slugId,
            answer: { questionType: "choice", optionSlugIds: [first.slugId] },
        });
        const [changed] = await db
            .select()
            .from(rankingConversationConfigTable)
            .where(eq(rankingConversationConfigTable.id, rankingConfig.id));
        expect(changed?.scoringInputRevision).toBeGreaterThan(
            after?.scoringInputRevision ?? 0,
        );
    });

    it("preserves the response when withdrawal was confirmed before a question became required", async () => {
        const { withdrawSurveyResponse } = await surveyModulePromise;
        await configure({ optionalQuestion: true });
        const { question, first } = await firstQuestion();
        const saved = await save({
            questionSlugId: question.slugId,
            answer: { questionType: "choice", optionSlugIds: [first.slugId] },
        });
        if (!saved.success) throw new Error("Missing saved survey response");
        await editSurvey((config) => ({
            ...config,
            questions: config.questions.map((q) => ({
                ...q,
                isRequired: true,
            })),
        }));
        await expect(
            withdrawSurveyResponse({
                db,
                conversationSlugId,
                didWrite: "did:test:survey",
                userAgent: "Vitest",
                now,
                currentDisplayLanguage: "en",
                skipEmailUpdateConsent: false,
                getEmailUpdateOnboardingAction: async () => undefined,
                expectedForm: {
                    surveyConfigId: saved.surveyConfigId,
                    currentRevision: saved.currentRevision,
                },
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        const state = await loadState();
        expect(state.response?.withdrawnAt).toBeNull();
        expect(
            state.answersByQuestionId.get(question.id)?.optionSlugIds,
        ).toEqual([first.slugId]);
    });

    it("returns eligibility from the existing answer transaction without a replica reread", async () => {
        const { saveSurveyAnswer } = await surveyModulePromise;
        await configure();
        const { question, first } = await firstQuestion();
        const selectReplica = vi.fn(() => db);
        const getEmailUpdateOnboardingAction = vi.fn<
            Parameters<
                typeof saveSurveyAnswer
            >[0]["getEmailUpdateOnboardingAction"]
        >(async ({ database }) => {
            const answers = await database
                .select({ id: surveyAnswerTable.id })
                .from(surveyAnswerTable)
                .where(eq(surveyAnswerTable.surveyQuestionId, question.id));
            expect(answers).toHaveLength(1);
            return undefined;
        });
        const result = await saveSurveyAnswer({
            db: withReplicas(db, [db], selectReplica),
            conversationSlugId,
            questionSlugId: question.slugId,
            expectedQuestionSemanticVersion: question.currentSemanticVersion,
            knownSurveyRevision: 1,
            answer: { questionType: "choice", optionSlugIds: [first.slugId] },
            didWrite: "did:test:survey",
            userAgent: "Vitest",
            now,
            currentDisplayLanguage: "en",
            skipEmailUpdateConsent: false,
            getEmailUpdateOnboardingAction,
        });
        expect(result).toMatchObject({
            success: true,
            participationStatus: { status: "ready" },
        });
        expect(getEmailUpdateOnboardingAction).toHaveBeenCalledOnce();
        expect(selectReplica).not.toHaveBeenCalled();
    });

    it("returns remaining email consent in the survey write result", async () => {
        const { saveSurveyAnswer } = await surveyModulePromise;
        await configure();
        const { question, first } = await firstQuestion();
        const result = await saveSurveyAnswer({
            db,
            conversationSlugId,
            questionSlugId: question.slugId,
            expectedQuestionSemanticVersion: question.currentSemanticVersion,
            knownSurveyRevision: 1,
            answer: { questionType: "choice", optionSlugIds: [first.slugId] },
            didWrite: "did:test:survey",
            userAgent: "Vitest",
            now,
            currentDisplayLanguage: "en",
            skipEmailUpdateConsent: false,
            getEmailUpdateOnboardingAction: async () => ({
                operation: "set_conversation_preference",
                conversationSlugId,
                initialEnabled: true,
            }),
        });
        expect(result).toMatchObject({
            success: true,
            participationStatus: {
                status: "onboarding_required",
                nextStep: {
                    kind: "email_updates",
                    action: {
                        operation: "set_conversation_preference",
                        conversationSlugId,
                        initialEnabled: true,
                    },
                },
            },
        });
    });

    it("withdraws retained answers even after the author removes the survey", async () => {
        await configure();
        const { question, first } = await firstQuestion();
        await save({
            questionSlugId: question.slugId,
            answer: {
                questionType: "choice",
                optionSlugIds: [first.slugId],
            },
        });
        await editSurvey(() => null);
        const result = await withdrawActivity();
        expect(result).toMatchObject({
            success: true,
            recovery: { kind: "no_survey" },
        });
        expect(
            await db
                .select()
                .from(surveyAnswerTable)
                .where(isNull(surveyAnswerTable.deletedAt)),
        ).toHaveLength(0);
        expect(
            await db
                .select()
                .from(surveyAnswerOptionTable)
                .where(isNull(surveyAnswerOptionTable.deletedAt)),
        ).toHaveLength(0);
        expect(
            await db
                .select({ withdrawnAt: surveyResponseTable.withdrawnAt })
                .from(surveyResponseTable),
        ).toEqual([{ withdrawnAt: now }]);
    });

    it("keeps a withdrawn optional survey excluded until every question is revisited", async () => {
        const { fetchSurveyForm } = await surveyModulePromise;
        await configure({ questionCount: 2, optionalQuestion: true });
        const form = () =>
            fetchSurveyForm({ db, conversationSlugId, participantId });
        const [first, second] = (await form()).questions;
        const skip = async (questionSlugId: string) =>
            save({ questionSlugId, answer: null });
        await skip(first.questionSlugId);
        await skip(second.questionSlugId);
        await withdrawActivity();
        expect(await eligible()).toEqual(new Set());
        await skip(first.questionSlugId);
        expect(await eligible()).toEqual(new Set());
        expect((await form()).questions.map((q) => q.isPassed)).toEqual([
            true,
            false,
        ]);
        await skip(second.questionSlugId);
        expect(await eligible()).toEqual(new Set([participantId]));
        expect((await form()).surveyGate.canParticipate).toBe(true);
    });

    it("requires confirmation when an edit removes the last pending step of a withdrawn project survey", async () => {
        const { getSurveyParticipationStatus } =
            await participationModulePromise;
        const { fetchSurveyForm, readSurveyWithdrawalOutcome } =
            await surveyModulePromise;
        const { project, revision } = await configureProjectSurvey();
        const first = revision.definition.questions[0];
        const second = {
            ...first,
            id: randomUUID(),
            prompt: "Another question",
        };
        const publish = async (
            questions: typeof revision.definition.questions,
            version: number,
        ) =>
            db.transaction((tx) =>
                publishProjectQuestions({
                    db: tx,
                    projectId: project.id,
                    revision: version,
                    survey: { questions },
                    now,
                }),
            );
        await publish([first, second], 2);
        const form = () =>
            fetchSurveyForm({ db, conversationSlugId, participantId });
        const skip = async (id: string) =>
            save({
                questionSlugId: `${String(project.id)}:${id}`,
                answer: null,
            });
        const withdraw = () =>
            withdrawProjectSurveyResponse({
                db,
                userId: participantId,
                projectId: project.id,
                now,
            });
        const outcome = () =>
            readSurveyWithdrawalOutcome({
                db,
                userId: participantId,
                request: {
                    expectedViewerId: participantId,
                    conversationSlugId,
                    target: { scope: "project", questionId: first.id },
                },
            });
        await skip(first.id);
        await skip(second.id);
        await withdraw();
        expect(await outcome()).toEqual({ withdrawn: true });
        await skip(first.id);
        expect(await outcome()).toEqual({ withdrawn: false });
        expect(await eligible()).toEqual(new Set());
        await withdraw();
        expect((await form()).questions.map((q) => q.isPassed)).toEqual([
            false,
            false,
        ]);
        await skip(first.id);
        await publish([first], 3);
        const pending = await form();
        expect(pending.surveyGate.canParticipate).toBe(false);
        expect(
            await getSurveyParticipationStatus({
                db,
                conversationId,
                participantId,
            }),
        ).toEqual({
            surveyGate: pending.surveyGate,
            routeResolution: {
                kind: "question",
                questionSlugId: pending.questions[0].questionSlugId,
            },
        });
        expect(await eligible()).toEqual(new Set());
        await skip(first.id);
        expect((await form()).surveyGate.canParticipate).toBe(true);
        expect(await eligible()).toEqual(new Set([participantId]));
    });

    it("returns restart routing from the writer when no response exists", async () => {
        await configure();
        const { question } = await firstQuestion();
        const selectReplica = vi.fn(() => db);

        const result = await withdrawActivity(
            withReplicas(db, [db], selectReplica),
        );

        expect(Dto.surveyResponseWithdrawResponse.parse(result)).toMatchObject({
            success: true,
            participationStatus: {
                status: "onboarding_required",
                nextStep: {
                    kind: "survey",
                    routeResolution: {
                        kind: "question",
                        questionSlugId: question.slugId,
                    },
                },
            },
            recovery: {
                kind: "survey",
                form: {
                    surveyGate: {
                        hasSurvey: true,
                        canParticipate: false,
                        status: "not_started",
                    },
                },
                routeResolution: {
                    kind: "question",
                    questionSlugId: question.slugId,
                },
            },
        });
        expect(selectReplica).not.toHaveBeenCalled();
        expect(await db.select().from(surveyResponseTable)).toHaveLength(0);
    });

    it("soft-deletes choice selections on deselection and withdrawal", async () => {
        await configure();
        const { question, first, other } = await firstQuestion();
        await save({
            questionSlugId: question.slugId,
            answer: {
                questionType: "choice",
                optionSlugIds: [other.slugId],
            },
        });
        await save({
            questionSlugId: question.slugId,
            answer: { questionType: "choice", optionSlugIds: [first.slugId] },
        });
        expect(
            (await loadState()).answersByQuestionId.get(question.id)
                ?.optionSlugIds,
        ).toEqual([first.slugId]);
        expect(
            await db
                .select()
                .from(surveyAnswerOptionTable)
                .where(
                    and(
                        eq(
                            surveyAnswerOptionTable.surveyQuestionOptionId,
                            other.id,
                        ),
                        isNull(surveyAnswerOptionTable.deletedAt),
                    ),
                ),
        ).toHaveLength(0);
        await withdrawActivity();
        expect((await loadState()).answersByQuestionId.size).toBe(0);
        expect(
            await db
                .select()
                .from(surveyAnswerOptionTable)
                .where(isNull(surveyAnswerOptionTable.deletedAt)),
        ).toHaveLength(0);
        expect(
            await db
                .select()
                .from(surveyAnswerTable)
                .where(isNull(surveyAnswerTable.deletedAt)),
        ).toHaveLength(0);
    });

    it("loads selected options for counted survey participants", async () => {
        const { loadSurveyResultsContext } = await resultsModulePromise;
        await configure();
        const { question, other } = await firstQuestion();
        await save({
            questionSlugId: question.slugId,
            answer: {
                questionType: "choice",
                optionSlugIds: [other.slugId],
            },
        });
        const [conversation] = await db
            .select({ currentContentId: conversationTable.currentContentId })
            .from(conversationTable)
            .where(eq(conversationTable.id, conversationId));
        if (
            conversation?.currentContentId === null ||
            conversation?.currentContentId === undefined
        )
            throw new Error("Missing fixture conversation content");
        const [opinion] = await db
            .insert(opinionTable)
            .values({
                slugId: "opinion1",
                authorId: participantId,
                conversationId,
            })
            .returning();
        if (opinion === undefined) throw new Error("Missing fixture opinion");
        const [opinionContent] = await db
            .insert(opinionContentTable)
            .values({
                opinionId: opinion.id,
                conversationContentId: conversation.currentContentId,
                content: "Test statement",
                contentPlainText: "Test statement",
            })
            .returning();
        if (opinionContent === undefined)
            throw new Error("Missing fixture opinion content");
        await db
            .update(opinionTable)
            .set({ currentContentId: opinionContent.id })
            .where(eq(opinionTable.id, opinion.id));
        const [vote] = await db
            .insert(voteTable)
            .values({ authorId: participantId, opinionId: opinion.id })
            .returning();
        if (vote === undefined) throw new Error("Missing fixture vote");
        const [voteContent] = await db
            .insert(voteContentTable)
            .values({
                voteId: vote.id,
                opinionContentId: opinionContent.id,
                vote: "agree",
            })
            .returning();
        if (voteContent === undefined)
            throw new Error("Missing fixture vote content");
        await db
            .update(voteTable)
            .set({ currentContentId: voteContent.id })
            .where(eq(voteTable.id, vote.id));
        queries.length = 0;
        const publicContext = await loadSurveyResultsContext({
            db,
            conversationId,
        });
        const optionQueries = queries.filter((query) =>
            query.includes('"survey_answer_option"'),
        );
        expect(optionQueries).toHaveLength(1);
        expect(
            publicContext.participantStates[0]?.surveyState.answersByQuestionId.get(
                question.id,
            )?.optionSlugIds,
        ).toEqual([other.slugId]);
    });
});
