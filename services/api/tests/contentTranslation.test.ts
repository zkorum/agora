import { Script } from "@valkey/valkey-glide";
import { eq } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import pino from "pino";
import type postgres from "postgres";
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
    analysisSnapshotOpinionTable,
    contentTranslationWorkTable,
    conversationContentTable,
    conversationContentTranslationTable,
    conversationTable,
    conversationViewSnapshotTable,
    opinionContentTable,
    opinionContentTranslationTable,
    opinionModerationTable,
    opinionTable,
    surveyConfigTable,
    surveyQuestionContentTable,
    surveyQuestionContentTranslationTable,
    surveyQuestionOptionContentTable,
    surveyQuestionOptionContentTranslationTable,
    surveyQuestionOptionTable,
    surveyQuestionTable,
    userTable,
} from "../src/shared-backend/schema.js";
import * as queue from "../src/shared-backend/contentTranslationQueue.js";
import {
    cancelPendingOpinionTranslationWorkForOpinion,
    cancelPendingOpinionTranslationWorkForUser,
} from "../src/shared-backend/contentTranslationWork.js";
import { Dto } from "../src/shared/types/dto.js";
import { isSiteModeratorAccount } from "../src/service/authUtil.js";
import {
    createEagerContentTranslationWorkForKnownConversation,
    fetchConversationSource,
    fetchSeedOpinionSources,
    requestContentTranslation,
    scheduleProjectSurveyTranslations,
} from "../src/service/contentTranslation.js";
import { projectTranslationPolicyFromSource } from "../src/service/translationLanguageSetting.js";
import { readDbFixtureSql } from "./dbFixture.js";
import { createTestPostgres } from "./testPostgres.js";

process.env.TESTCONTAINERS_RYUK_DISABLED ??= "true";

const conversationSlugId = "conv1234";
const opinionSlugId = "opin1234";
const historicalSourceVersion = "00000000-0000-4000-8000-000000000001";
const currentSourceVersion = "00000000-0000-4000-8000-000000000002";
const opinionAuthorId = "00000000-0000-4000-8000-000000000003";
const guestUserId = "00000000-0000-4000-8000-000000000004";
const normalUserId = "00000000-0000-4000-8000-000000000005";
const siteModeratorUserId = "00000000-0000-4000-8000-000000000006";

