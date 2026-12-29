import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { getInbox, markNotificationsAsRead } from "../src/service/notification.js";
import {seedProjectSurvey} from "./fixtures/projectSurvey.js";
import {
    applyModeration,
    previewModeration,
} from "../src/service/participantModeration.js";
import { Script } from "@valkey/valkey-glide";
import { and, eq, inArray, sql } from "drizzle-orm";
import { withReplicas } from "drizzle-orm/pg-core";
import { pushTestSchema } from "./pushTestSchema.js";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Pool } from "pg";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import * as schema from "../src/shared-backend/schema.js";
import { gatheringCreation } from "../src/shared/gathering.js";
import { Dto } from "../src/shared/types/dto.js";
import * as gathering from "../src/service/gathering.js";
import { checkPublicGatheringWindow } from "../src/service/gatheringWindow.js";
import {
    approveContributionSubmission,
    changeContributionSubmission,
    saveContributionSubmission,
    readContributionSubmissions,
} from "../src/service/contributionSubmissions.js";
import { fetchGatheringDisplayCounts } from "../src/service/gatheringDisplayCounts.js";
import { readActivitySurveyReport } from "../src/service/activitySurveyReport.js";
import { readPublishedActivitySurvey } from "../src/service/publishedActivitySurvey.js";
import { savePublishedActivity } from "../src/service/publishedActivitySave.js";
import { fetchCurrentSurveyQuestionSources } from "../src/service/contentTranslation.js";
import { resolveConversationCreateTarget } from "../src/service/projectAccess.js";
import { insertInitialGatheringResponses } from "../src/service/gatheringPersistence.js";
import {
    zodSSEConversationSettingsUpdatedData,
    zodSSEEventDataByType,
} from "../src/shared/types/sse.js";
import { getConversationForEdit } from "../src/service/postEdit.js";
import { buildConversationEmailParticipationQuery } from "../src/shared-backend/conversationEmailUpdateParticipation.js";
import { mergeGuestIntoVerifiedUser } from "../src/service/merge.js";
import { guestReview } from "../src/service/guestReview.js";
import { readNotificationDecision } from "../src/service/notificationDecision.js";
import { selectFeedCandidates } from "../src/service/feedSelection.js";
import {
    createNewPost,
    normalizeCreateConversationRichText,
    closeConversation,
    openConversation,
    fetchPostBySlugId,
} from "../src/service/post.js";
import {
    getProjectManagementSettings,
    saveProjectManagementSettings,
} from "../src/service/administrator/project.js";
import { excludeAccountFromLiveInputs } from "../src/service/accountLiveInputs.js";
import { lockAccountConversations } from "../src/shared-backend/accountContributions.js";
import { createVoteBufferMock } from "./fixtures/voteBuffer.js";
import { requestGatheringContentTranslation } from "../src/service/gatheringTranslation.js";
import { createEagerGatheringTranslationWork } from "../src/service/gatheringTranslationScheduling.js";
import type { ContentDisplayRequest } from "../src/service/displayContent.js";
import { createTestPostgres } from "./testPostgres.js";

function first<T>(rows: T[]): T {
    const value = rows.at(0);
    if (value === undefined) throw new Error("Missing Gathering fixture");
    return value;
}
function barrier() {
    let resolve: () => void = () => undefined;
    const promise = new Promise<void>((complete) => {
        resolve = complete;
    });
    return { promise, resolve };
}