describe("opinion content translation boundary", () => {
    const pg = createTestPostgres();
    let sqlClient: postgres.Sql;
    let db: PostgresJsDatabase;
    let queueScript: Script;
    let opinionId: number;
    let historicalContentId: number;
    let currentContentId: number;

    beforeAll(async () => {
        ({ client: sqlClient } = await pg.start({ max: 4 }));
        db = drizzle({ client: sqlClient });
        queueScript = new Script(queue.ENQUEUE_CONTENT_TRANSLATION_WORK_SCRIPT);

        await sqlClient.unsafe(readDbFixtureSql("content-translation.sql"));
    }, 120_000);

    afterAll(async () => {
        try {
            queueScript?.release();
        } finally {
            await pg.stop();
        }
    }, 120_000);

    beforeEach(async () => {
        await sqlClient.unsafe(`
            TRUNCATE TABLE "content_translation_work", "conversation_content_translation", "conversation_content",
                "opinion_moderation", "analysis_snapshot_opinion", "conversation_view_snapshot",
                "opinion_content_translation", "opinion_content", "opinion", "conversation", "user"
            RESTART IDENTITY;
        `);

        await db.insert(userTable).values([
            {
                id: opinionAuthorId,
                username: "opinion-author",
            },
            {
                id: guestUserId,
                username: "guest-requester",
            },
            {
                id: normalUserId,
                username: "normal-requester",
            },
            {
                id: siteModeratorUserId,
                username: "site-moderator",
                isSiteModerator: true,
            },
        ]);

        const conversations = await db
            .insert(conversationTable)
            .values({
                slugId: conversationSlugId,
                projectId: 1,
                polisConfigId: 1,
            })
            .returning({ id: conversationTable.id });
        const conversation = conversations.at(0);
        if (conversation === undefined) {
            throw new Error("Failed to create test conversation");
        }

        const opinions = await db
            .insert(opinionTable)
            .values({
                slugId: opinionSlugId,
                authorId: opinionAuthorId,
                conversationId: conversation.id,
            })
            .returning({ id: opinionTable.id });
        const opinion = opinions.at(0);
        if (opinion === undefined) {
            throw new Error("Failed to create test opinion");
        }
        opinionId = opinion.id;

        const contents = await db
            .insert(opinionContentTable)
            .values([
                {
                    publicId: historicalSourceVersion,
                    opinionId,
                    conversationContentId: 1,
                    content: "Hidden historical statement",
                    sourceLanguageCode: "es",
                },
                {
                    publicId: currentSourceVersion,
                    opinionId,
                    conversationContentId: 1,
                    content: "Current statement",
                    sourceLanguageCode: "es",
                },
            ])
            .returning({
                id: opinionContentTable.id,
                publicId: opinionContentTable.publicId,
            });
        const historicalContent = contents.find(
            (content) => content.publicId === historicalSourceVersion,
        );
        const currentContent = contents.find(
            (content) => content.publicId === currentSourceVersion,
        );
        if (historicalContent === undefined || currentContent === undefined) {
            throw new Error("Failed to create test opinion revisions");
        }
        historicalContentId = historicalContent.id;
        currentContentId = currentContent.id;

        await db
            .update(opinionTable)
            .set({ currentContentId })
            .where(eq(opinionTable.id, opinionId));
        await db
            .update(conversationTable)
            .set({ currentContentId: 1 })
            .where(eq(conversationTable.id, conversation.id));
        await db.insert(analysisSnapshotOpinionTable).values({
            analysisSnapshotId: 1,
            opinionId,
            opinionContentId: historicalContentId,
            localOpinionIndex: 0,
        });
        await db.insert(conversationViewSnapshotTable).values({
            conversationId: conversation.id,
            opinionGroupSpecId: 1,
            analysisSnapshotId: 1,
            conversationContentId: 1,
            viewReason: "analysis_completed",
            isClosed: false,
            opinionCount: 1,
            voteCount: 1,
            participantCount: 1,
            totalOpinionCount: 1,
            totalVoteCount: 1,
            totalParticipantCount: 1,
            moderatedOpinionCount: 0,
            hiddenOpinionCount: 0,
            activatedAt: new Date("2026-01-01T00:00:00.000Z"),
        });
    });

    async function requestOpinionTranslation({
        sourceVersion,
        requestMode,
        requesterUserId,
        beforeQueueTranslationWork,
    }: {
        sourceVersion: string;
        requestMode: "read_existing" | "queue_if_missing";
        requesterUserId: string;
        beforeQueueTranslationWork: () => Promise<void>;
    }) {
        const request = Dto.contentTranslationRequest.parse({
            subject: {
                kind: "opinion",
                conversationSlugId,
                opinionSlugId,
                sourceVersion,
            },
            targetLanguageCode: "en",
            requestMode,
        });
        if (request.subject.kind !== "opinion") {
            throw new Error("Expected an opinion translation request");
        }

        return await requestContentTranslation({
            db,
            valkey: undefined,
            queueScript,
            subject: request.subject,
            targetLanguageCode: request.targetLanguageCode,
            requestMode: request.requestMode,
            requesterIsSiteModerator: await isSiteModeratorAccount({
                db,
                userId: requesterUserId,
            }),
            now: new Date("2026-01-01T00:00:00.000Z"),
            log: pino({ enabled: false }),
            beforeQueueTranslationWork,
        });
    }

    it("keeps explicit sourceVersion requests revision-aware", async () => {
        await db.insert(opinionContentTranslationTable).values({
            opinionContentId: historicalContentId,
            displayLanguageCode: "en",
            translatedContent: "Historical translated statement",
            sourceLanguageCode: "es",
        });

        const response = await requestOpinionTranslation({
            sourceVersion: historicalSourceVersion,
            requestMode: "read_existing",
            requesterUserId: normalUserId,
            beforeQueueTranslationWork: async () => {},
        });
        if (response === undefined) {
            throw new Error(
                "Expected historical checkpoint translation response",
            );
        }
        const parsedResponse = Dto.contentTranslationResponse.parse({
            success: true,
            ...response,
        });

        expect(parsedResponse).toMatchObject({
            subject: { sourceVersion: historicalSourceVersion },
            content: {
                sourceVersion: historicalSourceVersion,
                variants: {
                    original: { content: "Hidden historical statement" },
                    translated: { content: "Historical translated statement" },
                },
            },
        });
    });

    it("does not expose an unreferenced historical revision", async () => {
        await db.delete(analysisSnapshotOpinionTable);

        const response = await requestOpinionTranslation({
            sourceVersion: historicalSourceVersion,
            requestMode: "read_existing",
            requesterUserId: normalUserId,
            beforeQueueTranslationWork: async () => {},
        });

        expect(response).toBeUndefined();
    });

    it("does not expose a revision from an unactivated analysis", async () => {
        await db
            .update(conversationViewSnapshotTable)
            .set({ activatedAt: null });

        const response = await requestOpinionTranslation({
            sourceVersion: historicalSourceVersion,
            requestMode: "read_existing",
            requesterUserId: normalUserId,
            beforeQueueTranslationWork: async () => {},
        });

        expect(response).toBeUndefined();
    });

    it.each([
        { requesterKind: "guest", requesterUserId: guestUserId },
        { requesterKind: "non-admin", requesterUserId: normalUserId },
    ])(
        "does not leak hidden historical text to a $requesterKind requester",
        async ({ requesterUserId }) => {
            await db.insert(opinionModerationTable).values({
                opinionId,
                moderationAction: "hide",
                moderationReason: "spam",
            });
            let queueAuthorizationChecks = 0;

            const response = await requestOpinionTranslation({
                sourceVersion: historicalSourceVersion,
                requestMode: "queue_if_missing",
                requesterUserId,
                beforeQueueTranslationWork: async () => {
                    queueAuthorizationChecks += 1;
                },
            });

            expect(response).toBeUndefined();
            expect(queueAuthorizationChecks).toBe(0);
            expect(
                await db.select().from(contentTranslationWorkTable),
            ).toHaveLength(0);
        },
    );

    it("allows a site administrator to translate hidden historical text", async () => {
        await db.insert(opinionContentTranslationTable).values({
            opinionContentId: historicalContentId,
            displayLanguageCode: "en",
            translatedContent: "Historical translated statement",
            sourceLanguageCode: "es",
        });
        await db.insert(opinionModerationTable).values({
            opinionId,
            moderationAction: "hide",
            moderationReason: "spam",
        });

        const response = await requestOpinionTranslation({
            sourceVersion: historicalSourceVersion,
            requestMode: "read_existing",
            requesterUserId: siteModeratorUserId,
            beforeQueueTranslationWork: async () => {},
        });

        expect(response).toMatchObject({
            subject: { sourceVersion: historicalSourceVersion },
            content: {
                variants: {
                    original: { content: "Hidden historical statement" },
                    translated: { content: "Historical translated statement" },
                },
            },
        });
    });

    it("allows a normal user to translate a moved statement", async () => {
        await db.insert(opinionContentTranslationTable).values({
            opinionContentId: historicalContentId,
            displayLanguageCode: "en",
            translatedContent: "Historical translated statement",
            sourceLanguageCode: "es",
        });
        await db.insert(opinionModerationTable).values({
            opinionId,
            moderationAction: "move",
            moderationReason: "antisocial",
        });

        const response = await requestOpinionTranslation({
            sourceVersion: historicalSourceVersion,
            requestMode: "read_existing",
            requesterUserId: normalUserId,
            beforeQueueTranslationWork: async () => {},
        });

        expect(response).toMatchObject({
            content: {
                variants: {
                    original: { content: "Hidden historical statement" },
                    translated: { content: "Historical translated statement" },
                },
            },
        });
    });

    it("does not return or queue deleted historical text for a site administrator", async () => {
        await db
            .update(opinionTable)
            .set({ currentContentId: null })
            .where(eq(opinionTable.id, opinionId));
        let queueAuthorizationChecks = 0;

        const response = await requestOpinionTranslation({
            sourceVersion: historicalSourceVersion,
            requestMode: "queue_if_missing",
            requesterUserId: siteModeratorUserId,
            beforeQueueTranslationWork: async () => {
                queueAuthorizationChecks += 1;
            },
        });

        expect(response).toBeUndefined();
        expect(queueAuthorizationChecks).toBe(0);
        expect(
            await db.select().from(contentTranslationWorkTable),
        ).toHaveLength(0);
    });

    it("does not return or queue a revision authored by a deleted user", async () => {
        await db
            .update(userTable)
            .set({ isDeleted: true })
            .where(eq(userTable.id, opinionAuthorId));
        let queueAuthorizationChecks = 0;

        const response = await requestOpinionTranslation({
            sourceVersion: historicalSourceVersion,
            requestMode: "queue_if_missing",
            requesterUserId: siteModeratorUserId,
            beforeQueueTranslationWork: async () => {
                queueAuthorizationChecks += 1;
            },
        });

        expect(response).toBeUndefined();
        expect(queueAuthorizationChecks).toBe(0);
        expect(
            await db.select().from(contentTranslationWorkTable),
        ).toHaveLength(0);
    });

    it("reopens project survey work only for stale or missing translations", async () => {
        const projectId = 42;
        const [config] = await db
            .insert(surveyConfigTable)
            .values({ projectId })
            .returning();
        const [question] = await db
            .insert(surveyQuestionTable)
            .values({
                projectId,
                surveyConfigId: config.id,
                projectQuestionId: currentSourceVersion,
                slugId: "question",
                questionType: "choice",
                displayOrder: 1,
            })
            .returning();
        const [prompt] = await db
            .insert(surveyQuestionContentTable)
            .values({
                surveyQuestionId: question.id,
                questionText: "¿Dónde?",
                constraints: {},
                sourceLanguageCode: "es",
            })
            .returning();
        await db
            .update(surveyQuestionTable)
            .set({ currentContentId: prompt.id })
            .where(eq(surveyQuestionTable.id, question.id));
        const [option] = await db
            .insert(surveyQuestionOptionTable)
            .values({
                surveyQuestionId: question.id,
                slugId: "option",
                displayOrder: 1,
            })
            .returning();
        const [label] = await db
            .insert(surveyQuestionOptionContentTable)
            .values({
                surveyQuestionOptionId: option.id,
                optionText: "Aquí",
            })
            .returning();
        await db
            .update(surveyQuestionOptionTable)
            .set({ currentContentId: label.id })
            .where(eq(surveyQuestionOptionTable.id, option.id));
        const schedule = () =>
            scheduleProjectSurveyTranslations({
                db,
                projectId,
                targetLanguageCodes: ["en", "fr"],
                now: new Date(),
            });
        expect(await schedule()).toHaveLength(2);
        const [en, fr] = await db
            .select({ id: contentTranslationWorkTable.id })
            .from(contentTranslationWorkTable)
            .orderBy(contentTranslationWorkTable.displayLanguageCode);
        await db.insert(surveyQuestionContentTranslationTable).values([
            {
                surveyQuestionContentId: prompt.id,
                displayLanguageCode: "en",
                sourceLanguageCode: "es",
                translatedQuestionText: "Where?",
            },
            {
                surveyQuestionContentId: prompt.id,
                displayLanguageCode: "fr",
                sourceLanguageCode: "es",
                translatedQuestionText: "Où ?",
            },
        ]);
        await db.insert(surveyQuestionOptionContentTranslationTable).values({
            surveyQuestionOptionContentId: label.id,
            displayLanguageCode: "en",
            translatedOptionText: "Here",
        });
        const complete = () =>
            db
                .update(contentTranslationWorkTable)
                .set({ status: "completed", completedAt: new Date() });
        await complete();
        expect(await schedule()).toEqual([fr.id]);
        await db.insert(surveyQuestionOptionContentTranslationTable).values({
            surveyQuestionOptionContentId: label.id,
            displayLanguageCode: "fr",
            translatedOptionText: "Ici",
        });
        await complete();
        expect(await schedule()).toEqual([]);
        await db
            .update(surveyQuestionOptionContentTranslationTable)
            .set({ sourceLanguageCode: "de" })
            .where(
                eq(
                    surveyQuestionOptionContentTranslationTable.displayLanguageCode,
                    "en",
                ),
            );
        expect(await schedule()).toEqual([en.id]);
        await db
            .update(surveyQuestionContentTable)
            .set({ sourceLanguageCode: "pt" })
            .where(eq(surveyQuestionContentTable.id, prompt.id));
        expect(await schedule()).toEqual([fr.id]);
    });

    it("keeps fresh title and seed translations completed but retries stale seed output", async () => {
        await db.insert(conversationContentTable).values({
            conversationId: 1,
            title: "Título",
            sourceLanguageCode: "es",
        });
        await db
            .update(opinionTable)
            .set({ isSeed: true })
            .where(eq(opinionTable.id, opinionId));
        const conversationSource = await fetchConversationSource({
            db,
            conversationSlugId,
        });
        if (!conversationSource) throw new Error("Missing conversation");
        const seedOpinionSources = await fetchSeedOpinionSources({
            db,
            conversationId: 1,
            conversationSlugId,
        });
        const schedule = () =>
            createEagerContentTranslationWorkForKnownConversation({
                db,
                conversationSource,
                targetLanguagePolicy: projectTranslationPolicyFromSource({
                    dynamicTranslationEnabled: true,
                    sourceLanguageCode: "es",
                    targetLanguageCodes: ["en", "fr"],
                }),
                seedOpinionSources,
                surveySources: [],
                rankingItemSources: [],
                now: new Date(),
                log: { info: vi.fn() },
            });
        expect(await schedule()).toHaveLength(4);
        await db.insert(conversationContentTranslationTable).values([
            {
                conversationContentId: conversationSource.contentId,
                displayLanguageCode: "en",
                sourceLanguageCode: "es",
                translatedTitle: "Title",
            },
            {
                conversationContentId: conversationSource.contentId,
                displayLanguageCode: "fr",
                sourceLanguageCode: "es",
                translatedTitle: "Titre",
            },
        ]);
        await db.insert(opinionContentTranslationTable).values([
            {
                opinionContentId: currentContentId,
                displayLanguageCode: "en",
                sourceLanguageCode: "es",
                translatedContent: "Statement",
            },
            {
                opinionContentId: currentContentId,
                displayLanguageCode: "fr",
                sourceLanguageCode: "de",
                translatedContent: "Ancien texte",
            },
        ]);
        await db
            .update(contentTranslationWorkTable)
            .set({ status: "completed", completedAt: new Date() });

        const ids = await schedule();
        expect(ids).toHaveLength(1);
        const pending = await db
            .select({
                id: contentTranslationWorkTable.id,
                contentId: contentTranslationWorkTable.opinionContentId,
                language: contentTranslationWorkTable.displayLanguageCode,
            })
            .from(contentTranslationWorkTable)
            .where(eq(contentTranslationWorkTable.status, "pending"));
        expect(pending).toEqual([
            { id: ids.at(0), contentId: currentContentId, language: "fr" },
        ]);
        expect(await schedule()).toEqual([]);
    });

    it("does not restart a translation that completed between lookup and insertion", async () => {
        const result = await requestOpinionTranslation({
            sourceVersion: currentSourceVersion,
            requestMode: "queue_if_missing",
            requesterUserId: normalUserId,
            beforeQueueTranslationWork: async () => {
                await db.insert(opinionContentTranslationTable).values({
                    opinionContentId: currentContentId,
                    displayLanguageCode: "en",
                    sourceLanguageCode: "es",
                    translatedContent: "Done",
                });
                await db.insert(contentTranslationWorkTable).values({
                    conversationId: 1,
                    sourceKind: "opinion",
                    opinionContentId: currentContentId,
                    displayLanguageCode: "en",
                    status: "completed",
                    completedAt: new Date(),
                });
            },
        });
        expect(result?.content.variants).toMatchObject({
            translated: { content: "Done" },
        });
        expect(
            await db
                .select({ status: contentTranslationWorkTable.status })
                .from(contentTranslationWorkTable),
        ).toEqual([{ status: "completed" }]);
    });

    it("creates and enqueues one job when two readers both miss before admission", async () => {
        const enqueue = vi.spyOn(queue, "enqueueContentTranslationWork");
        try {
            // Both readers must miss the initial lookup before either can insert.
            let release: () => void;
            const bothReady = new Promise<void>((resolve) => {
                release = resolve;
            });
            let readers = 0;
            const request = () =>
                requestOpinionTranslation({
                    sourceVersion: currentSourceVersion,
                    requestMode: "queue_if_missing",
                    requesterUserId: normalUserId,
                    beforeQueueTranslationWork: async () => {
                        if (++readers === 2) release();
                        await bothReady;
                    },
                });
            const responses = await Promise.all([request(), request()]);
            for (const response of responses) expect(response).toBeDefined();
            expect(
                await db.select().from(contentTranslationWorkTable),
            ).toHaveLength(1);
            expect(enqueue).toHaveBeenCalledTimes(1);
        } finally {
            enqueue.mockRestore();
        }
    });

    it("joins running work without a new challenge or disturbing its lease", async () => {
        const leaseToken = "00000000-0000-4000-8000-000000000007";
        const leaseExpiresAt = new Date("2026-01-01T00:01:00.000Z");
        await db.insert(contentTranslationWorkTable).values({
            conversationId: 1,
            sourceKind: "opinion",
            opinionContentId: currentContentId,
            displayLanguageCode: "en",
            status: "running",
            priorityRank: 1,
            leaseOwner: "worker-1",
            leaseToken,
            leaseExpiresAt,
        });

        await requestOpinionTranslation({
            sourceVersion: currentSourceVersion,
            requestMode: "queue_if_missing",
            requesterUserId: normalUserId,
            beforeQueueTranslationWork: async () => {
                throw new Error("Existing work must not require admission");
            },
        });

        const rows = await db
            .select({
                status: contentTranslationWorkTable.status,
                priorityRank: contentTranslationWorkTable.priorityRank,
                leaseOwner: contentTranslationWorkTable.leaseOwner,
                leaseToken: contentTranslationWorkTable.leaseToken,
                leaseExpiresAt: contentTranslationWorkTable.leaseExpiresAt,
            })
            .from(contentTranslationWorkTable);
        expect(rows).toEqual([
            {
                status: "running",
                priorityRank: 0,
                leaseOwner: "worker-1",
                leaseToken,
                leaseExpiresAt,
            },
        ]);
    });

    it("cancels pending hidden work without disturbing running leases", async () => {
        const leaseToken = "00000000-0000-4000-8000-000000000008";
        const leaseExpiresAt = new Date("2026-01-01T00:01:00.000Z");
        await db.insert(contentTranslationWorkTable).values([
            {
                conversationId: 1,
                sourceKind: "opinion",
                opinionContentId: historicalContentId,
                displayLanguageCode: "en",
                status: "pending",
            },
            {
                conversationId: 1,
                sourceKind: "opinion",
                opinionContentId: currentContentId,
                displayLanguageCode: "en",
                status: "running",
                leaseOwner: "worker-1",
                leaseToken,
                leaseExpiresAt,
            },
        ]);

        await cancelPendingOpinionTranslationWorkForOpinion({
            db,
            opinionId,
            now: new Date("2026-01-01T00:00:30.000Z"),
        });

        const rows = await db
            .select({
                opinionContentId: contentTranslationWorkTable.opinionContentId,
                status: contentTranslationWorkTable.status,
                leaseOwner: contentTranslationWorkTable.leaseOwner,
                leaseToken: contentTranslationWorkTable.leaseToken,
                lastErrorCode: contentTranslationWorkTable.lastErrorCode,
            })
            .from(contentTranslationWorkTable);
        expect(rows).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    opinionContentId: historicalContentId,
                    status: "failed",
                    lastErrorCode: "ineligible_source",
                }),
                expect.objectContaining({
                    opinionContentId: currentContentId,
                    status: "running",
                    leaseOwner: "worker-1",
                    leaseToken,
                }),
            ]),
        );
    });

    it("cancels pending work when the opinion author is deleted", async () => {
        await db.insert(contentTranslationWorkTable).values({
            conversationId: 1,
            sourceKind: "opinion",
            opinionContentId: historicalContentId,
            displayLanguageCode: "en",
            status: "pending",
        });

        await cancelPendingOpinionTranslationWorkForUser({
            db,
            userId: opinionAuthorId,
            now: new Date("2026-01-01T00:00:30.000Z"),
        });

        const rows = await db
            .select({
                status: contentTranslationWorkTable.status,
                lastErrorCode: contentTranslationWorkTable.lastErrorCode,
                lastErrorMessage: contentTranslationWorkTable.lastErrorMessage,
            })
            .from(contentTranslationWorkTable);
        expect(rows).toEqual([
            {
                status: "failed",
                lastErrorCode: "ineligible_source",
                lastErrorMessage: "Opinion author account is deleted",
            },
        ]);
    });
});