describe("Gathering backend", () => {
    const buffer = createVoteBufferMock();
    const pg = createTestPostgres("gathering_test");
    let client: postgres.Sql;
    let db: PostgresJsDatabase;
    beforeAll(async () => {
        const { client: sqlClient, connection } = await pg.start({
            max: 12,
            onnotice: () => undefined,
        });
        client = sqlClient;
        db = drizzle({ client });
        const pool = new Pool(connection);
        try {
            await pushTestSchema(drizzlePg({ client: pool }));
            await client.unsafe(
                readFileSync(
                    new URL(
                        "../database/flyway/V0148.1__initialize_participation.sql",
                        import.meta.url,
                    ),
                    "utf8",
                ),
            );
            await client.unsafe(
                readFileSync(
                    new URL(
                        "../database/flyway/V0148.2__activity_participation_milestones.sql",
                        import.meta.url,
                    ),
                    "utf8",
                ),
            );
        } finally {
            await pool.end();
        }
    }, 120_000);
    afterAll(pg.stop);

    async function identity() {
        const userId = randomUUID();
        const didWrite = `did:key:gathering-${userId}`;
        await db
            .insert(schema.userTable)
            .values({ id: userId, username: userId.slice(0, 20) });
        await db.insert(schema.deviceTable).values({
            userId,
            didWrite,
            userAgent: "Gathering test",
            sessionExpiry: new Date("2100-01-01"),
        });
        return { userId, didWrite };
    }
    const field = () => ({
        fieldId: randomUUID(),
        label: "Proposal",
        required: true,
        characterLimit: 500,
    });
    async function create({
        actor,
        input,
        database = db,
        translationEnabled = false,
    }: {
        actor: Awaited<ReturnType<typeof identity>>;
        input: z.input<typeof gatheringCreation>;
        database?: PostgresJsDatabase;
        translationEnabled?: boolean;
    }) {
        const request = Dto.createNewConversationRequest.parse({
            conversationType: "gathering",
            conversationTitle: "Gathering test",
            participationMode: "guest",
            isIndexed: true,
            gathering: input,
        });
        if (translationEnabled) {
            const { projectId } = await resolveConversationCreateTarget({
                db: database,
                userId: actor.userId,
                postAsOrganizationSlug: undefined,
                autoProvisionedDefaultLanguage: "en",
            });
            await database.update(schema.projectTable)
                .set({ dynamicTranslationEnabled: true })
                .where(eq(schema.projectTable.id, projectId));
            await database.insert(schema.projectTranslationTargetLanguageTable)
                .values({ projectId, languageCode: "fr" });
        }
        const created = await createNewPost({
            db: database,
            voteBuffer: buffer,
            request,
            normalizedRichText: { body: undefined, seedOpinions: [] },
            authorId: actor.userId,
            autoProvisionedDefaultLanguage: "en",
            isImporting: false,
            valkey: undefined,
        });
        if (!created.success) throw new Error("Gathering creation rejected");
        const conversationSlugId = created.conversationSlugId;
        const config = await gathering.loadGathering({
            db: database,
            didWrite: actor.didWrite,
            conversationSlugId,
        });
        const answer = (value: string) => [
            { fieldId: first(config.responseFormat).fieldId, value },
        ];
        return { actor, conversationSlugId, config, answer };
    }
    async function fixture({
        visibility = "everyone",
        translationEnabled = false,
    }: {
        visibility?: "everyone" | "facilitators";
        translationEnabled?: boolean;
    } = {}) {
        return await create({
            actor: await identity(),
            translationEnabled,
            input: {
                gatheringMode: "new",
                responseVisibility: visibility,
                responseFormat: [field()],
            },
        });
    }
    async function conversationRow({
        conversationSlugId,
    }: {
        conversationSlugId: string;
    }) {
        return first(
            await db
                .select()
                .from(schema.conversationTable)
                .where(eq(schema.conversationTable.slugId, conversationSlugId)),
        );
    }

    function amend({
        source,
        response: { responseSlugId, sourceVersion },
        visibility = "everyone",
        database,
    }: {
        source: Awaited<ReturnType<typeof fixture>>;
        response: { responseSlugId: string; sourceVersion: string };
        visibility?: "everyone" | "facilitators";
        database?: PostgresJsDatabase;
    }) {
        return create({
            database,
            actor: source.actor,
            input: {
                gatheringMode: "amend",
                responseVisibility: visibility,
                sourceConversationSlugId: source.conversationSlugId,
                selectedResponses: [{ responseSlugId, sourceVersion }],
            },
        });
    }

    async function save({
        f,
        actor,
        change,
        newSourceVersion,
    }: {
        f: Awaited<ReturnType<typeof fixture>>;
        actor: { didWrite: string };
        change: z.infer<typeof Dto.gatheringSaveRequest>["change"];
        newSourceVersion?: string;
    }) {
        return await gathering.saveGatheringResponse({
            db,
            didWrite: actor.didWrite,
            request: {
                conversationSlugId: f.conversationSlugId,
                change,
                newSourceVersion,
            },
            userAgent: "Gathering test",
            currentDisplayLanguage: "en",
        });
    }
    async function list({
        f,
        actor,
        view = "active",
    }: {
        f: Awaited<ReturnType<typeof fixture>>;
        actor?: { didWrite: string };
        view?: "active" | "own" | "moderation" | "public";
    }) {
        return await gathering.listGatheringResponses({
            db,
            didWrite: actor?.didWrite,
            request: {
                conversationSlugId: f.conversationSlugId,
                view,
                limit: 30,
            },
        });
    }

    it("aggregates project survey answers within the Gathering population and applies visibility first", async () => {
        const f = await fixture({ translationEnabled: true });
        const contributors = await Promise.all([identity(), identity()]);
        const [eligible, moderated] = contributors;
        const surveyOnly = await identity();
        for (const actor of contributors)
            await save({
                f,
                actor,
                change: { action: "submit", answers: f.answer("Collected") },
            });
        await db
            .update(schema.gatheringResponseTable)
            .set({ moderation: "hide" })
            .where(
                eq(schema.gatheringResponseTable.authorId, moderated.userId),
            );
        const activity = await conversationRow(f);
        const questionId = randomUUID();
        const included = randomUUID();
        const excluded = randomUUID();
        const respond = await seedProjectSurvey({
            db,
            projectId: activity.projectId,
                questions: [
                    {
                        id: questionId,
                        prompt: "Where do you live?",
                        isPublicAggregateSuppressionEnabled: true,
                        options: [
                            { id: included, label: "Nearby" },
                            { id: excluded, label: "Far away" },
                        ],
                    },
                ],
        });
        const [question]=await db.select().from(schema.surveyQuestionTable).where(eq(schema.surveyQuestionTable.projectQuestionId,questionId));
        if(!question.currentContentId)throw new Error("Missing prompt");
        await db.insert(schema.surveyQuestionContentTranslationTable).values({surveyQuestionContentId:question.currentContentId,displayLanguageCode:"fr",translatedQuestionText:"Où habitez-vous ?"});
        const choices=await db.select().from(schema.surveyQuestionOptionTable).where(eq(schema.surveyQuestionOptionTable.surveyQuestionId,question.id));
        await db.insert(schema.surveyQuestionOptionContentTranslationTable).values(choices.map(o=>{
            if(!o.currentContentId)throw new Error("Missing label");
            return {surveyQuestionOptionContentId:o.currentContentId,displayLanguageCode:"fr" as const,translatedOptionText:o.projectOptionId===included?"À proximité":"Loin"};
        }));
        for (const {userId} of [eligible,moderated,surveyOnly])
            await respond({questionId,userId,choice:userId===eligible.userId?included:excluded});
        const scope = {
            db,
            conversationSlugId: f.conversationSlugId,
            displayLanguage: "fr" as const,
        };
        const participant = { kind: "participant" } as const;
        const facilitator = {
            kind: "management",
            userId: f.actor.userId,
        } as const;
        const publicReport = await readActivitySurveyReport({
            ...scope,
            audience: participant,
        });
        expect(Dto.activitySurveyReportResponse.parse(publicReport)).toMatchObject({
            kind: "report",
            rows: [
                { optionId: included, option: "À proximité", isSuppressed: true, count: undefined },
                { optionId: excluded, option: "Loin", isSuppressed: true, count: undefined },
            ],
            questionDisplayContents: [{
                questionSlugId: questionId,
                sourceContent: { questionText: "Where do you live?" },
                displayContent: { mode: "translated", content: { questionText: "Où habitez-vous ?" } },
            }],
        });
        await db.update(schema.projectTable)
            .set({ dynamicTranslationEnabled: false })
            .where(eq(schema.projectTable.id, activity.projectId));
        const managedReport = await readActivitySurveyReport({
            ...scope,
            audience: facilitator,
        });
        expect(managedReport).toMatchObject({
            kind: "report",
            basis: "current",
            questionDisplayContents: [],
            rows: [
                { optionId: included, option: "Nearby", count: 1, surveyScope: "project" },
                { optionId: excluded, count: 0, surveyScope: "project" },
            ],
        });
        await gathering.manageGatheringResultsVisibility({
            db,
            conversationSlugId: f.conversationSlugId,
            userId: f.actor.userId,
            change: { expected: "everyone", visibility: "facilitators_only" },
        });
        await expect(
            readActivitySurveyReport({ ...scope, audience: participant }),
        ).resolves.toEqual({
            kind: "restricted",
            reason: "facilitators_only",
        });
    });

    const frenchDisplay: ContentDisplayRequest = {
        kind: "localized",
        displayLanguage: "fr",
        spokenLanguages: ["fr"],
    };

    it("revalidates the entire public window when a tail translation, edit or permission changes", async () => {
        const f = await fixture({ translationEnabled: true });
        const { conversationSlugId } = f;
        const tail = await save({
            f,
            actor: f.actor,
            change: { action: "submit", answers: f.answer("Original") },
        });
        const { id, gatheringConfigId } = await conversationRow(f);
        if (gatheringConfigId === null) throw new Error("Missing config");
        const authors = Array.from({ length: 100 }, () => randomUUID());
        await db.insert(schema.userTable).values(authors.map(id => ({ id, username: id.slice(0, 20) })));
        await db.transaction((tx) =>
            insertInitialGatheringResponses({
                tx,
                conversationId: id,
                configId: gatheringConfigId,
                responses: Array.from({ length: 100 }, (_, i) => ({
                    authorId: authors[i],
                    answers: f.answer(`Response ${String(i)}`),
                    source: undefined,
                })),
            }),
        );
        const scope = { db, displayPreferences: frenchDisplay };
        async function versions() {
            const page = (beforeResponseId?: number) =>
                gathering.listGatheringResponses({
                    ...scope,
                    didWrite: f.actor.didWrite,
                    request: {
                        conversationSlugId,
                        view: "public",
                        limit: 100,
                        beforeResponseId,
                    },
                });
            const head = await page();
            const last = await page(head.nextCursor);
            expect(last.responses.map((row) => row.responseSlugId)).toEqual([
                tail.responseSlugId,
            ]);
            return Dto.publicGatheringWindowRequest.parse({
                conversationSlugId,
                pageVersions: [head.pageVersion, last.pageVersion],
            });
        }
        const check = (window: Awaited<ReturnType<typeof versions>>) =>
            checkPublicGatheringWindow({ ...scope, ...window });
        const original = await versions();
        expect(await check(original)).toEqual({ status: "current" });
        const content = first(
            await db
                .select()
                .from(schema.gatheringResponseContentTable)
                .where(
                    eq(
                        schema.gatheringResponseContentTable.publicId,
                        tail.sourceVersion,
                    ),
                ),
        );
        await db.insert(schema.gatheringAnswerTranslationTable).values({
            contentId: content.id,
            fieldId: first(f.config.responseFormat).fieldId,
            displayLanguageCode: "fr",
            translatedValue: "Traduction",
            sourceLanguageCode: "en",
        });
        expect(await check(original)).toEqual({ status: "changed" });
        const translated = await versions();
        expect(await check(translated)).toEqual({ status: "current" });
        await save({
            f,
            actor: f.actor,
            change: {
                action: "edit",
                responseSlugId: tail.responseSlugId,
                sourceVersion: tail.sourceVersion,
                answers: f.answer("Edited"),
            },
        });
        expect(await check(translated)).toEqual({ status: "changed" });
        const edited = await versions();
        await gathering.manageGatheringResultsVisibility({
            db,
            conversationSlugId,
            userId: f.actor.userId,
            change: { expected: "everyone", visibility: "facilitators_only" },
        });
        expect(await check(edited)).toEqual({ status: "restricted" });
    });

    it("translates participant answers only on demand for the requested revision, keeping originals editable", async () => {
        const f = await fixture({ translationEnabled: true });
        const response = await save({
            f,
            actor: f.actor,
            change: { action: "submit", answers: f.answer("Original answer") },
        });
        const read = () =>
            gathering.readGatheringResponse({
                db,
                didWrite: f.actor.didWrite,
                displayPreferences: frenchDisplay,
                request: {
                    conversationSlugId: f.conversationSlugId,
                    responseSlugId: response.responseSlugId,
                },
            });
        await db.transaction((tx) =>
            createEagerGatheringTranslationWork({
                tx,
                conversationSlugId: f.conversationSlugId,
                now: new Date(),
            }),
        );
        expect((await read()).displayContent).toMatchObject({
            mode: "original",
            translationControl: { status: "not_requested" },
        });
        await requestGatheringContentTranslation({
            db,
            didWrite: f.actor.didWrite,
            valkey: undefined,
            queueScript: new Script("return 0"),
            now: new Date(),
            log: { info: vi.fn(), error: vi.fn() },
            targetLanguageCode: "fr",
            requestMode: "queue_if_missing",
            beforeQueueTranslationWork: vi.fn(),
            subject: {
                kind: "gathering_response",
                conversationSlugId: f.conversationSlugId,
                responseSlugId: response.responseSlugId,
                sourceVersion: response.sourceVersion,
            },
        });
        expect((await read()).displayContent).toMatchObject({
            mode: "original",
            translationControl: { status: "pending" },
        });
        const fieldId = first(f.config.responseFormat).fieldId;
        const content = first(
            await db
                .select()
                .from(schema.gatheringResponseContentTable)
                .where(
                    eq(
                        schema.gatheringResponseContentTable.publicId,
                        response.sourceVersion,
                    ),
                ),
        );
        const expandedTranslation = "Une réponse traduite ".repeat(50);
        await db.insert(schema.gatheringFieldTranslationTable).values({
            fieldId,
            displayLanguageCode: "fr",
            translatedLabel: "Proposition",
            sourceLanguageCode: "en",
        });
        await db.insert(schema.gatheringAnswerTranslationTable).values({
            contentId: content.id,
            fieldId,
            displayLanguageCode: "fr",
            translatedValue: expandedTranslation,
            sourceLanguageCode: "en",
        });
        const loaded = await gathering.loadGathering({
            db,
            didWrite: f.actor.didWrite,
            conversationSlugId: f.conversationSlugId,
            displayPreferences: frenchDisplay,
        });
        expect(loaded.fieldDisplayContent).toMatchObject([
            {
                fieldId,
                displayContent: {
                    sourceVersion: fieldId,
                    mode: "translated",
                    content: { text: "Proposition" },
                },
            },
        ]);
        const translated = await read();
        expect(Dto.gatheringResponse.parse(translated)).toEqual(translated);
        expect(translated.answers).toEqual(f.answer("Original answer"));
        expect(translated.displayContent).toMatchObject({
            sourceVersion: response.sourceVersion,
            mode: "translated",
            content: { answers: [{ fieldId, value: expandedTranslation }] },
        });
        const edited = await save({
            f,
            actor: f.actor,
            change: {
                action: "edit",
                responseSlugId: response.responseSlugId,
                sourceVersion: response.sourceVersion,
                answers: f.answer("Edited original"),
            },
        });
        expect(edited.sourceVersion).not.toBe(response.sourceVersion);
        expect((await read()).displayContent).toMatchObject({
            sourceVersion: edited.sourceVersion,
            mode: "original",
            translationControl: { status: "not_requested" },
            content: { answers: f.answer("Edited original") },
        });
        const history = () =>
            gathering.readGatheringResponseHistory({
                db,
                didWrite: f.actor.didWrite,
                displayPreferences: frenchDisplay,
                request: {
                    conversationSlugId: f.conversationSlugId,
                    responseSlugId: response.responseSlugId,
                    limit: 50,
                },
            });
        expect(
            (await history()).find(
                ({ sourceVersion }) => sourceVersion === response.sourceVersion,
            )?.displayContent,
        ).toMatchObject({
            mode: "translated",
            content: { answers: [{ fieldId, value: expandedTranslation }] },
        });
        const { projectId } = await conversationRow(f);
        await db
            .update(schema.projectTable)
            .set({ dynamicTranslationEnabled: false })
            .where(eq(schema.projectTable.id, projectId));
        const afterDisable = await history();
        expect(
            afterDisable.every(
                ({ displayContent }) =>
                    displayContent.status === "available" &&
                    displayContent.mode === "original" &&
                    displayContent.translationControl === null,
            ),
        ).toBe(true);
    });

    it("prepares organizer content across all activities when a project enables translation", async () => {
        const f = await fixture();
        const conversation = await conversationRow(f);
        const project = first(
            await db
                .select()
                .from(schema.projectTable)
                .where(eq(schema.projectTable.id, conversation.projectId)),
        );
        const userId = f.actor.userId;
        const projectSlugId = project.slugId;
        for (const conversationTitle of ["Allocate the budget", "Plan spending"]) {
            const request = Dto.createNewConversationRequest.parse({
                conversationType: "prioritizing",
                prioritizationType: "qv",
                conversationTitle,
                participationMode: "guest",
                isIndexed: false,
                creditPricing: "quadratic",
                allowOpposition: false,
                seedStatements: [
                    { content: "Library" },
                    { content: "Public transport" },
                ],
            });
            const normalized = normalizeCreateConversationRichText(request);
            if (!normalized.success) throw new Error("Invalid statements");
            const result = await createNewPost({
                db,
                voteBuffer: buffer,
                request,
                normalizedRichText: normalized.content,
                authorId: userId,
                autoProvisionedDefaultLanguage: "en",
                isImporting: false,
                valkey: undefined,
            });
            expect(result.success).toBe(true);
        }
        await save({
            f,
            actor: await identity(),
            change: {
                action: "submit",
                answers: f.answer("A participant idea"),
            },
        });
        const { editToken, participationMode } =
            await getProjectManagementSettings({
                db,
                userId,
                projectSlugId,
            });
        if (conversation.currentContentId === null)
            throw new Error("Missing title");
        await db.insert(schema.conversationContentTranslationTable).values([
            {
                conversationContentId: conversation.currentContentId,
                displayLanguageCode: "de",
                translatedTitle: "Ideen",
            },
            {
                conversationContentId: conversation.currentContentId,
                displayLanguageCode: "en",
                translatedTitle: "Ideas",
                sourceLanguageCode: "ja",
            },
        ]);
        const queued: number[] = [];
        const { queries, instrumented } = recordQueries();
        await saveProjectManagementSettings({
            db: instrumented,
            userId,
            request: {
                editToken,
                projectSlugId,
                defaults: {
                    participationMode,
                    languageSettings: {
                        dynamicTranslationEnabled: true,
                        targetLanguageCodes: ["fr", "de"],
                    },
                },
            },
            googleCloudCredentials: undefined,
            enqueueTranslationWork: async (ids) => {
                queued.push(...ids);
            },
        });
        const titles = queries.filter(
            (query) =>
                query.startsWith("select") &&
                query.includes('"conversation_content_translation"'),
        );
        expect(titles).toHaveLength(1);
        const work = schema.contentTranslationWorkTable;
        const activity = schema.conversationTable;
        const scheduledTitles = await db
            .select({ language: work.displayLanguageCode })
            .from(work)
            .where(
                and(
                    eq(work.conversationId, conversation.id),
                    eq(work.sourceKind, "conversation"),
                    inArray(work.id, queued),
                ),
            );
        expect(scheduledTitles.map((row) => row.language).sort()).toEqual([
            "en",
            "fr",
        ]);
        const rows = await db
            .select({
                kind: work.sourceKind,
            })
            .from(work)
            .innerJoin(activity, eq(activity.id, work.conversationId))
            .where(
                and(
                    eq(activity.projectId, project.id),
                    eq(work.displayLanguageCode, "fr"),
                    inArray(work.id, queued),
                ),
            );
        expect(rows.map(({ kind }) => kind).sort()).toEqual([
            "conversation",
            "conversation",
            "conversation",
            "gathering_field",
            "ranking_item",
            "ranking_item",
            "ranking_item",
            "ranking_item",
        ]);
    });

    it("prepares corrected activity survey choices, excluding retired questions", async () => {
        const f = await fixture({ translationEnabled: true });
        const scope = {
            db,
            userId: f.actor.userId,
            conversationSlugId: f.conversationSlugId,
        };
        const conversationId = (await conversationRow(f)).id;
        const sources = () =>
            fetchCurrentSurveyQuestionSources({
                db,
                conversationId,
                conversationSlugId: f.conversationSlugId,
            });
        const work = schema.contentTranslationWorkTable;
        const queued: number[] = [];
        const saveSurvey = async (
            surveyConfig: z.infer<
                typeof Dto.publishedActivitySurveyChange
            >["surveyConfig"],
        ) => {
            const { version } = await readPublishedActivitySurvey(scope);
            await savePublishedActivity({
                db,
                userId: scope.userId,
                voteBuffer: buffer,
                valkey: undefined,
                request: {
                    method: "gathering",
                    conversationSlugId: scope.conversationSlugId,
                    saveId: randomUUID(),
                    survey: { surveyConfig, expectedVersion: version },
                },
                scheduleTranslations: async (ids) => {
                    queued.push(...ids);
                },
            });
        };
        await saveSurvey({
            questions: [
                {
                    questionType: "choice",
                    choiceDisplay: "list",
                    questionText: "Where do you live?",
                    isRequired: false,
                    isPublicAggregateSuppressionEnabled: true,
                    displayOrder: 0,
                    constraints: {
                        type: "choice",
                        minSelections: 1,
                        maxSelections: 1,
                    },
                    options: [
                        { optionText: "Near the library", displayOrder: 0 },
                        { optionText: "Elsewhere", displayOrder: 1 },
                    ],
                },
            ],
        });
        const original = first(await sources());
        const { surveyConfig } = await readPublishedActivitySurvey(scope);
        if (!surveyConfig) throw new Error("Missing survey");
        first(first(surveyConfig.questions).options).optionText =
            "Near the public library";
        await saveSurvey(surveyConfig);
        const current = first(await sources());
        expect(current.contentId).toBe(original.contentId);
        const options = (source: typeof current) =>
            new Set(source.options.map(({ contentId }) => contentId));
        expect(options(current)).not.toEqual(options(original));
        const jobs = await db
            .select({
                options: work.surveyQuestionOptionContentIds,
            })
            .from(work)
            .where(
                and(
                    eq(work.surveyQuestionContentId, current.contentId),
                    eq(work.displayLanguageCode, "fr"),
                    inArray(work.id, queued),
                ),
            );
        expect(jobs).toHaveLength(2);
        expect(jobs.map((job) => new Set(job.options))).toEqual(
            expect.arrayContaining([options(original), options(current)]),
        );
        await saveSurvey(null);
        expect(await sources()).toEqual([]);
    });

    it("never queues private response text and reuses current private-access authorization", async () => {
        const f = await fixture({
            visibility: "facilitators",
            translationEnabled: true,
        });
        const response = await save({
            f,
            actor: f.actor,
            change: { action: "submit", answers: f.answer("Private answer") },
        });
        const beforeQueueTranslationWork = vi.fn();
        const params = {
            db,
            valkey: undefined,
            queueScript: new Script("return 0"),
            now: new Date(),
            log: { info: vi.fn(), error: vi.fn() },
            didWrite: f.actor.didWrite,
            subject: {
                kind: "gathering_response" as const,
                conversationSlugId: f.conversationSlugId,
                responseSlugId: response.responseSlugId,
                sourceVersion: response.sourceVersion,
            },
            targetLanguageCode: "fr" as const,
            requestMode: "queue_if_missing" as const,
            beforeQueueTranslationWork,
        };
        const own = await requestGatheringContentTranslation(params);
        expect(own?.content).toMatchObject({ kind: "original_only" });
        expect(beforeQueueTranslationWork).not.toHaveBeenCalled();
        const content = first(
            await db
                .select()
                .from(schema.gatheringResponseContentTable)
                .where(
                    eq(
                        schema.gatheringResponseContentTable.publicId,
                        response.sourceVersion,
                    ),
                ),
        );
        expect(
            await db
                .select()
                .from(schema.contentTranslationWorkTable)
                .where(
                    eq(
                        schema.contentTranslationWorkTable
                            .gatheringResponseContentId,
                        content.id,
                    ),
                ),
        ).toEqual([]);
        const stranger = await identity();
        expect(
            await requestGatheringContentTranslation({
                ...params,
                didWrite: stranger.didWrite,
            }),
        ).toBeUndefined();
        expect(beforeQueueTranslationWork).not.toHaveBeenCalled();
    });

    it("does rate-limit I/O outside lifecycle locks and rechecks revocation before queueing", async () => {
        const f = await fixture();
        const response = await save({
            f,
            actor: f.actor,
            change: { action: "submit", answers: f.answer("Public answer") },
        });
        const conversation = await conversationRow(f);
        await db.update(schema.projectTable)
            .set({ dynamicTranslationEnabled: true })
            .where(eq(schema.projectTable.id, conversation.projectId));
        await db.insert(schema.projectTranslationTargetLanguageTable)
            .values({ projectId: conversation.projectId, languageCode: "fr" });
        const beforeQueueTranslationWork = vi.fn(async () => {
            await db.transaction(async (tx) => {
                await tx.execute(sql`SET LOCAL lock_timeout = '500ms'`);
                await tx
                    .update(schema.projectTable)
                    .set({ dynamicTranslationEnabled: false })
                    .where(eq(schema.projectTable.id, conversation.projectId));
            });
        });
        const result = await requestGatheringContentTranslation({
            db,
            didWrite: f.actor.didWrite,
            valkey: undefined,
            queueScript: new Script("return 0"),
            now: new Date(),
            log: { info: vi.fn(), error: vi.fn() },
            targetLanguageCode: "fr",
            requestMode: "queue_if_missing",
            beforeQueueTranslationWork,
            subject: {
                kind: "gathering_response",
                conversationSlugId: f.conversationSlugId,
                responseSlugId: response.responseSlugId,
                sourceVersion: response.sourceVersion,
            },
        });
        expect(beforeQueueTranslationWork).toHaveBeenCalledOnce();
        expect(result?.content.kind).toBe("original_only");
        const contents = db
            .select({ id: schema.gatheringResponseContentTable.id })
            .from(schema.gatheringResponseContentTable)
            .where(
                eq(
                    schema.gatheringResponseContentTable.publicId,
                    response.sourceVersion,
                ),
            );
        expect(
            await db
                .select()
                .from(schema.contentTranslationWorkTable)
                .where(
                    inArray(
                        schema.contentTranslationWorkTable
                            .gatheringResponseContentId,
                        contents,
                    ),
                ),
        ).toEqual([]);
    });

    function recordQueries() {
        const queries: string[] = [];
        const instrumented = drizzle({
            client,
            logger: { logQuery: (query) => queries.push(query) },
        });
        return { queries, instrumented };
    }

    it("creates real Gathering conversations and rejects a seventh SQL field", async () => {
        const f = await fixture();
        expect(f.config.gatheringMode).toBe("new");
        const conversation = await conversationRow(f);
        const configId = conversation.gatheringConfigId;
        if (configId === null) throw new Error("Missing Gathering config");
        await expect(
            db.insert(schema.gatheringFieldTable).values({
                configId,
                position: 7,
                label: "Overflow",
                required: false,
                characterLimit: 100,
            }),
        ).rejects.toThrow();
        expect(conversation.polisConfigId).toBeNull();
        expect(conversation.rankingConfigId).toBeNull();
        expect(conversation.creditVotingConfigId).toBeNull();
    });
    it("checks current ownership and private counts in one statement", async () => {
        const source = await fixture({ visibility: "facilitators" });
        const destination = await fixture();
        await save({
            f: source,
            actor: await identity(),
            change: { action: "submit", answers: source.answer("Private") },
        });
        const conversation = await conversationRow(source);
        const destinationConversation = await conversationRow(destination);
        const { queries, instrumented } = recordQueries();
        const counts = async (userId: string) => {
            const result = await fetchGatheringDisplayCounts({
                db: instrumented,
                conversationIds: [conversation.id],
                userId,
            });
            return result.get(conversation.id);
        };
        const visible = { responseCount: 1, participantCount: 1 };
        const hidden = { responseCount: 0, participantCount: 0 };
        expect(await counts(source.actor.userId)).toEqual(visible);
        expect(queries).toHaveLength(1);
        await db
            .update(schema.conversationTable)
            .set({ projectId: destinationConversation.projectId })
            .where(eq(schema.conversationTable.id, conversation.id));
        expect(await counts(source.actor.userId)).toEqual(hidden);
        expect(
            (await list({ f: source, actor: source.actor })).responses,
        ).toHaveLength(0);
        expect(await counts(destination.actor.userId)).toEqual(visible);
        await db
            .update(schema.organizationMembershipTable)
            .set({ deletedAt: new Date() })
            .where(
                eq(
                    schema.organizationMembershipTable.userId,
                    destination.actor.userId,
                ),
            );
        expect(await counts(destination.actor.userId)).toEqual(hidden);
    });
    async function setProjectVisibility({
        conversationSlugId,
        directoryVisibility,
    }: {
        conversationSlugId: string;
        directoryVisibility: "listed" | "unlisted";
    }) {
        await db
            .update(schema.projectTable)
            .set({ directoryVisibility })
            .from(schema.conversationTable)
            .where(
                and(
                    eq(
                        schema.projectTable.id,
                        schema.conversationTable.projectId,
                    ),
                    eq(schema.conversationTable.slugId, conversationSlugId),
                ),
            );
    }

    it("only announces listed public responses and never includes their content", async () => {
        const hidden = await fixture({ visibility: "facilitators" });
        const published = await fixture();
        await setProjectVisibility({
            conversationSlugId: published.conversationSlugId,
            directoryVisibility: "unlisted",
        });
        const submit = async (f: typeof published) =>
            await save({
                f,
                actor: await identity(),
                change: { action: "submit", answers: f.answer("A proposal") },
            });
        const outbox = schema.realtimeEventOutboxTable;
        const topics = schema.realtimeEventOutboxTopicTable;
        const announcements = async () =>
            await db
                .select({ payload: outbox.payload, topic: topics.topic })
                .from(outbox)
                .leftJoin(topics, eq(topics.eventId, outbox.id))
                .where(eq(outbox.eventType, "gathering_responses_updated"))
                .orderBy(outbox.id);
        const before = await announcements();
        await submit(hidden);
        await submit(published);
        expect(await announcements()).toEqual(before);
        await setProjectVisibility({
            conversationSlugId: published.conversationSlugId,
            directoryVisibility: "listed",
        });
        await submit(published);
        const after = await announcements();
        const { timestamp } =
            zodSSEEventDataByType.gathering_responses_updated.parse(
                after.at(-1)?.payload,
            );
        expect(after).toEqual([
            ...before,
            {
                topic: `conversation:${published.conversationSlugId}`,
                payload: {
                    conversationSlugId: published.conversationSlugId,
                    timestamp,
                },
            },
        ]);
    });

    it("loads conversation details before publication reaches the replica", async () => {
        await db.transaction(
            async (staleReader) => {
                await staleReader
                    .select({ id: schema.conversationTable.id })
                    .from(schema.conversationTable)
                    .limit(1);
                const { conversationSlugId } = await fixture();
                const detail = await fetchPostBySlugId({
                    db: withReplicas(db, [staleReader]),
                    conversationSlugId,
                    baseImageServiceUrl: "https://images.example.test",
                });
                expect(detail.metadata.conversationSlugId).toBe(
                    conversationSlugId,
                );
            },
            { isolationLevel: "repeatable read", accessMode: "read only" },
        );
    });

    it("hydrates metadata and both feed orders without requiring numerical analysis snapshots", async () => {
        const f = await fixture({ visibility: "facilitators" });
        await setProjectVisibility({
            conversationSlugId: f.conversationSlugId,
            directoryVisibility: "listed",
        });
        await save({
            f,
            actor: await identity(),
            change: { action: "submit", answers: f.answer("Private") },
        });
        expect((await list({ f, actor: f.actor })).accessibleCount).toBe(1);
        expect(await list({ f, actor: f.actor, view: "public" })).toMatchObject({
            accessibleCount: 0,
            responses: [],
        });
        const loaded = await fetchPostBySlugId({
            db,
            conversationSlugId: f.conversationSlugId,
            baseImageServiceUrl: "https://images.example.test",
        });
        expect(loaded.metadata).toMatchObject({
            conversationType: "gathering",
            responseCount: 0,
            participantCount: 0,
            moderatedOpinionCount: 0,
            hiddenOpinionCount: 0,
        });
        expect(loaded.metadata.conversationViewSnapshotId).toBeUndefined();
        const facilitator = await fetchPostBySlugId({
            db,
            conversationSlugId: f.conversationSlugId,
            personalizedUserId: f.actor.userId,
            baseImageServiceUrl: "https://images.example.test",
        });
        expect(facilitator.metadata).toMatchObject({
            responseCount: 1,
            participantCount: 1,
        });
        for (const sortAlgorithm of ["new", "following"]) {
            const feed = await selectFeedCandidates({
                db,
                purpose: "head",
                request: Dto.fetchFeedRequest.parse({
                    sortAlgorithm,
                    cursor: null,
                }),
            });
            expect(
                feed.rows.some((row) => row.slugId === f.conversationSlugId),
            ).toBe(true);
            const filtered = await selectFeedCandidates({
                db,
                purpose: "head",
                request: Dto.fetchFeedRequest.parse({
                    sortAlgorithm,
                    cursor: null,
                    polisAndBwsOnly: true,
                }),
            });
            expect(
                filtered.rows.some(
                    (row) => row.slugId === f.conversationSlugId,
                ),
            ).toBe(false);
        }
    });
    it("allows concurrent readers while preserving the lifecycle lock boundary", async () => {
        const f = await fixture();
        await db.transaction(async (firstReader) => {
            await firstReader
                .select({ id: schema.conversationTable.id })
                .from(schema.conversationTable)
                .where(
                    eq(schema.conversationTable.slugId, f.conversationSlugId),
                )
                .for("share");
            await db.transaction(async (secondReader) => {
                await secondReader.execute(
                    sql`set local lock_timeout = '500ms'`,
                );
                const loaded = await gathering.loadGathering({
                    db: secondReader,
                    didWrite: undefined,
                    conversationSlugId: f.conversationSlugId,
                });
                expect(loaded.isClosed).toBe(false);
            });
        });
    });
    it("aggregates edits across acknowledgements without losing a concurrent response or exposing private activity", async () => {
        const f = await fixture({ visibility: "facilitators" });
        const actor = await identity();
        const owner = { db, userId: f.actor.userId };
        const read = async () =>
            Dto.fetchInboxResponse.parse(await getInbox(owner));
        const original = await save({
            f,
            actor,
            change: { action: "submit", answers: f.answer("First") },
        });
        const initial = await read();
        expect(initial.unreadCount).toBe(2);
        expect(initial.sources).toHaveLength(2);
        expect(initial.notificationList).toContainEqual(
            expect.objectContaining({ kind: "milestone", count: 1 }),
        );
        const summary = initial.notificationList.find(
            (row) =>
                row.type === "activity_summary" && row.kind === "contributions",
        );
        if (summary?.type !== "activity_summary")
            throw new Error("Missing summary");
        expect(summary).toMatchObject({
            count: 1,
            updatedCount: 0,
            contributionSlugId: original.responseSlugId,
        });
        expect(
            (await getInbox({ db, userId: actor.userId })).notificationList,
        ).toEqual([]);
        const edit = await save({
            f,
            actor,
            change: {
                action: "edit",
                responseSlugId: original.responseSlugId,
                sourceVersion: original.sourceVersion,
                answers: f.answer("Revised"),
            },
        });
        await save({
            f,
            actor: await identity(),
            change: { action: "submit", answers: f.answer("Another") },
        });
        await markNotificationsAsRead({
            ...owner,
            scope: "inbox",
            row: { slugId: summary.slugId, version: summary.version },
        });
        expect((await read()).notificationList).toContainEqual(
            expect.objectContaining({
                kind: "contributions",
                count: 2,
                updatedCount: 0,
                isRead: false,
            }),
        );
        await markNotificationsAsRead({ ...owner, scope: "inbox" });
        expect(
            (await getInbox({ ...owner, unreadOnly: true })).notificationList,
        ).toEqual([]);
        const revised = await save({
            f,
            actor,
            change: {
                action: "edit",
                responseSlugId: original.responseSlugId,
                sourceVersion: edit.sourceVersion,
                answers: f.answer("Final"),
            },
        });
        expect(
            (await getInbox({ ...owner, unreadOnly: true })).notificationList,
        ).toMatchObject([{ kind: "contributions", count: 0, updatedCount: 1 }]);
        await submitEdit({
            f,
            didWrite: actor.didWrite,
            sourceVersion: revised.sourceVersion,
        });
        expect((await read()).notificationList).toContainEqual(
            expect.objectContaining({ kind: "review", count: 1 }),
        );
    });

    it("paginates immutable history by a version owned by the requested response", async () => {
        const f = await fixture();
        const actor = await identity();
        const original = await save({
            f,
            actor,
            change: { action: "submit", answers: f.answer("First") },
        });
        const edited = await save({
            f,
            actor,
            change: {
                action: "edit",
                responseSlugId: original.responseSlugId,
                sourceVersion: original.sourceVersion,
                answers: f.answer("Second"),
            },
        });
        const request = {
            conversationSlugId: f.conversationSlugId,
            responseSlugId: original.responseSlugId,
        };
        expect(
            (
                await gathering.readGatheringResponse({
                    db,
                    didWrite: actor.didWrite,
                    request,
                })
            ).sourceVersion,
        ).toBe(edited.sourceVersion);
        const page = (beforeSourceVersion?: string) =>
            gathering.readGatheringResponseHistory({
                db,
                didWrite: actor.didWrite,
                request: { ...request, limit: 1, beforeSourceVersion },
            });
        expect(await page()).toMatchObject([
            { sourceVersion: edited.sourceVersion },
        ]);
        expect(await page(edited.sourceVersion)).toMatchObject([
            { sourceVersion: original.sourceVersion },
        ]);
        const other = await save({
            f,
            actor: await identity(),
            change: { action: "submit", answers: f.answer("Other") },
        });
        await expect(page(other.sourceVersion)).rejects.toThrow(
            "Version not found",
        );
    });
    it("serializes simultaneous submissions and retains immutable, conflict-aware versions", async () => {
        const f = await fixture();
        const actor = await identity();
        const results = await Promise.allSettled(
            [1, 2].map(() =>
                save({
                    f,
                    actor,
                    change: { action: "submit", answers: f.answer("Original") },
                }),
            ),
        );
        expect(
            results.filter((result) => result.status === "fulfilled"),
        ).toHaveLength(1);
        const original = first((await list({ f, actor })).responses);
        const same = await save({
            f,
            actor,
            change: {
                action: "edit",
                responseSlugId: original.responseSlugId,
                sourceVersion: original.sourceVersion,
                answers: f.answer("Original"),
            },
        });
        expect(same.sourceVersion).toBe(original.sourceVersion);
        const edited = await save({
            f,
            actor,
            change: {
                action: "edit",
                responseSlugId: original.responseSlugId,
                sourceVersion: original.sourceVersion,
                answers: f.answer("Updated"),
            },
        });
        expect(edited.sourceVersion).not.toBe(original.sourceVersion);
        await expect(
            save({
                f,
                actor,
                change: {
                    action: "edit",
                    responseSlugId: original.responseSlugId,
                    sourceVersion: original.sourceVersion,
                    answers: f.answer("Stale"),
                },
            }),
        ).rejects.toThrow("Response changed");
        const history = await gathering.readGatheringResponseHistory({
            db,
            didWrite: actor.didWrite,
            request: {
                conversationSlugId: f.conversationSlugId,
                responseSlugId: original.responseSlugId,
                limit: 50,
            },
        });
        expect(history.map((version) => first(version.answers).value)).toEqual([
            "Updated",
            "Original",
        ]);
        await expect(
            save({
                f,
                actor: f.actor,
                change: {
                    action: "edit",
                    responseSlugId: original.responseSlugId,
                    sourceVersion: edited.sourceVersion,
                    answers: f.answer("Facilitator rewrite"),
                },
            }),
        ).rejects.toThrow();
    });
    it("confirms both participant edits when two tabs submit identical changes from the same version", async () => {
        const f = await fixture();
        const actor = await identity();
        const { conversationSlugId } = f;
        const { responseSlugId, sourceVersion } = await save({
            f,
            actor,
            change: { action: "submit", answers: f.answer("Original") },
        });
        const versions = [randomUUID(), randomUUID()];
        for (const newSourceVersion of versions) {
            await save({
                f,
                actor,
                newSourceVersion,
                change: {
                    action: "edit",
                    responseSlugId,
                    sourceVersion,
                    answers: f.answer("Same edit"),
                },
            });
        }
        for (const newSourceVersion of versions) {
            const receipt = await gathering.readParticipantGathering({
                db,
                userId: actor.userId,
                request: {
                    conversationSlugId,
                    outcome: { kind: "save", newSourceVersion },
                },
            });
            expect(receipt.confirmed).toBe(true);
            expect(receipt.response?.sourceVersion).toBe(versions.at(-1));
        }
    });
    it.each(["everyone", "facilitators"] as const)(
        "publishes only reviewed Gathering revisions without requesting translations (visibility: %s)",
        async (visibility) => {
            const f = await fixture({ visibility, translationEnabled: true });
            const { conversationSlugId } = f;
            const { didWrite } = await identity();
            await db
                .update(schema.conversationTable)
                .set({ preModerationEnabledOverride: true })
                .where(eq(schema.conversationTable.slugId, conversationSlugId));
            const submissionSlugId = randomUUID()
                .replaceAll("-", "")
                .slice(0, 22);
            const submit = (expectedRevision: number) =>
                saveContributionSubmission({
                    db,
                    voteBuffer: buffer,
                    didWrite,
                    request: {
                        conversationSlugId,
                        submissionSlugId,
                        expectedRevision,
                        body: {
                            kind: "gatheringResponse",
                            answers: f.answer(
                                `Answer ${String(expectedRevision)}`,
                            ),
                        },
                    },
                });
            await submit(0);
            await submit(1);
            expect((await list({ f, actor: f.actor })).responses).toHaveLength(
                0,
            );
            const approve = (expectedRevision: number) =>
                approveContributionSubmission({
                    db,
                    didWrite: f.actor.didWrite,
                    voteBuffer: buffer,
                    valkey: undefined,
                    request: {
                        conversationSlugId,
                        submissionSlugId,
                        expectedRevision,
                    },
                });
            await expect(approve(1)).rejects.toMatchObject({ statusCode: 409 });
            await approve(2);
            await expect(approve(2)).rejects.toMatchObject({ statusCode: 409 });
            const receipts = await readContributionSubmissions({
                db,
                didWrite,
                request: { conversationSlugId, audience: "author" },
            });
            expect(receipts.submissions).toMatchObject([
                { status: "approved", body: { answers: f.answer("Answer 1") } },
            ]);
            expect((await list({ f, actor: f.actor })).responses).toHaveLength(
                1,
            );
            const published = async () =>
                first((await list({ f, actor: f.actor })).responses);
            const before = await published();
            const replacement = {
                conversationSlugId,
                submissionSlugId: randomUUID().replaceAll("-", "").slice(0, 22),
            };
            await saveContributionSubmission({
                db,
                voteBuffer: buffer,
                didWrite,
                request: {
                    ...replacement,
                    expectedRevision: 0,
                    body: {
                        kind: "gatheringResponse",
                        sourceVersion: before.sourceVersion,
                        answers: f.answer("Replacement"),
                    },
                },
            });
            expect((await published()).sourceVersion).toBe(
                before.sourceVersion,
            );
            await approveContributionSubmission({
                db,
                didWrite: f.actor.didWrite,
                voteBuffer: buffer,
                valkey: undefined,
                request: { ...replacement, expectedRevision: 1 },
            });
            expect((await published()).answers).toEqual(
                f.answer("Replacement"),
            );
            expect((await list({ f })).responses).toHaveLength(
                visibility === "everyone" ? 1 : 0,
            );
            const { id } = await conversationRow(f);
            const work = schema.contentTranslationWorkTable;
            expect(
                await db
                    .select({ id: work.id })
                    .from(work)
                    .where(
                        and(
                            eq(work.conversationId, id),
                            eq(work.sourceKind, "gathering_response"),
                        ),
                    ),
            ).toEqual([]);
        },
    );
    it("keeps a bulk-moved facilitator-only response private and blocks further edits", async () => {
        const f = await fixture({ visibility: "facilitators" });
        const actor = await identity();
        const saved = await save({
            f,
            actor,
            change: { action: "submit", answers: f.answer("Private") },
        });
        const target = {
            conversationSlugId: f.conversationSlugId,
            contributionSlugId: saved.responseSlugId,
            scope: "activity" as const,
        };
        const viewer = { db, userId: f.actor.userId };
        const { revision, contributions } = await previewModeration({
            ...viewer,
            target,
        });
        expect(contributions).toMatchObject([{ text: "Private" }]);
        const publicEvents = () => db.$count(schema.realtimeEventOutboxTable);
        const before = await publicEvents();
        await applyModeration({
            ...viewer,
            valkey: undefined,
            request: {
                ...target,
                decisionSlugId: randomUUID(),
                revision,
                moveAll: true,
                restriction: "contributions",
                reason: "spam",
                explanation: "",
            },
        });
        expect(await publicEvents()).toBe(before);
        expect((await getInbox({ db, userId: actor.userId })).notificationList).toContainEqual(
            expect.objectContaining({ target: expect.objectContaining({ decision: "moved", reason: "Spam" }) }),
        );
        expect(
            (await list({ f, actor: f.actor, view: "moderation" })).responses,
        ).toHaveLength(1);
        expect(
            (await list({ f, actor: await identity(), view: "moderation" }))
                .responses,
        ).toHaveLength(0);
        await expect(
            save({
                f,
                actor,
                change: {
                    action: "edit",
                    responseSlugId: saved.responseSlugId,
                    sourceVersion: saved.sourceVersion,
                    answers: f.answer("Changed"),
                },
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("keeps Gathering counts correct across overlapping author restrictions and moderation", async () => {
        const f = await fixture({ visibility: "facilitators" });
        const { id } = await conversationRow(f);
        const actors = await Promise.all([identity(), identity()]);
        await Promise.all(
            actors.map(async (actor) =>
                await save({
                    f,
                    actor,
                    change: { action: "submit", answers: f.answer("Collected") },
                }),
            ),
        );
        const counts = async (userId: string) =>
            (await fetchGatheringDisplayCounts({ db, conversationIds: [id], userId }))
                .get(id)?.participantCount;
        const author = actors[0].userId;
        expect(await counts(f.actor.userId)).toBe(2);
        expect(await counts(author)).toBe(1);
        await db.update(schema.userTable)
            .set({ authRestrictedAt: new Date(), authRestrictionReason: "restricted" })
            .where(eq(schema.userTable.id, author));
        expect(await counts(f.actor.userId)).toBe(1);
        expect(await counts(author)).toBe(0);
        await db.update(schema.gatheringResponseTable)
            .set({ moderation: "hide" })
            .where(eq(schema.gatheringResponseTable.authorId, author));
        await db.update(schema.userTable)
            .set({ authRestrictedAt: null, authRestrictionReason: null })
            .where(eq(schema.userTable.id, author));
        expect(await counts(f.actor.userId)).toBe(1);
        await db.update(schema.gatheringResponseTable)
            .set({ moderation: null })
            .where(eq(schema.gatheringResponseTable.authorId, author));
        expect(await counts(f.actor.userId)).toBe(2);
    });

    it("protects private lists and history and hides counts when a facilitator is restricted", async () => {
        const f = await fixture({ visibility: "facilitators" });
        const actor = await identity();
        const outsider = await identity();
        const saved = await save({
            f,
            actor,
            change: { action: "submit", answers: f.answer("Private") },
        });
        expect((await list({ f, actor: outsider })).accessibleCount).toBe(0);
        expect((await list({ f })).accessibleCount).toBe(0);
        expect((await list({ f, actor: f.actor })).responses).toHaveLength(1);
        expect((await list({ f, actor, view: "own" })).responses).toHaveLength(
            1,
        );
        await expect(
            gathering.readGatheringResponseHistory({
                db,
                didWrite: outsider.didWrite,
                request: {
                    conversationSlugId: f.conversationSlugId,
                    responseSlugId: saved.responseSlugId,
                    limit: 50,
                },
            }),
        ).rejects.toThrow("Response not found");
        const { id } = await conversationRow(f);
        const counts = async (userId: string) => {
            const result = await fetchGatheringDisplayCounts({
                db,
                conversationIds: [id],
                userId,
            });
            return result.get(id);
        };
        const hidden = { responseCount: 0, participantCount: 0 };
        expect(await counts(outsider.userId)).toEqual(hidden);
        expect(await counts(f.actor.userId)).toEqual({
            responseCount: 1,
            participantCount: 1,
        });
        await db
            .update(schema.userTable)
            .set({
                authRestrictedAt: new Date(),
                authRestrictionReason: "test restriction",
            })
            .where(eq(schema.userTable.id, f.actor.userId));
        expect(await counts(f.actor.userId)).toEqual(hidden);
    });
    it("makes close-only response content public only while closed, with a separate response total", async () => {
        const f = await fixture();
        const author = await identity();
        const saved = await save({
            f,
            actor: author,
            change: { action: "submit", answers: f.answer("Collected") },
        });
        const scope = { db, conversationSlugId: f.conversationSlugId };
        await gathering.manageGatheringResultsVisibility({
            ...scope,
            userId: f.actor.userId,
            change: { expected: "everyone", visibility: "while_closed" },
        });
        const read = {
            db,
            didWrite: undefined,
            request: {
                conversationSlugId: f.conversationSlugId,
                responseSlugId: saved.responseSlugId,
            },
        };
        expect(await gathering.loadPublicGatheringReport(scope)).toMatchObject({
            collectionRestriction: "while_closed",
            responseCount: 1,
            participantCount: 1,
        });
        await expect(
            gathering.readGatheringResponse(read),
        ).rejects.toMatchObject({ statusCode: 404 });
        expect(
            (await list({ f, actor: author, view: "own" })).responses,
        ).toHaveLength(1);

        const activity = eq(
            schema.conversationTable.slugId,
            f.conversationSlugId,
        );
        await db
            .update(schema.conversationTable)
            .set({ isClosed: true })
            .where(activity);
        expect(await gathering.readGatheringResponse(read)).toMatchObject({
            responseSlugId: saved.responseSlugId,
        });
        await db
            .update(schema.conversationTable)
            .set({ isClosed: false })
            .where(activity);
        await expect(
            gathering.readGatheringResponse(read),
        ).rejects.toMatchObject({ statusCode: 404 });
    });

    it("only lets facilitators change admission in amendment rounds", async () => {
        const source = await fixture();
        await expect(gathering.updateGatheringSettings({
            db, didWrite: source.actor.didWrite,
            request: { conversationSlugId: source.conversationSlugId, allowNewResponses: false },
        })).rejects.toThrow("Only amendments");
        const actor = await identity();
        const response = await save({ f: source, actor, change: { action: "submit", answers: source.answer("Before") } });
        const f = await amend({ source, response });
        const saved = first((await list({ f, actor })).responses);
        await gathering.updateGatheringSettings({
            db, didWrite: f.actor.didWrite,
            request: { conversationSlugId: f.conversationSlugId, allowNewResponses: true },
        });
        expect(
            await getConversationForEdit({
                db,
                conversationSlugId: f.conversationSlugId,
                userId: f.actor.userId,
            }),
        ).toMatchObject({ success: true, canAddSeedOpinions: false });
        await gathering.updateGatheringSettings({
            db,
            didWrite: f.actor.didWrite,
            request: {
                conversationSlugId: f.conversationSlugId,
                allowNewResponses: false,
            },
        });
        const outbox = schema.realtimeEventOutboxTable;
        const events = await db
            .select({ payload: outbox.payload })
            .from(outbox)
            .where(eq(outbox.eventType, "conversation_settings_updated"));
        const event = events
            .map(({ payload }) =>
                zodSSEConversationSettingsUpdatedData.parse(payload),
            )
            .findLast((row) => row.conversationSlugId === f.conversationSlugId);
        expect(event?.settings.gathering).toEqual({ allowNewResponses: false });
        await expect(
            save({
                f,
                actor: await identity(),
                change: { action: "submit", answers: f.answer("Blocked") },
            }),
        ).rejects.toThrow("New responses disabled");
        await save({
            f,
            actor,
            change: {
                action: "edit",
                responseSlugId: saved.responseSlugId,
                sourceVersion: saved.sourceVersion,
                answers: f.answer("After"),
            },
        });
        await expect(
            gathering.updateGatheringSettings({
                db,
                didWrite: actor.didWrite,
                request: {
                    conversationSlugId: f.conversationSlugId,
                    allowNewResponses: true,
                },
            }),
        ).rejects.toThrow();
    });
    it("copies selected responses exactly, preserving authorship and baseline but using independent identities", async () => {
        const source = await fixture();
        const selectedAuthor = await identity();
        const unselectedAuthor = await identity();
        const selected = await save({
            f: source,
            actor: selectedAuthor,
            change: { action: "submit", answers: source.answer("Selected") },
        });
        await save({
            f: source,
            actor: unselectedAuthor,
            change: { action: "submit", answers: source.answer("Excluded") },
        });
        const target = await amend({ source, response: selected });
        const destination = await conversationRow(target);
        const recipients = await db
            .select({ userId: schema.notificationTable.userId })
            .from(schema.notificationTable)
            .where(eq(schema.notificationTable.followUpConversationId, destination.id));
        expect(recipients.map(({ userId }) => userId).sort()).toEqual(
            [selectedAuthor.userId, unselectedAuthor.userId].sort(),
        );
        expect(target.config.allowNewResponses).toBe(false);
        const { responses } = await list({ f: target, actor: selectedAuthor });
        expect(responses).toHaveLength(1);
        const copied = first(responses);
        expect(copied.isOwn).toBe(true);
        expect(first(copied.answers).value).toBe("Selected");
        expect(copied.responseSlugId).not.toBe(selected.responseSlugId);
        expect(first(copied.answers).fieldId).not.toBe(
            first(selected.answers).fieldId,
        );
        expect(copied.baseline?.sourceVersion).toBe(copied.sourceVersion);
        await save({
            f: source,
            actor: selectedAuthor,
            change: {
                action: "edit",
                responseSlugId: selected.responseSlugId,
                sourceVersion: selected.sourceVersion,
                answers: source.answer("Source later"),
            },
        });
        expect(first((await list({ f: target })).responses).answers).toEqual(
            copied.answers,
        );
        const amended = await save({
            f: target,
            actor: selectedAuthor,
            change: {
                action: "edit",
                responseSlugId: copied.responseSlugId,
                sourceVersion: copied.sourceVersion,
                answers: target.answer("Amended"),
            },
        });
        await expect(
            save({
                f: target,
                actor: unselectedAuthor,
                change: { action: "submit", answers: target.answer("New") },
            }),
        ).rejects.toThrow();
        const { conversationSlugId } = target;
        await gathering.deleteGatheringResponse({
            db,
            didWrite: selectedAuthor.didWrite,
            request: {
                conversationSlugId,
                responseSlugId: amended.responseSlugId,
                sourceVersion: amended.sourceVersion,
            },
        });
        const newSourceVersion = randomUUID();
        const replace = (actor: typeof selectedAuthor) =>
            save({
                f: target,
                actor,
                newSourceVersion,
                change: { action: "submit", answers: target.answer("Fresh") },
            });
        await expect(replace(unselectedAuthor)).rejects.toThrow(
            "New responses disabled",
        );
        const fresh = await replace(selectedAuthor);
        expect(fresh.responseSlugId).not.toBe(copied.responseSlugId);
        expect(fresh.baseline).toBeUndefined();
        await save({
            f: target,
            actor: selectedAuthor,
            change: {
                action: "edit",
                responseSlugId: fresh.responseSlugId,
                sourceVersion: fresh.sourceVersion,
                answers: target.answer("Later"),
            },
        });
        const receipt = (userId: string) =>
            gathering.readParticipantGathering({
                db,
                userId,
                request: {
                    conversationSlugId,
                    outcome: { kind: "save", newSourceVersion },
                },
            });
        expect(await receipt(selectedAuthor.userId)).toMatchObject({
            confirmed: true,
            response: { answers: target.answer("Later") },
        });
        expect(await receipt(unselectedAuthor.userId)).toMatchObject({
            confirmed: false,
            response: undefined,
        });
        expect(
            (await list({ f: source, actor: selectedAuthor, view: "own" }))
                .responses,
        ).toMatchObject([{ answers: source.answer("Source later") }]);
        await gathering.updateGatheringSettings({
            db,
            didWrite: target.actor.didWrite,
            request: {
                conversationSlugId: target.conversationSlugId,
                allowNewResponses: true,
            },
        });
        for (const actor of [unselectedAuthor, await identity()]) {
            const newResponse = await save({
                f: target,
                actor,
                change: { action: "submit", answers: target.answer("New") },
            });
            expect(newResponse.baseline).toBeUndefined();
        }
        await expect(
            save({
                f: target,
                actor: selectedAuthor,
                change: { action: "submit", answers: target.answer("Second") },
            }),
        ).rejects.toThrow("Response already exists");
        expect((await list({ f: source })).responses).toHaveLength(2);
    });
    it("does not count copied baselines as email participation before an author amendment", async () => {
        const source = await fixture();
        const actor = await identity();
        const saved = await save({
            f: source,
            actor,
            change: { action: "submit", answers: source.answer("Original") },
        });
        const target = await amend({ source, response: saved });
        const targetRow = await conversationRow(target);
        const participation = async () =>
            await buildConversationEmailParticipationQuery({
                db,
                scope: { kind: "user", userId: actor.userId },
                cutoffAt: new Date("2100-01-01"),
            });
        expect(
            (await participation()).some(
                (row) => row.conversationId === targetRow.id,
            ),
        ).toBe(false);
        const copied = first((await list({ f: target, actor })).responses);
        await save({
            f: target,
            actor,
            change: {
                action: "edit",
                responseSlugId: copied.responseSlugId,
                sourceVersion: copied.sourceVersion,
                answers: target.answer("Amended"),
            },
        });
        expect(
            (await participation()).some(
                (row) => row.conversationId === targetRow.id,
            ),
        ).toBe(true);
    });
    it.each([false, true])(
        "keeps one reviewable Gathering response on merge (destination pending: %s)",
        async (conflict) => {
            const f = await fixture();
            const guest = await identity();
            const destination = await identity();
            const { conversationSlugId } = f;
            await db
                .update(schema.conversationTable)
                .set({ preModerationEnabledOverride: true })
                .where(eq(schema.conversationTable.slugId, conversationSlugId));
            async function submit(actor: typeof guest, text: string) {
                const submissionSlugId = randomUUID()
                    .replaceAll("-", "")
                    .slice(0, 22);
                await saveContributionSubmission({
                    db,
                    voteBuffer: buffer,
                    didWrite: actor.didWrite,
                    request: {
                        conversationSlugId,
                        submissionSlugId,
                        expectedRevision: 0,
                        body: {
                            kind: "gatheringResponse",
                            answers: f.answer(text),
                        },
                    },
                });
                return submissionSlugId;
            }
            const guestId = await submit(guest, "Guest");
            const winner = conflict
                ? await submit(destination, "Account")
                : guestId;
            await db.transaction(async (tx) => {
                await mergeGuestIntoVerifiedUser({
                    db: tx,
                    guestUserId: guest.userId,
                    verifiedUserId: destination.userId,
                    now: new Date(),
                });
            });
            for (const audience of ["author", "facilitator"] as const) {
                const { submissions } = await readContributionSubmissions({
                    db,
                    didWrite:
                        audience === "author"
                            ? destination.didWrite
                            : f.actor.didWrite,
                    request: { conversationSlugId, audience },
                });
                expect(submissions).toMatchObject([
                    { submissionSlugId: winner, status: "pending" },
                ]);
            }
            const approve = (submissionSlugId: string) =>
                approveContributionSubmission({
                    db,
                    didWrite: f.actor.didWrite,
                    voteBuffer: buffer,
                    valkey: undefined,
                    request: {
                        conversationSlugId,
                        submissionSlugId,
                        expectedRevision: 1,
                    },
                });
            if (conflict)
                await expect(approve(guestId)).rejects.toMatchObject({
                    statusCode: 409,
                });
            await approve(winner);
            expect(
                (await list({ f, actor: destination })).responses,
            ).toMatchObject([
                {
                    answers: f.answer(conflict ? "Account" : "Guest"),
                    isOwn: true,
                },
            ]);
        },
    );

    async function submitEdit({
        f, didWrite, sourceVersion,
    }: {
        f: Awaited<ReturnType<typeof fixture>>;
        didWrite: string;
        sourceVersion: string;
    }) {
        const { conversationSlugId } = f;
        await db.update(schema.conversationTable)
            .set({ preModerationEnabledOverride: true })
            .where(eq(schema.conversationTable.slugId, conversationSlugId));
        const submissionSlugId = randomUUID().replaceAll("-", "").slice(0, 22);
        await saveContributionSubmission({
            db, voteBuffer: buffer, didWrite,
            request: {
                conversationSlugId, submissionSlugId, expectedRevision: 0,
                body: { kind: "gatheringResponse", answers: f.answer("Edit"), sourceVersion },
            },
        });
        return submissionSlugId;
    }
    it.each([true, false])("keeps rejected edits through guest cleanup (conflict: %s)", async (conflict) => {
        const f = await fixture();
        const guest = await identity();
        const destination = await identity();
        const { conversationSlugId } = f;
        const saved = await save({
            f, actor: guest, change: { action: "submit", answers: f.answer("Guest") },
        });
        if (conflict) await save({
            f, actor: destination, change: { action: "submit", answers: f.answer("Account") },
        });
        const submissionSlugId = await submitEdit({ f, didWrite: guest.didWrite, sourceVersion: saved.sourceVersion });
        const scope = { conversationSlugId, submissionSlugId };
        await changeContributionSubmission({
            db, didWrite: f.actor.didWrite,
            request: { ...scope, expectedRevision: 1, change: { action: "reject", reason: "Duplicate" } },
        });
        await db.transaction((tx) => mergeGuestIntoVerifiedUser({
            db: tx, guestUserId: guest.userId, verifiedUserId: destination.userId, now: new Date(),
        }));
        if (conflict) {
            await purgeOriginal(saved.responseSlugId);
            expect((await list({ f, actor: destination })).responses).toMatchObject([
                { isOwn: true, answers: f.answer("Account") },
            ]);
        }
        const { submissions } = await readContributionSubmissions({
            db, didWrite: destination.didWrite, request: { ...scope, audience: "author" },
        });
        expect(submissions).toMatchObject([{
            submissionSlugId, status: "rejected", rejectionReason: "Duplicate",
            body: { answers: f.answer("Edit"), sourceVersion: conflict ? undefined : saved.sourceVersion },
        }]);
        const notice = schema.notificationTable;
        const { slugId: notificationSlugId } = first(await db.select({ slugId: notice.slugId })
            .from(notice).where(eq(notice.userId, destination.userId)));
        expect((await getInbox({ db, userId: destination.userId })).notificationList).toContainEqual(
            expect.objectContaining({ target: expect.objectContaining({ decision: "rejected", reason: "Duplicate" }) }),
        );
        await expect(readNotificationDecision({
            db, userId: destination.userId, request: { conversationSlugId, notificationSlugId },
        })).resolves.toMatchObject({ decision: "rejected", body: { answers: f.answer("Edit") } });
    });
    it("keeps a pending first response approvable when merging a guest with a published response", async () => {
        const f = await fixture();
        const guest = await identity();
        const destination = await identity();
        await save({
            f,
            actor: guest,
            change: { action: "submit", answers: f.answer("Guest") },
        });
        const { conversationSlugId } = f;
        await db
            .update(schema.conversationTable)
            .set({ preModerationEnabledOverride: true })
            .where(eq(schema.conversationTable.slugId, conversationSlugId));
        const submissionSlugId = randomUUID().replaceAll("-", "").slice(0, 22);
        const answers = f.answer("Reviewed");
        await saveContributionSubmission({
            db,
            voteBuffer: buffer,
            didWrite: destination.didWrite,
            request: {
                conversationSlugId,
                submissionSlugId,
                expectedRevision: 0,
                body: { kind: "gatheringResponse", answers },
            },
        });
        await db.transaction(async (tx) => {
            await mergeGuestIntoVerifiedUser({
                db: tx,
                guestUserId: guest.userId,
                verifiedUserId: destination.userId,
                now: new Date(),
            });
        });
        expect((await list({ f })).responses).toHaveLength(0);
        await approveContributionSubmission({
            db,
            didWrite: f.actor.didWrite,
            voteBuffer: buffer,
            valkey: undefined,
            request: {
                conversationSlugId,
                submissionSlugId,
                expectedRevision: 1,
            },
        });
        expect((await list({ f, actor: destination })).responses).toMatchObject(
            [{ answers, isOwn: true }],
        );
    });
    it("moves a guest response and its copy past a withdrawn account response and edit", async () => {
        const source = await fixture();
        const guest = await identity();
        const destination = await identity();
        const saved = await save({
            f: source,
            actor: guest,
            change: { action: "submit", answers: source.answer("Guest") },
        });
        const destinationResponse = await save({
            f: source,
            actor: destination,
            change: { action: "submit", answers: source.answer("Destination") },
        });
        await submitEdit({
            f: source,
            didWrite: destination.didWrite,
            sourceVersion: destinationResponse.sourceVersion,
        });
        await gathering.deleteGatheringResponse({
            db,
            didWrite: destination.didWrite,
            request: {
                conversationSlugId: source.conversationSlugId,
                responseSlugId: destinationResponse.responseSlugId,
                sourceVersion: destinationResponse.sourceVersion,
            },
        });
        const target = await amend({ source, response: saved });
        const review = await db.transaction((tx) =>
            guestReview({
                db: tx,
                guestUserId: guest.userId,
                userId: destination.userId,
                attemptId: randomUUID(),
            }),
        );
        expect(review.counts).toContainEqual({
            category: "gathering",
            transfer: 2,
            conflict: 0,
        });
        await db.transaction(async (tx) => {
            await mergeGuestIntoVerifiedUser({
                db: tx,
                guestUserId: guest.userId,
                verifiedUserId: destination.userId,
                now: new Date(),
            });
        });
        expect(
            (await list({ f: source, actor: destination })).responses,
        ).toMatchObject([
            { responseSlugId: saved.responseSlugId, isOwn: true },
        ]);
        const copied = first(
            (await list({ f: target, actor: destination })).responses,
        );
        expect(copied.isOwn).toBe(true);
        expect(copied.baseline?.answers).toEqual(copied.answers);
        await db.update(schema.conversationTable)
            .set({ preModerationEnabledOverride: false })
            .where(eq(schema.conversationTable.slugId, source.conversationSlugId));
        await expect(
            save({
                f: source,
                actor: destination,
                change: {
                    action: "submit",
                    answers: source.answer("Replacement"),
                },
            }),
        ).rejects.toThrow("Response already exists");
    });
    it("serializes copying with account deletion and excludes unavailable authors", async () => {
        const source = await fixture();
        const actor = await identity();
        const saved = await save({
            f: source,
            actor,
            change: {
                action: "submit",
                answers: source.answer("Private author"),
            },
        });
        const locked = barrier();
        const release = barrier();
        const deletion = db.transaction(async (tx) => {
            await tx
                .select()
                .from(schema.userTable)
                .where(eq(schema.userTable.id, actor.userId))
                .for("no key update");
            locked.resolve();
            await release.promise;
            await lockAccountConversations({ db: tx, userId: actor.userId });
            await tx
                .update(schema.userTable)
                .set({ isDeleted: true })
                .where(eq(schema.userTable.id, actor.userId));
            await excludeAccountFromLiveInputs({
                db: tx,
                userId: actor.userId,
                hiddenAt: new Date(),
            });
        });
        await locked.promise;
        const copying = Promise.allSettled([
            amend({ source, response: saved }),
        ]);
        release.resolve();
        await deletion;
        expect(first(await copying).status).toBe("rejected");
        expect((await list({ f: source })).accessibleCount).toBe(0);
    });
    it("includes copies committed just before account deletion in the complete hiding scope", async () => {
        const source = await fixture();
        const actor = await identity();
        const saved = await save({
            f: source,
            actor,
            change: {
                action: "submit",
                answers: source.answer("Copied before deletion"),
            },
        });
        const populated = barrier();
        const release = barrier();
        const copying = db.transaction(async (tx) => {
            const target = await amend({
                source,
                response: saved,
                database: tx,
            });
            populated.resolve();
            await release.promise;
            return target;
        });
        await populated.promise;
        const deleting = db.transaction(async (tx) => {
            await tx
                .select()
                .from(schema.userTable)
                .where(eq(schema.userTable.id, actor.userId))
                .for("no key update");
            await lockAccountConversations({ db: tx, userId: actor.userId });
            await tx
                .update(schema.userTable)
                .set({ isDeleted: true })
                .where(eq(schema.userTable.id, actor.userId));
            await excludeAccountFromLiveInputs({
                db: tx,
                userId: actor.userId,
                hiddenAt: new Date(),
            });
        });
        release.resolve();
        const target = await copying;
        await deleting;
        expect((await list({ f: source })).responses).toHaveLength(0);
        expect((await list({ f: target })).responses).toHaveLength(0);
    });
    it("returns no protected counts for deleted parents", async () => {
        const f = await fixture();
        await save({
            f,
            actor: await identity(),
            change: {
                action: "submit",
                answers: f.answer("Hidden with parent"),
            },
        });
        const conversation = await conversationRow(f);
        await db
            .update(schema.conversationTable)
            .set({ deletedAt: new Date(), currentContentId: null })
            .where(eq(schema.conversationTable.id, conversation.id));
        expect(
            (
                await fetchGatheringDisplayCounts({
                    db,
                    conversationIds: [conversation.id],
                    userId: f.actor.userId,
                })
            ).has(conversation.id),
        ).toBe(false);
    });
    it("rejects private-to-public copying and stale amendment selections", async () => {
        const source = await fixture({ visibility: "facilitators" });
        const saved = await save({
            f: source,
            actor: await identity(),
            change: { action: "submit", answers: source.answer("Private") },
        });
        await expect(
            amend({ source, response: saved, visibility: "everyone" }),
        ).rejects.toThrow("Private source responses");
        await expect(
            amend({
                source,
                response: { ...saved, sourceVersion: randomUUID() },
                visibility: "facilitators",
            }),
        ).rejects.toThrow("Source response changed");
    });
    it("admits a newly registered guest and still enforces stronger target participation requirements", async () => {
        const f = await fixture();
        const actor = { didWrite: `did:key:new-gathering-${randomUUID()}` };
        await save({
            f,
            actor,
            change: { action: "submit", answers: f.answer("Guest") },
        });
        const own = await list({ f, actor, view: "own" });
        expect(first(own.responses).isOwn).toBe(true);
        await db
            .update(schema.conversationTable)
            .set({ participationMode: "account_required" })
            .where(eq(schema.conversationTable.slugId, f.conversationSlugId));
        await expect(
            save({
                f,
                actor: await identity(),
                change: {
                    action: "submit",
                    answers: f.answer("Blocked guest"),
                },
            }),
        ).rejects.toThrow("account_required");
    });
    async function purgeOriginal(responseSlugId: string) {
        const original = first(
            await db
                .select()
                .from(schema.gatheringResponseTable)
                .where(
                    eq(
                        schema.gatheringResponseTable.slugId,
                        responseSlugId,
                    ),
                ),
        );
        if (original.currentContentId === null)
            throw new Error("Missing original content");
        await db
            .update(schema.gatheringResponseTable)
            .set({ currentContentId: null, deletedAt: new Date() })
            .where(eq(schema.gatheringResponseTable.id, original.id));
        await db
            .delete(schema.gatheringAnswerTable)
            .where(
                eq(
                    schema.gatheringAnswerTable.contentId,
                    original.currentContentId,
                ),
            );
        await db
            .delete(schema.gatheringResponseContentTable)
            .where(
                eq(
                    schema.gatheringResponseContentTable.id,
                    original.currentContentId,
                ),
            );
    }
    it("preserves copied text when source content is purged and clears only nullable provenance", async () => {
        const source = await fixture();
        const actor = await identity();
        const saved = await save({
            f: source,
            actor,
            change: { action: "submit", answers: source.answer("Independent") },
        });
        const target = await amend({ source, response: saved });
        await purgeOriginal(saved.responseSlugId);
        const copy = first((await list({ f: target })).responses);
        const storedCopy = first(
            await db
                .select()
                .from(schema.gatheringResponseTable)
                .where(
                    eq(
                        schema.gatheringResponseTable.slugId,
                        copy.responseSlugId,
                    ),
                ),
        );
        expect(storedCopy.sourceResponseContentId).toBeNull();
        expect(first(copy.answers).value).toBe("Independent");
        expect(copy.baseline?.answers).toEqual(copy.answers);
    });
    it("closes and reopens without analysis/scoring work; waiting writes recheck closure", async () => {
        const f = await fixture();
        const actor = await identity();
        const closed = barrier();
        const release = barrier();
        const closing = db.transaction(async (tx) => {
            await closeConversation({
                db: tx,
                conversationSlugId: f.conversationSlugId,
                valkey: undefined,
                voteBuffer: buffer,
            });
            closed.resolve();
            await release.promise;
        });
        await closed.promise;
        const writing = Promise.allSettled([
            save({
                f,
                actor,
                change: { action: "submit", answers: f.answer("Late") },
            }),
        ]);
        release.resolve();
        await closing;
        expect(first(await writing).status).toBe("rejected");
        expect(buffer.flush).not.toHaveBeenCalled();
        const row = await conversationRow(f);
        expect(row.closedFinalizedAt).not.toBeNull();
        await openConversation({
            db,
            conversationSlugId: f.conversationSlugId,
            valkey: undefined,
        });
        await save({
            f,
            actor,
            change: { action: "submit", answers: f.answer("Open") },
        });
    });
    it("moderates after closure without deleting history or clearing moderation on edit", async () => {
        const f = await fixture();
        const actor = await identity();
        const saved = await save({
            f,
            actor,
            change: { action: "submit", answers: f.answer("Original") },
        });
        const request = {
            conversationSlugId: f.conversationSlugId,
            responseSlugId: saved.responseSlugId,
        };
        await gathering.moderateGatheringResponse({
            db,
            didWrite: f.actor.didWrite,
            request: { ...request, action: "move", reason: "Outside scope" },
        });
        await save({
            f,
            actor,
            change: {
                action: "edit",
                ...request,
                sourceVersion: saved.sourceVersion,
                answers: f.answer("Edited"),
            },
        });
        expect((await list({ f })).responses).toHaveLength(0);
        expect((await list({ f, view: "moderation" })).responses).toHaveLength(
            1,
        );
        await closeConversation({
            db,
            conversationSlugId: f.conversationSlugId,
            valkey: undefined,
            voteBuffer: buffer,
        });
        await gathering.moderateGatheringResponse({
            db,
            didWrite: f.actor.didWrite,
            request: { ...request, action: "restore", reason: "Restored" },
        });
        expect((await list({ f })).responses).toHaveLength(1);
        const hide = { ...request, action: "hide" as const, reason: "Safety" };
        await expect(
            gathering.moderateGatheringResponse({
                db,
                didWrite: f.actor.didWrite,
                request: hide,
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
        const staff = await identity();
        await db
            .update(schema.userTable)
            .set({ isSiteModerator: true })
            .where(eq(schema.userTable.id, staff.userId));
        await gathering.moderateGatheringResponse({
            db,
            didWrite: staff.didWrite,
            request: hide,
        });
        expect((await list({ f, actor, view: "own" })).responses).toHaveLength(
            0,
        );
        await gathering.moderateGatheringResponse({
            db,
            didWrite: staff.didWrite,
            request: {
                ...request,
                action: "restore",
                reason: "Safety review complete",
            },
        });
        expect((await list({ f })).responses).toHaveLength(1);
    });
    it("hides all account-owned copies and their history", async () => {
        const f = await fixture({ visibility: "facilitators" });
        const actor = await identity();
        const saved = await save({
            f,
            actor,
            change: { action: "submit", answers: f.answer("Secret") },
        });
        const target = await amend({
            source: f,
            response: saved,
            visibility: "facilitators",
        });
        await db.transaction(async (tx) => {
            await tx
                .select()
                .from(schema.userTable)
                .where(eq(schema.userTable.id, actor.userId))
                .for("update");
            await lockAccountConversations({
                db: tx,
                userId: actor.userId,
            });
            await excludeAccountFromLiveInputs({
                db: tx,
                userId: actor.userId,
                hiddenAt: new Date(),
            });
        });
        expect((await list({ f, actor: f.actor })).responses).toHaveLength(0);
        expect(
            (await list({ f: target, actor: f.actor })).responses,
        ).toHaveLength(0);
        await expect(
            gathering.readGatheringResponseHistory({
                db,
                didWrite: f.actor.didWrite,
                request: {
                    conversationSlugId: f.conversationSlugId,
                    responseSlugId: saved.responseSlugId,
                    limit: 50,
                },
            }),
        ).rejects.toThrow("Response not found");
        await expect(
            save({
                f,
                actor,
                change: { action: "submit", answers: f.answer("Replacement") },
            }),
        ).rejects.toThrow("Response already exists");
        const versions = schema.gatheringResponseContentTable;
        expect(
            await db.$count(
                versions,
                eq(versions.publicId, saved.sourceVersion),
            ),
        ).toBe(1);
    });
});
