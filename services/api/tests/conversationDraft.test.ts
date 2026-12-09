import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { httpErrors } from "@fastify/sensible";
import swagger from "@fastify/swagger";
import { and, count, eq, sql } from "drizzle-orm";
import { pushSchema } from "drizzle-kit/api-postgres";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import Fastify, { type FastifyInstance } from "fastify";
import {
    serializerCompiler,
    validatorCompiler,
    jsonSchemaTransform,
} from "fastify-type-provider-zod";
import { Pool } from "pg";
import postgres from "postgres";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "../src/shared-backend/schema.js";
import { Dto } from "../src/shared/types/dto.js";
import { createConversationDraftService } from "../src/service/conversationDraft.js";
import { registerConversationDraftRoutes } from "../src/service/conversationDraftRoutes.js";
import { createConversationWriteService } from "../src/service/conversationWrite.js";
import { openConversation } from "../src/service/post.js";
import { insertGatheringResponse } from "../src/service/gatheringPersistence.js";
import {
    getSurveyConfigForConversation,
    setSurveyConfigForConversation,
} from "../src/service/survey.js";
import {
    getOrCreateDefaultProjectForOrganization,
    getOrCreatePersonalOrganization,
    setOrganizationMembershipRole,
} from "../src/service/projectAccess.js";
import { RealtimeSSEManager } from "../src/service/realtimeSSE.js";
import { createGatheringToPolisWorker } from "../src/gathering-to-polis-worker/worker.js";
import { expireGenerationWork } from "../src/gathering-to-polis-worker/lease.js";
import type { GatheringToPolisLogEvent } from "../src/shared-backend/logPrivacy.js";
import type { SupportedSpokenLanguageCodes } from "../src/shared/languages.js";
import { buildConverseInput } from "../src/gathering-to-polis-worker/converseInput.js";
import { createSimulatedProvider } from "../src/gathering-to-polis-worker/simulator.js";
import {
    GenerationError,
    type GenerationProvider,
} from "../src/gathering-to-polis-worker/protocol.js";

describe("project conversation drafts", () => {
    let container: StartedTestContainer;
    let client: postgres.Sql;
    let db: PostgresJsDatabase;
    let server: FastifyInstance;
    let conversationWrite: ReturnType<typeof createConversationWriteService>;
    const realtime = new RealtimeSSEManager();
    const broadcast = vi.spyOn(realtime, "broadcastToAllExcept");

    beforeAll(async () => {
        container = await new GenericContainer("postgres:16-alpine")
            .withEnvironment({
                POSTGRES_USER: "postgres",
                POSTGRES_PASSWORD: "postgres",
                POSTGRES_DB: "conversation_draft_test",
            })
            .withExposedPorts(5432)
            .start();
        const connection = {
            host: container.getHost(),
            port: container.getMappedPort(5432),
            user: "postgres",
            password: "postgres",
            database: "conversation_draft_test",
        };
        client = postgres({ ...connection, onnotice: () => undefined });
        db = drizzle({ client });
        const pool = new Pool(connection);
        try {
            await (
                await pushSchema(schema, drizzlePg({ client: pool }))
            ).apply();
        } finally {
            await pool.end();
        }
        conversationWrite = createConversationWriteService({
            db,
            googleCloudCredentials: undefined,
            valkeyRef: { current: undefined },
            realtimeSSEManager: realtime,
            voteBuffer: undefined,
            assertComparisonGitHubAllowed: () => undefined,
            enqueueTranslationWork: () => Promise.resolve(),
        });
        server = Fastify();
        server.setValidatorCompiler(validatorCompiler);
        server.setSerializerCompiler(serializerCompiler);
        await server.register(swagger, {
            openapi: { info: { title: "Draft test", version: "1" } },
            transform: jsonSchemaTransform,
        });
        registerConversationDraftRoutes({
            server,
            apiVersion: "v1",
            service: createConversationDraftService({
                db,
                createConversation: conversationWrite.create,
            }),
            authenticate(request) {
                const id = request.headers["x-test-user"];
                if (typeof id !== "string") throw httpErrors.unauthorized();
                return Promise.resolve(id);
            },
            displayLanguage: (request) =>
                request.headers["accept-language"] === "fr" ? "fr" : "en",
        });
        await server.ready();
        expect(server.swagger()).toHaveProperty([
            "paths",
            "/api/v1/conversation/draft/publish",
        ]);
    }, 120_000);

    afterAll(async () => {
        await server?.close();
        await client?.end({ timeout: 5 });
        await container?.stop();
    });

    async function createUser() {
        const id = randomUUID();
        await db
            .insert(schema.userTable)
            .values({ id, username: id.slice(0, 20) });
        return id;
    }

    async function project() {
        const userId = await createUser();
        const { organizationId } = await getOrCreatePersonalOrganization({
            db,
            userId,
            autoProvisionedDefaultLanguage: "en",
        });
        return {
            userId,
            organizationId,
            ...(await getOrCreateDefaultProjectForOrganization({
                db,
                organizationId,
            })),
        };
    }

    function post({
        action,
        payload,
        userId,
        language,
    }: {
        action:
            | "create"
            | "duplicate"
            | "list"
            | "get"
            | "save"
            | "discard"
            | "publish"
            | "list-linked-conversations"
            | "set-linked-conversation"
            | "list-linked-mapping-opinions"
            | "list-linked-gathering-responses";
        payload: object;
        userId?: string;
        language?: string;
    }) {
        return server.inject({
            method: "POST",
            url: `/api/v1/conversation/draft/${action}`,
            headers: {
                ...(userId === undefined ? {} : { "x-test-user": userId }),
                ...(language && { "accept-language": language }),
                "content-type": "application/json",
            },
            payload: JSON.stringify(payload),
        });
    }

    it("saves and replaces version-pinned draft sources without changing manual seeds or publishing", async () => {
        const { userId, projectSlug, organizationId } = await project();
        const fieldId = randomUUID();
        const detailField = randomUUID();
        const detail = "a".repeat(4_990);
        const createSource = async (settings: object) => {
            const result = await conversationWrite.create({
                userId,
                displayLanguage: "en",
                request: Dto.createNewConversationRequest.parse({
                    conversationTitle: "Published source",
                    isIndexed: false,
                    participationMode: "guest",
                    multilingualSetting: {
                        dynamicTranslationEnabled: false,
                        additionalLanguageCodes: [],
                    },
                    seedOpinionList: [],
                    ...settings,
                }),
            });
            if (!result.success) throw new Error(result.failure.reason);
            return result.conversationSlugId;
        };
        const gathering = {
            sourceType: "gathering",
            sourceConversationSlugId: await createSource({
                conversationType: "gathering",
                gathering: {
                    gatheringMode: "new",
                    responseVisibility: "facilitators",
                    responseFormat: [
                        {
                            fieldId,
                            label: "Idea <1>",
                            required: true,
                            characterLimit: 100,
                        },
                        {
                            fieldId: detailField,
                            label: "Details",
                            required: true,
                            characterLimit: 5000,
                        },
                    ],
                    seedGatheringResponses: [
                        [
                            { fieldId: detailField, value: detail },
                            { fieldId, value: "<x>\n&" },
                        ],
                    ],
                },
            }),
        };
        const mappingSlug = await createSource({
            conversationType: "polis",
            seedOpinionList: ["Mapping idea"],
        });
        const createDraft = async (conversationType: string) =>
            Dto.conversationDraft.parse(
                (
                    await post({
                        action: "create",
                        userId,
                        payload: { projectSlug, conversationType },
                    })
                ).json(),
            );
        const target = await createDraft("prioritizing");
        const set = (
            draftId: string,
            expectedRevision: number,
            linkedConversation: object | null,
            viewer = userId,
        ) =>
            post({
                action: "set-linked-conversation",
                userId: viewer,
                payload: { draftId, expectedRevision, linkedConversation },
            });
        const manual = {
            conversationType: "prioritizing",
            prioritizationType: "qv",
            seedStatements: [{ content: "Manual" }],
        };
        const save = (expectedRevision: number) =>
            post({
                action: "save",
                userId,
                payload: {
                    draftId: target.id,
                    expectedRevision,
                    content: manual,
                },
            });
        expect((await save(0)).statusCode).toBe(200);
        const race = await Promise.all([
            set(target.id, 1, gathering),
            set(target.id, 1, gathering),
        ]);
        expect(race.map((res) => res.statusCode).sort()).toEqual([200, 409]);
        const get = async () =>
            Dto.conversationDraft.parse(
                (
                    await post({
                        action: "get",
                        userId,
                        payload: { draftId: target.id },
                    })
                ).json(),
            );
        const linked = (await get()).linkedConversation;
        if (
            linked?.sourceType !== "gathering" ||
            !linked.selectedResponses?.length
        )
            throw new Error("Expected a pinned Gathering response");
        expect(linked.closeSourceOnPublish).toBe(true);
        const [pin] = linked.selectedResponses;
        const imported = `<p><strong>Idea &lt;1&gt;</strong></p><p>&lt;x&gt;<br />&amp;</p><p><strong>Details</strong></p><p>${detail}</p>`;
        expect((await get()).linkedPrioritizingItems).toEqual([
            {
                sourceVersion: pin.sourceVersion,
                originKind: "copy",
                content: imported,
            },
        ]);
        expect(
            (
                await set(target.id, 2, {
                    ...linked,
                    selectedResponses: [
                        { ...pin, sourceVersion: randomUUID() },
                    ],
                })
            ).statusCode,
        ).toBe(409);
        expect(
            (
                await set(target.id, 2, {
                    ...linked,
                    selectedResponses: [pin, pin],
                })
            ).statusCode,
        ).toBe(409);
        expect((await save(2)).json().linkedConversation).toEqual(linked);
        // Edit and switch method atomically, then recover the original classification on undo.
        const saveEdited = (
            expectedRevision: number,
            content: object,
            html: string,
        ) =>
            post({
                action: "save",
                userId,
                payload: {
                    draftId: target.id,
                    expectedRevision,
                    content,
                    linkedPrioritizingItemEdits: [
                        { sourceVersion: pin.sourceVersion, content: html },
                    ],
                },
            });
        const comparisons = {
            conversationType: "prioritizing",
            prioritizationType: "comparisons",
            comparisonMethod: "bws",
            seedOpinionList: ["Manual"],
        };
        const edited = await saveEdited(
            3,
            comparisons,
            "<p onclick='bad()'>Shorter</p>",
        );
        expect(edited.json()).toMatchObject({
            content: { ...comparisons, allowParticipantStatements: false },
            linkedPrioritizingItems: [
                {
                    content: "<p>Shorter</p>",
                    originKind: "adaptation",
                    sourceVersion: pin.sourceVersion,
                },
            ],
        });
        expect(
            (await set(target.id, 4, linked)).json().linkedPrioritizingItems,
        ).toEqual(edited.json().linkedPrioritizingItems);
        expect(
            (await saveEdited(5, manual, imported)).json()
                .linkedPrioritizingItems,
        ).toEqual([
            {
                content: imported,
                originKind: "copy",
                sourceVersion: pin.sourceVersion,
            },
        ]);
        const [{ opinionSlugId, sourceVersion }] =
            Dto.listLinkedMappingOpinionsResponse.parse(
                (
                    await post({
                        action: "list-linked-mapping-opinions",
                        userId,
                        payload: {
                            draftId: target.id,
                            sourceConversationSlugId: mappingSlug,
                        },
                    })
                ).json(),
            ).opinions;
        const mapping = {
            sourceType: "polis",
            sourceConversationSlugId: mappingSlug,
            selectedOpinions: [{ opinionSlugId, sourceVersion }],
            closeSourceOnPublish: false,
        };
        expect((await set(target.id, 6, mapping)).json()).toMatchObject({
            revision: 7,
            content: manual,
            linkedConversation: mapping,
            linkedPrioritizingItems: [
                { sourceVersion, originKind: "copy", content: "Mapping idea" },
            ],
        });
        expect(
            (
                await post({
                    action: "publish",
                    userId,
                    payload: { draftId: target.id, expectedRevision: 7 },
                })
            ).json(),
        ).toMatchObject({
            success: false,
            failure: { target: "draft", reason: "invalid_configuration" },
        });
        const manager = await createUser();
        await setOrganizationMembershipRole({
            db,
            userId: manager,
            organizationId,
            role: "moderator",
        });
        expect((await set(target.id, 7, null, manager)).statusCode).toBe(404);
        expect((await set(target.id, 7, null)).json()).not.toHaveProperty(
            "linkedConversation",
        );
        expect((await get()).content).toMatchObject(manual);
        expect((await get()).linkedPrioritizingItems).toBeUndefined();
        // A selection saved by the previous API has pins but no draft documents yet.
        const older = await createDraft("prioritizing");
        await db
            .update(schema.conversationDraftTable)
            .set({ content: { linkedConversation: linked } })
            .where(eq(schema.conversationDraftTable.id, older.id));
        const hydrated = await post({
            action: "save",
            userId,
            payload: {
                draftId: older.id,
                expectedRevision: 0,
                content: { conversationType: "prioritizing" },
            },
        });
        expect(hydrated.json()).toMatchObject({
            content: { prioritizationType: "qv" },
            linkedPrioritizingItems: [
                {
                    sourceVersion: pin.sourceVersion,
                    content: imported,
                    originKind: "copy",
                },
            ],
        });
        const addSubmissions = await post({
            action: "save",
            userId,
            payload: {
                draftId: older.id,
                expectedRevision: 1,
                content: { ...comparisons, allowParticipantStatements: true },
            },
        });
        expect(addSubmissions.statusCode).toBe(400);
        const amendment = await createDraft("gathering");
        expect((await set(amendment.id, 0, linked)).statusCode).toBe(400);
        expect(
            (await set(amendment.id, 0, gathering)).json().linkedConversation,
        ).toEqual({ ...gathering, closeSourceOnPublish: true });
        const independent = Dto.conversationDraft.parse(
            (
                await post({
                    action: "duplicate",
                    userId,
                    payload: { projectSlug, draftId: amendment.id },
                })
            ).json(),
        );
        expect(independent.linkedConversation).toBeUndefined();
        expect(independent.content).toMatchObject({
            gathering: {
                gatheringMode: "new",
                allowNewResponses: true,
                responseVisibility: "facilitators",
                responseFormat: [
                    { label: "Idea <1>" },
                    { label: "Details" },
                ],
            },
        });
        await db
            .update(schema.conversationTable)
            .set({ currentContentId: null })
            .where(
                eq(
                    schema.conversationTable.slugId,
                    gathering.sourceConversationSlugId,
                ),
            );
        expect((await set(target.id, 8, gathering)).statusCode).toBe(404);
    });

    function duplicate({
        userId,
        projectSlug,
        conversationSlugId,
    }: {
        userId: string;
        projectSlug: string;
        conversationSlugId: string;
    }) {
        return post({
            action: "duplicate",
            userId,
            payload: { projectSlug, conversationSlugId },
        });
    }

    it("duplicates the saved setup of an incomplete draft with a localized, bounded title and fresh field identities", async () => {
        const { userId, projectSlug } = await project();
        const source = Dto.conversationDraft.parse(
            (
                await post({
                    action: "create",
                    userId,
                    payload: { projectSlug, conversationType: "gathering" },
                })
            ).json(),
        );
        const fieldId = randomUUID();
        const prefix = "A".repeat(141);
        const saved = Dto.conversationDraft.parse(
            (
                await post({
                    action: "save",
                    userId,
                    payload: {
                        draftId: source.id,
                        expectedRevision: 0,
                        content: {
                            conversationType: "gathering",
                            conversationTitle: `${prefix}👩‍🔬`,
                            gathering: {
                                gatheringMode: "new",
                                responseFormat: [{ fieldId }],
                                seedGatheringResponses: [
                                    [{ fieldId, value: "Organizer seed" }],
                                ],
                            },
                        },
                    },
                })
            ).json(),
        );
        const payload = { projectSlug, draftId: source.id };
        expect(
            (
                await post({
                    action: "duplicate",
                    userId: await createUser(),
                    payload,
                })
            ).statusCode,
        ).toBe(404);
        expect(
            (
                await post({
                    action: "duplicate",
                    userId,
                    payload: { ...payload, conversationSlugId: "abcdefgh" },
                })
            ).statusCode,
        ).toBe(400);
        const copy = Dto.conversationDraft.parse(
            (
                await post({
                    action: "duplicate",
                    userId,
                    payload,
                    language: "fr",
                })
            ).json(),
        );
        expect(copy.id).not.toBe(source.id);
        expect(copy.revision).toBe(0);
        expect(copy.conversationTitle).toBe(`${prefix} (copie)`);
        if (
            copy.content.conversationType !== "gathering" ||
            copy.content.gathering?.gatheringMode !== "new"
        )
            throw new Error("Missing copied Gathering setup");
        const copiedField =
            copy.content.gathering.responseFormat?.at(0)?.fieldId;
        expect(copiedField).toBeDefined();
        expect(copiedField).not.toBe(fieldId);
        expect(copy.content.gathering.seedGatheringResponses).toEqual([
            [{ fieldId: copiedField, value: "Organizer seed" }],
        ]);
        expect(
            (
                await post({
                    action: "get",
                    userId,
                    payload: { draftId: source.id },
                })
            ).json(),
        ).toEqual(saved);
        await post({
            action: "discard",
            userId,
            payload: { draftId: source.id, expectedRevision: saved.revision },
        });
        expect(
            (await post({ action: "duplicate", userId, payload })).statusCode,
        ).toBe(404);
    });

    it("rejects a historical QV item over the draft write limit without creating a duplicate", async () => {
        const { userId, projectSlug, projectId } = await project();
        const created = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "prioritizing",
                prioritizationType: "qv",
                creditPricing: "quadratic",
                conversationTitle: "Priorities",
                isIndexed: false,
                participationMode: "guest",
                multilingualSetting: {
                    dynamicTranslationEnabled: false,
                    additionalLanguageCodes: [],
                },
                seedStatements: [{ content: "First" }],
            }),
        });
        if (!created.success)
            throw new Error(`QV source: ${created.failure.reason}`);
        const { conversationSlugId } = created;
        const [item] = await db
            .select({
                currentContentId: schema.rankingItemTable.currentContentId,
            })
            .from(schema.rankingItemTable)
            .innerJoin(
                schema.conversationTable,
                eq(
                    schema.rankingItemTable.conversationId,
                    schema.conversationTable.id,
                ),
            )
            .where(eq(schema.conversationTable.slugId, conversationSlugId));
        if (item.currentContentId === null) throw new Error("Missing QV seed");
        // Historical documents can fit the overall draft budget but exceed
        // today's 60,000-byte limit for a single item.
        const text = "界".repeat(20_001);
        await db
            .update(schema.rankingItemContentTable)
            .set({ content: text, contentPlainText: text })
            .where(
                eq(schema.rankingItemContentTable.id, item.currentContentId),
            );
        expect(
            (await duplicate({ userId, projectSlug, conversationSlugId }))
                .statusCode,
        ).toBe(400);
        expect(
            await db.$count(
                schema.conversationDraftTable,
                eq(schema.conversationDraftTable.projectId, projectId),
            ),
        ).toBe(0);
    });

    it("duplicates Mapping settings and survey definitions without contribution or survey identities", async () => {
        const { userId, projectSlug, organizationId } = await project();
        const created = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "polis",
                conversationTitle: "Transit",
                conversationBody: "A new route",
                isIndexed: false,
                participationMode: "guest",
                multilingualSetting: {
                    dynamicTranslationEnabled: false,
                    additionalLanguageCodes: [],
                },
                votingPresentation: "one_at_a_time",
                allowParticipantStatements: false,
                aiLabelingEnabled: false,
                seedOpinionList: ["Organizer", "Participant"],
            }),
        });
        if (!created.success)
            throw new Error("Missing conversation to duplicate");
        const { conversationSlugId } = created;
        const [source] = await db
            .select({ id: schema.conversationTable.id })
            .from(schema.conversationTable)
            .where(eq(schema.conversationTable.slugId, conversationSlugId));
        const [participant] = await db
            .select({ id: schema.opinionTable.id })
            .from(schema.opinionTable)
            .where(eq(schema.opinionTable.conversationId, source.id))
            .orderBy(schema.opinionTable.id)
            .offset(1);
        await db
            .update(schema.opinionTable)
            .set({ isSeed: false, authorId: await createUser() })
            .where(eq(schema.opinionTable.id, participant.id));
        await db.transaction((tx) =>
            setSurveyConfigForConversation({
                db: tx,
                now: new Date(),
                conversationId: source.id,
                conversationSlugId,
                surveyConfig: {
                    questions: [
                        {
                            questionType: "choice",
                            choiceDisplay: "list",
                            questionText: "Route?",
                            isRequired: false,
                            displayOrder: 0,
                            isPublicAggregateSuppressionEnabled: true,
                            constraints: { type: "choice", minSelections: 1 },
                            options: [
                                { optionText: "East", displayOrder: 0 },
                                {
                                    optionText: "West",
                                    displayOrder: 1,
                                    allowsText: true,
                                },
                            ],
                        },
                    ],
                },
            }),
        );
        const moderator = await createUser();
        await setOrganizationMembershipRole({
            db,
            organizationId,
            userId: moderator,
            role: "moderator",
        });
        expect(
            (
                await duplicate({
                    userId: moderator,
                    projectSlug,
                    conversationSlugId,
                })
            ).statusCode,
        ).toBe(404);
        const other = await project();
        expect(
            (await duplicate({ ...other, conversationSlugId })).statusCode,
        ).toBe(404);
        const draft = Dto.conversationDraft.parse(
            (
                await duplicate({
                    userId,
                    projectSlug,
                    conversationSlugId,
                })
            ).json(),
        );
        expect(draft).not.toHaveProperty("linkedConversation");
        expect(draft.content).toMatchObject({
            conversationType: "polis",
            conversationTitle: "Transit (Copy)",
            conversationBody: "A new route",
            seedOpinionList: ["Organizer"],
            votingPresentation: "one_at_a_time",
            allowParticipantStatements: false,
            aiLabelingEnabled: false,
            isIndexed: false,
            languageSettingsSource: "conversation_override",
            participationMode: "guest",
        });
        if (draft.content.conversationType !== "polis")
            throw new Error("Expected Mapping");
        const question = draft.content.surveyConfig?.questions.at(0);
        if (question?.questionType !== "choice")
            throw new Error("Missing duplicated survey");
        expect(question.questionSlugId).toBeUndefined();
        expect(question.options.map((option) => option.optionSlugId)).toEqual([
            undefined,
            undefined,
        ]);
        expect(question.options).toMatchObject([
            { optionText: "East" },
            { optionText: "West", allowsText: true },
        ]);
        const sourceSurvey = await getSurveyConfigForConversation({
            db,
            conversationId: source.id,
        });
        await db
            .update(schema.conversationTable)
            .set({ deletedAt: new Date(), currentContentId: null })
            .where(eq(schema.conversationTable.id, source.id));
        expect(
            (await duplicate({ userId, projectSlug, conversationSlugId }))
                .statusCode,
        ).toBe(404);
        await db.insert(schema.premiumFeatureEntitlementTable).values({
            organizationId,
            feature: "survey",
            startsAt: new Date(0),
        });
        const independent = Dto.publishConversationDraftResponse.parse(
            (
                await post({
                    action: "publish",
                    userId,
                    payload: { draftId: draft.id, expectedRevision: 0 },
                })
            ).json(),
        );
        if (!independent.success)
            throw new Error("Draft with duplicated survey failed to publish");
        const [target] = await db
            .select({ id: schema.conversationTable.id })
            .from(schema.conversationTable)
            .where(
                eq(
                    schema.conversationTable.slugId,
                    independent.conversationSlugId,
                ),
            );
        const targetSurvey = await getSurveyConfigForConversation({
            db,
            conversationId: target.id,
        });
        const oldQuestion = sourceSurvey?.questions.at(0),
            newQuestion = targetSurvey?.questions.at(0);
        if (
            oldQuestion?.questionType !== "choice" ||
            newQuestion?.questionType !== "choice"
        )
            throw new Error("Missing published survey definitions");
        expect(newQuestion.questionSlugId).toBeDefined();
        expect(newQuestion.questionSlugId).not.toBe(oldQuestion.questionSlugId);
        for (const option of newQuestion.options) {
            expect(option.optionSlugId).toBeDefined();
            expect(
                oldQuestion.options.map((old) => old.optionSlugId),
            ).not.toContain(option.optionSlugId);
        }
    });

    async function queuedGatheringToPolisDraft(languages?: {
        gathering: SupportedSpokenLanguageCodes | null;
        project: SupportedSpokenLanguageCodes | null;
    }) {
        const { userId, projectSlug, projectId, organizationId } =
            await project();
        const fieldId = randomUUID();
        const source = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "gathering",
                conversationTitle: "Funding policy",
                isIndexed: false,
                participationMode: "guest",
                multilingualSetting: {
                    dynamicTranslationEnabled: false,
                    additionalLanguageCodes: [],
                },
                gathering: {
                    gatheringMode: "new",
                    responseVisibility: "facilitators",
                    responseFormat: [
                        {
                            fieldId,
                            label: "Recommendation",
                            required: true,
                            characterLimit: 5000,
                        },
                    ],
                    seedGatheringResponses: [
                        "Fund heating first",
                        "Fund insulation first",
                    ].map((value) => [{ fieldId, value }]),
                },
            }),
        });
        if (!source.success) throw new Error("Missing source");
        if (languages) {
            await db
                .update(schema.conversationContentTable)
                .set({ sourceLanguageCode: languages.gathering })
                .from(schema.conversationTable)
                .where(
                    and(
                        eq(
                            schema.conversationTable.slugId,
                            source.conversationSlugId,
                        ),
                        eq(
                            schema.conversationContentTable.id,
                            schema.conversationTable.currentContentId,
                        ),
                    ),
                );
            await db
                .update(schema.projectContentTable)
                .set({ sourceLanguageCode: languages.project })
                .where(eq(schema.projectContentTable.projectId, projectId));
        }
        const service = createConversationDraftService({
            db,
            createConversation: conversationWrite.create,
            gatheringToPolisConfig: {
                provider: "simulated",
                model: "synthetic",
                checkModel: "synthetic",
            },
        });
        const draft = await service.create({
            userId,
            request: { projectSlug, conversationType: "polis" },
        });
        const get = () =>
            service.get({ userId, request: { draftId: draft.id } });
        const content = {
            conversationType: "polis" as const,
            conversationTitle: "Where should funding go?",
            seedOpinionList: ["Original manual"],
        };
        const link = {
            sourceType: "gathering" as const,
            sourceConversationSlugId: source.conversationSlugId,
            closeSourceOnPublish: false,
        };
        const queued = await service.save({
            userId,
            request: {
                draftId: draft.id,
                expectedRevision: 0,
                content,
                linkedConversation: link,
            },
        });
        expect(queued.mappingGeneration?.status).toBe("queued");
        expect(queued.mappingSuggestions).toBeUndefined();
        const pins = queued.linkedConversation;
        if (pins?.sourceType !== "gathering" || !pins.selectedResponses)
            throw new Error("Missing pins");
        const onEvent = vi.fn<(event: GatheringToPolisLogEvent) => void>();
        const worker = (provider: GenerationProvider, allowPrivate = true) =>
            createGatheringToPolisWorker({
                database: db,
                signal: new AbortController().signal,
                providerKind: "simulated",
                provider,
                allowPrivate,
                onEvent,
            });
        return {
            worker,
            onEvent,
            service,
            get,
            content,
            link,
            queued,
            draft,
            pins: pins.selectedResponses,
            userId,
            organizationId,
        };
    }

    it.each([
        { gathering: "pl", project: "fr", expected: "pl" },
        { gathering: null, project: "fr", expected: undefined },
        { gathering: null, project: null, expected: undefined },
    ] as const)(
        "uses output language $expected with Gathering $gathering and project $project regardless of response language",
        async ({ gathering, project, expected }) => {
            const { worker, get, draft, userId, link } =
                await queuedGatheringToPolisDraft({
                    gathering,
                    project,
                });
            const page = await post({
                action: "list-linked-conversations",
                userId,
                payload: { draftId: draft.id },
            });
            expect(page.statusCode).toBe(200);
            const { conversations } = Dto.listLinkedConversationsResponse.parse(
                page.json(),
            );
            expect(
                conversations.map((source) => [
                    source.conversationSlugId,
                    source.sourceLanguageCode,
                ]),
            ).toEqual([[link.sourceConversationSlugId, expected]]);
            const success = createSimulatedProvider("success");
            const observed = new Set<string | undefined>();
            const instructions: string[] = [];
            await worker(async (turn) => {
                if (
                    turn.request.stage === "write" ||
                    turn.request.stage === "omissions"
                ) {
                    observed.add(turn.context.language);
                    instructions.push(buildConverseInput(turn).system[0].text);
                }
                return await success(turn);
            }).runOne();
            expect((await get()).mappingSuggestions).toHaveLength(2);
            expect(observed).toEqual(new Set([expected]));
            for (const prompt of instructions) {
                if (expected)
                    expect(prompt).toContain(
                        `Write the suggested statements in ${expected}`,
                    );
                else
                    expect(prompt).not.toContain(
                        "Write the suggested statements in",
                    );
            }
        },
    );

    it("allows only one concurrent claim of a runnable generation", async () => {
        const { worker, queued, get, onEvent } =
            await queuedGatheringToPolisDraft();
        const success = createSimulatedProvider("success");
        const claims = await Promise.all(
            Array.from({ length: 4 }, () => worker(success).runOne()),
        );
        expect(claims.filter(Boolean)).toHaveLength(1);
        expect((await get()).revision).toBe(queued.revision + 1);
        expect(onEvent.mock.calls.map(([event]) => event.outcome)).toEqual([
            "claimed",
            "ready",
        ]);
    });

    it("clears expired generation evidence without waiting for its provider to come back", async () => {
        const { worker, get, draft, queued } =
            await queuedGatheringToPolisDraft();
        await worker(createSimulatedProvider("unknown-outcome")).runOne();
        const jobs = schema.gatheringToPolisGenerationTable;
        const batches = schema.gatheringToPolisGenerationBatchTable;
        const [job] = await db
            .update(jobs)
            .set({ createdAt: new Date(0) })
            .where(eq(jobs.draftId, draft.id))
            .returning({ id: jobs.id });
        const findings = () =>
            db
                .select({
                    evidence: batches.findings,
                    deletedAt: batches.deletedAt,
                })
                .from(batches)
                .where(eq(batches.generationId, job.id));
        expect((await findings())[0].evidence).not.toBeNull();
        await expireGenerationWork(db);
        expect(await findings()).toEqual([
            { evidence: null, deletedAt: expect.any(Date) },
        ]);
        expect(await get()).toMatchObject({
            revision: queued.revision,
            mappingGeneration: {
                status: "failed",
                failure: "budget_exhausted",
            },
        });
        expect(await worker(createSimulatedProvider("success")).runOne()).toBe(
            false,
        );
    });

    it("supersedes a worker with an in-flight model reply when the selected responses change", async () => {
        const {
            worker,
            service,
            get,
            content,
            link,
            queued,
            draft,
            pins,
            userId,
        } = await queuedGatheringToPolisDraft();
        const events = new EventEmitter();
        const entered = once(events, "entered");
        const resume = once(events, "resume");
        const success = createSimulatedProvider("success");
        const obsolete = worker(async (turn) => {
            const result = await success(turn);
            events.emit("entered");
            await resume;
            return result;
        }).runOne();
        await entered;
        try {
            const changed = await service.save({
                userId,
                request: {
                    draftId: draft.id,
                    expectedRevision: 1,
                    content,
                    linkedConversation: {
                        ...link,
                        selectedResponses: pins.slice(0, 1),
                    },
                },
            });
            expect(changed.mappingGeneration?.id).not.toBe(
                queued.mappingGeneration?.id,
            );
        } finally {
            events.emit("resume");
            await obsolete;
        }
        expect((await get()).mappingSuggestions).toBeUndefined();
        await worker(success).runOne();
        expect((await get()).mappingSuggestions).toHaveLength(1);
    });

    it("authorizes retries before revision checks, preserves spend ownership and concurrent manual edits", async () => {
        const { worker, service, get, content, draft, userId, organizationId } =
            await queuedGatheringToPolisDraft();
        const success = createSimulatedProvider("success");
        await worker(createSimulatedProvider("invalid-output")).runOne();
        const failed = await get();
        if (failed.mappingGeneration?.status !== "failed")
            throw new Error("Expected failed job");
        const manager = await createUser();
        const retryRequest = {
            draftId: draft.id,
            generationId: failed.mappingGeneration.id,
            expectedRevision: failed.revision,
        };
        await expect(
            service.retryGatheringToPolisGeneration({
                userId: manager,
                request: { ...retryRequest, expectedRevision: 0 },
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
        await setOrganizationMembershipRole({
            db,
            userId: manager,
            organizationId,
            role: "manager",
        });
        const retry = () =>
            service.retryGatheringToPolisGeneration({
                userId: manager,
                request: retryRequest,
            });
        const [first, second] = await Promise.all([retry(), retry()]);
        expect(first).toEqual(second);
        const [job] = await db
            .select({
                requestedBy: schema.gatheringToPolisGenerationTable.requestedBy,
            })
            .from(schema.gatheringToPolisGenerationTable)
            .where(
                eq(
                    schema.gatheringToPolisGenerationTable.id,
                    retryRequest.generationId,
                ),
            );
        expect(job.requestedBy).toBe(userId);
        let saved = false;
        await worker(async (turn) => {
            const result = await success(turn);
            if (!saved) {
                saved = true;
                await service.save({
                    userId,
                    request: {
                        draftId: draft.id,
                        expectedRevision: failed.revision,
                        content: {
                            ...content,
                            seedOpinionList: ["Later manual"],
                        },
                    },
                });
            }
            return result;
        }).runOne();
        const ready = await get();
        expect(ready).toMatchObject({
            revision: failed.revision + 2,
            mappingGeneration: { status: "ready" },
            content: { seedOpinionList: ["Later manual"] },
        });
        expect(ready.mappingSuggestions).toHaveLength(2);
        expect(ready.mappingSuggestions?.[0].accepted).toBe(false);
    });

    it("does not spend another writing call on duplicate omissions and deduplicates the final visible wording", async () => {
        const { worker, get, onEvent } = await queuedGatheringToPolisDraft();
        const success = createSimulatedProvider("success");
        await worker(async (turn) => {
            const reply = await success(turn);
            if (turn.request.stage === "omissions")
                return [{ text: "Fund heating first", refs: [0] }];
            if (turn.request.stage !== "write") return reply;
            return [
                { text: "Original\u202e manual", refs: [0] },
                { text: "Fund heating first", refs: [0] },
                { text: "Fund heating\u202e first", refs: [0] },
            ];
        }).runOne();
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({ outcome: "ready", calls: 4 }),
        );
        expect((await get()).mappingSuggestions).toEqual([
            {
                content: "Fund heating first",
                accepted: false,
                suggestionId: expect.any(String),
            },
        ]);
    });

    it("reclaims a split after one leaf committed and drains it with enqueue disabled", async () => {
        const { worker, onEvent, draft, userId, queued, content } =
            await queuedGatheringToPolisDraft();
        const split = createSimulatedProvider("truncated");
        const jobs = schema.gatheringToPolisGenerationTable;
        await worker(async (turn) => {
            const reply = await split(turn);
            if (
                turn.request.stage === "extract" &&
                turn.request.responses[0].ref === 1
            ) {
                // The second leaf received a model reply but didn't commit it before lease expiry.
                await db
                    .update(jobs)
                    .set({ availableAt: new Date(0) })
                    .where(eq(jobs.draftId, draft.id));
            }
            return reply;
        }).runOne();
        const disabled = createConversationDraftService({
            db,
            createConversation: conversationWrite.create,
        });
        const saved = await disabled.save({
            userId,
            request: {
                draftId: draft.id,
                expectedRevision: queued.revision,
                content,
            },
        });
        expect(saved.mappingGeneration).toMatchObject({
            id: queued.mappingGeneration?.id,
            status: "running",
        });
        expect(saved.mappingSuggestions).toBeUndefined();
        const extracted: number[] = [];
        const checkedForOmissions: number[] = [];
        await worker(async (turn) => {
            if (turn.request.stage === "extract")
                extracted.push(...turn.request.responses.map((row) => row.ref));
            if (turn.request.stage === "omissions")
                checkedForOmissions.push(
                    ...turn.request.responses.map((row) => row.ref),
                );
            return await split(turn);
        }).runOne();
        expect(extracted).toEqual([1]);
        expect(checkedForOmissions).toEqual([0, 1]);
        const get = () =>
            disabled.get({ userId, request: { draftId: draft.id } });
        const ready = await get();
        expect(ready.revision).toBe(saved.revision + 1);
        expect(ready.mappingGeneration).toMatchObject({
            id: queued.mappingGeneration?.id,
            status: "ready",
        });
        expect(
            ready.mappingSuggestions?.map((row) => row.content).sort(),
        ).toEqual(["Fund heating first", "Fund insulation first"]);
        expect(await worker(split).runOne()).toBe(false);
        expect(await get()).toEqual(ready);
        expect(onEvent.mock.calls.map(([event]) => event.outcome)).toEqual([
            "claimed",
            "reclaimed",
            "ready",
        ]);
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                outcome: "ready",
                attemptCount: 2,
                ageMs: expect.any(Number),
                reservedTokens: expect.any(Number),
            }),
        );
    });

    it("fails the whole selection when even a single extraction reply is truncated", async () => {
        const { worker, get, queued } = await queuedGatheringToPolisDraft();
        const split = createSimulatedProvider("truncated");
        await worker(async (turn) => {
            const reply = await split(turn);
            if (
                turn.request.stage === "extract" &&
                turn.request.responses[0].ref === 1
            )
                throw new GenerationError("too_large");
            return reply;
        }).runOne();
        const failed = await get();
        expect(failed).toMatchObject({
            revision: queued.revision,
            mappingGeneration: { status: "failed", failure: "input_too_large" },
        });
        expect(failed.mappingSuggestions).toBeUndefined();
    });

    it("keeps the reservation for a lost writer reply and resumes from extraction", async () => {
        const { worker, get, draft } = await queuedGatheringToPolisDraft();
        const jobs = schema.gatheringToPolisGenerationTable;
        const counters = async () => {
            const [job] = await db
                .select({
                    calls: jobs.calls,
                    tokens: jobs.reservedTokens,
                    status: jobs.status,
                })
                .from(jobs)
                .where(eq(jobs.draftId, draft.id));
            return job;
        };
        await worker(createSimulatedProvider("unknown-outcome")).runOne();
        const lost = await counters();
        expect(lost).toMatchObject({ status: "queued", calls: 2 });
        expect(lost.tokens).toBeGreaterThan(8192);
        await db
            .update(jobs)
            .set({ availableAt: new Date(0) })
            .where(eq(jobs.draftId, draft.id));
        const success = createSimulatedProvider("success");
        const stages: string[] = [];
        await worker((turn) => {
            stages.push(turn.request.stage);
            return success(turn);
        }).runOne();
        expect(stages).toEqual(["write", "omissions", "check"]);
        expect(await counters()).toMatchObject({ status: "ready", calls: 5 });
        expect((await counters()).tokens).toBeGreaterThan(lost.tokens ?? 0);
        expect((await get()).mappingSuggestions).toHaveLength(2);
    });

    it.each([
        { calls: 2, reservedTokens: 1_999_999 },
        { calls: 20, reservedTokens: null },
    ])(
        "refuses a dispatch that cannot fit the remaining allowance ($reservedTokens reserved)",
        async (spent) => {
            const { worker, service, get, draft, userId, queued } =
                await queuedGatheringToPolisDraft();
            const jobs = schema.gatheringToPolisGenerationTable;
            await db.update(jobs).set(spent).where(eq(jobs.draftId, draft.id));
            await worker(createSimulatedProvider("success")).runOne();
            const failed = await get();
            expect(failed).toMatchObject({
                revision: queued.revision,
                mappingGeneration: {
                    status: "failed",
                    failure: "budget_exhausted",
                },
            });
            expect(failed.mappingSuggestions).toBeUndefined();
            const [row] = await db
                .select({
                    id: jobs.id,
                    calls: jobs.calls,
                    reservedTokens: jobs.reservedTokens,
                    context: jobs.context,
                })
                .from(jobs)
                .where(eq(jobs.draftId, draft.id));
            expect(row).toMatchObject({ ...spent, context: null });
            await expect(
                service.retryGatheringToPolisGeneration({
                    userId,
                    request: {
                        draftId: draft.id,
                        expectedRevision: failed.revision,
                        generationId: row.id,
                    },
                }),
            ).rejects.toMatchObject({ statusCode: 409 });
        },
    );

    it.each(["before writing", "after checking"] as const)(
        "discards work when a selected response is hidden %s",
        async (when) => {
            const { worker, draft, pins, queued } =
                await queuedGatheringToPolisDraft();
            const success = createSimulatedProvider("success");
            const hide = () =>
                db
                    .update(schema.gatheringResponseTable)
                    .set({ moderation: "hide" })
                    .where(
                        eq(
                            schema.gatheringResponseTable.slugId,
                            pins[0].responseSlugId,
                        ),
                    );
            await worker(async (turn) => {
                if (when === "before writing" && turn.request.stage === "write")
                    await hide();
                const reply = await success(turn);
                if (when === "after checking" && turn.request.stage === "check")
                    await hide();
                return reply;
            }).runOne();
            const jobs = schema.gatheringToPolisGenerationTable;
            const [job] = await db
                .select({
                    status: jobs.status,
                    calls: jobs.calls,
                    context: jobs.context,
                })
                .from(jobs)
                .where(eq(jobs.draftId, draft.id));
            expect(job).toEqual({
                status: "needs_refresh",
                context: null,
                calls: when === "before writing" ? 1 : 4,
            });
            const [stored] = await db
                .select({ revision: schema.conversationDraftTable.revision })
                .from(schema.conversationDraftTable)
                .where(eq(schema.conversationDraftTable.id, draft.id));
            expect(stored.revision).toBe(queued.revision);
        },
    );

    it("does not dispatch a simulation snapshot routed to a Bedrock worker", async () => {
        const { draft, get, onEvent } = await queuedGatheringToPolisDraft();
        const jobs = schema.gatheringToPolisGenerationTable;
        await db
            .update(jobs)
            .set({ provider: "bedrock" })
            .where(eq(jobs.draftId, draft.id));
        const provider = vi.fn<GenerationProvider>();
        await createGatheringToPolisWorker({
            database: db,
            providerKind: "bedrock",
            allowPrivate: true,
            provider,
            signal: new AbortController().signal,
            onEvent,
        }).runOne();
        expect(provider).not.toHaveBeenCalled();
        expect((await get()).mappingGeneration).toMatchObject({
            status: "failed",
            failure: "provider_configuration",
        });
    });

    it("rechecks selection eligibility after waiting on the generation row before dispatch", async () => {
        const { worker, draft, pins } = await queuedGatheringToPolisDraft();
        const jobs = schema.gatheringToPolisGenerationTable;
        const events = new EventEmitter();
        const atProvider = once(events, "provider");
        const reserve = once(events, "reserve");
        const success = createSimulatedProvider("success");
        const completedDispatch = vi.fn();
        const running = worker(async (turn) => {
            events.emit("provider");
            await reserve;
            const reply = await success(turn);
            completedDispatch();
            return reply;
        }).runOne();
        await atProvider;
        try {
            await db.transaction(async (tx) => {
                const [lock] = await tx
                    .select({ pid: sql<number>`pg_backend_pid()` })
                    .from(jobs)
                    .where(eq(jobs.draftId, draft.id))
                    .for("no key update");
                events.emit("reserve");
                await vi.waitFor(async () => {
                    const [row] = await client<{ waiting: boolean }[]>`
                        SELECT EXISTS (
                            SELECT FROM pg_stat_activity
                            WHERE ${lock.pid} = ANY(pg_blocking_pids(pid))
                        ) AS waiting`;
                    expect(row.waiting).toBe(true);
                });
                await tx
                    .update(schema.gatheringResponseTable)
                    .set({ moderation: "hide" })
                    .where(
                        eq(
                            schema.gatheringResponseTable.slugId,
                            pins[0].responseSlugId,
                        ),
                    );
            });
        } finally {
            events.emit("reserve");
            await running;
        }
        expect(completedDispatch).not.toHaveBeenCalled();
        expect(
            await db
                .select({ calls: jobs.calls, status: jobs.status })
                .from(jobs)
                .where(eq(jobs.draftId, draft.id)),
        ).toEqual([{ calls: 0, status: "needs_refresh" }]);
    });

    it("withholds tool rereads if the requester loses management access during a model call", async () => {
        const { worker, userId, organizationId, draft } =
            await queuedGatheringToPolisDraft();
        const success = createSimulatedProvider("success");
        const received = vi.fn();
        await worker(async (turn) => {
            const reply = await success(turn);
            if (turn.request.stage === "write") {
                await setOrganizationMembershipRole({
                    db,
                    userId,
                    organizationId,
                    role: "moderator",
                });
                received(await turn.read([0]));
            }
            return reply;
        }).runOne();
        expect(received).not.toHaveBeenCalled();
        const jobs = schema.gatheringToPolisGenerationTable;
        expect(
            await db
                .select({ status: jobs.status, calls: jobs.calls })
                .from(jobs)
                .where(eq(jobs.draftId, draft.id)),
        ).toEqual([{ status: "needs_refresh", calls: 2 }]);
    });

    it("blocks private dispatch and keeps checkpoint refs stable across a reordered selection and lease reclaim", async () => {
        const {
            worker,
            service,
            get,
            content,
            link,
            queued: next,
            draft,
            pins,
            userId,
        } = await queuedGatheringToPolisDraft();
        const success = createSimulatedProvider("success");
        const events = new EventEmitter();
        const blocked = vi.fn(success);
        await worker(blocked, false).runOne();
        expect(blocked).not.toHaveBeenCalled();
        expect((await get()).mappingGeneration).toMatchObject({
            id: next.mappingGeneration?.id,
            status: "needs_refresh",
        });

        const fresh = await service.save({
            userId,
            request: {
                draftId: draft.id,
                expectedRevision: next.revision,
                content,
                linkedConversation: link,
            },
        });
        const active = fresh.mappingGeneration;
        if (!active) throw new Error("Missing generation after refresh");
        // Lose the lease after extraction has committed, while the writer is in flight.
        const writing = once(events, "writing");
        const release = once(events, "release");
        const late = worker(async (turn) => {
            const result = await success(turn);
            if (turn.request.stage === "write") {
                events.emit("writing");
                await release;
            }
            return result;
        }).runOne();
        await writing;
        try {
            const reordered = await service.save({
                userId,
                request: {
                    draftId: draft.id,
                    expectedRevision: fresh.revision,
                    content,
                    linkedConversation: {
                        ...link,
                        selectedResponses: pins.toReversed(),
                    },
                },
            });
            expect(reordered.mappingGeneration?.id).toBe(active.id);
            await db
                .update(schema.gatheringToPolisGenerationTable)
                .set({ availableAt: new Date(0) })
                .where(
                    eq(schema.gatheringToPolisGenerationTable.id, active.id),
                );
            let resumedExtractions = 0;
            const comparisons: { candidate: string; source: string }[] = [];
            await worker(async (turn) => {
                if (turn.request.stage === "extract") resumedExtractions++;
                if (turn.request.stage === "check") {
                    const { responses, candidates } = turn.request;
                    for (const candidate of candidates)
                        comparisons.push({
                            candidate: candidate.text,
                            source:
                                responses.find(
                                    (r) => r.ref === candidate.refs[0],
                                )?.fields[0].value ?? "",
                        });
                }
                return await success(turn);
            }).runOne();
            expect(resumedExtractions).toBe(0);
            expect(comparisons).toHaveLength(2);
            for (const { candidate, source } of comparisons)
                expect(candidate).toBe(source);
        } finally {
            events.emit("release");
            await late;
        }
        expect((await get()).revision).toBe(fresh.revision + 2);
        await db
            .update(schema.gatheringResponseTable)
            .set({ moderation: "hide" })
            .where(
                eq(
                    schema.gatheringResponseTable.slugId,
                    pins[0].responseSlugId,
                ),
            );
        await expect(get()).rejects.toMatchObject({ statusCode: 409 });
        const unlinked = await service.save({
            userId,
            request: {
                draftId: draft.id,
                expectedRevision: fresh.revision + 2,
                content,
                linkedConversation: null,
            },
        });
        expect(unlinked.mappingGeneration).toBeUndefined();
        expect(unlinked.mappingSuggestions).toBeUndefined();
    });

    it("replaces the whole Mapping review only on a saved selection change and publishes accepted wording", async () => {
        const { userId, projectSlug } = await project();
        const fieldId = randomUUID();
        const created = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "gathering",
                conversationTitle: "Bus service",
                isIndexed: false,
                participationMode: "guest",
                multilingualSetting: {
                    dynamicTranslationEnabled: false,
                    additionalLanguageCodes: [],
                },
                gathering: {
                    gatheringMode: "new",
                    responseVisibility: "facilitators",
                    responseFormat: [
                        {
                            fieldId,
                            label: "Idea",
                            required: true,
                            characterLimit: 5000,
                        },
                    ],
                    seedGatheringResponses: [
                        "Night buses",
                        "Free <b>fares</b>",
                        "Bus shelters",
                    ].map((value) => [{ fieldId, value }]),
                },
            }),
        });
        if (!created.success) throw new Error("Missing Gathering fixture");
        const sourceSlug = created.conversationSlugId;
        const draft = Dto.conversationDraft.parse(
            (
                await post({
                    action: "create",
                    userId,
                    payload: { projectSlug, conversationType: "polis" },
                })
            ).json(),
        );
        const save = (expectedRevision: number, changes: object = {}) =>
            post({
                action: "save",
                userId,
                payload: {
                    draftId: draft.id,
                    expectedRevision,
                    content: {
                        conversationType: "polis",
                        conversationTitle: "Better buses",
                        seedOpinionList: ["Manual"],
                    },
                    ...changes,
                },
            });
        const source = {
            sourceType: "gathering",
            sourceConversationSlugId: sourceSlug,
        };
        const get = async () =>
            Dto.conversationDraft.parse(
                (
                    await post({
                        action: "get",
                        userId,
                        payload: { draftId: draft.id },
                    })
                ).json(),
            );
        const initial = Dto.conversationDraft.parse(
            (await save(0, { linkedConversation: source })).json(),
        );
        const suggestion = initial.mappingSuggestions?.at(0);
        const pins = initial.linkedConversation;
        if (
            !suggestion ||
            pins?.sourceType !== "gathering" ||
            !pins.selectedResponses
        )
            throw new Error("Missing review");
        expect(initial.mappingSuggestions).toHaveLength(3);
        expect(initial.mappingSuggestions?.every((row) => !row.accepted)).toBe(
            true,
        );
        expect(initial.mappingSuggestions?.map((row) => row.content)).toContain(
            "Free &lt;b&gt;fares&lt;/b&gt;",
        );
        const accepted = { ...suggestion, content: "Old edit", accepted: true };
        expect(
            (await save(1, { mappingSuggestionReviews: [accepted] }))
                .statusCode,
        ).toBe(200);
        expect(
            (
                await save(2, {
                    linkedConversation: {
                        ...pins,
                        closeSourceOnPublish: false,
                    },
                })
            ).statusCode,
        ).toBe(200);
        expect((await get()).mappingSuggestions?.at(0)).toEqual(accepted);
        const reduced = {
            ...source,
            selectedResponses: pins.selectedResponses.slice(0, 2),
        };
        expect(
            (
                await save(3, {
                    linkedConversation: reduced,
                    mappingSuggestionReviews: [accepted],
                })
            ).statusCode,
        ).toBe(409);
        expect((await get()).revision).toBe(3);
        const changed = Dto.conversationDraft.parse(
            (await save(3, { linkedConversation: reduced })).json(),
        );
        expect(changed.mappingSuggestions).toHaveLength(2);
        expect(
            changed.mappingSuggestions?.some(
                (row) =>
                    row.accepted || row.suggestionId === accepted.suggestionId,
            ),
        ).toBe(false);
        const fresh = changed.mappingSuggestions?.at(0);
        if (!fresh) throw new Error("Missing replacement suggestion");
        expect(
            (
                await save(4, {
                    mappingSuggestionReviews: [
                        {
                            ...fresh,
                            content: "Run buses until midnight",
                            accepted: true,
                        },
                    ],
                })
            ).statusCode,
        ).toBe(200);
        const publish = () =>
            post({
                action: "publish",
                userId,
                payload: { draftId: draft.id, expectedRevision: 5 },
            });
        const root = schema.gatheringResponseTable;
        const hiddenSlug = reduced.selectedResponses[1].responseSlugId;
        await db
            .update(root)
            .set({ moderation: "hide" })
            .where(eq(root.slugId, hiddenSlug));
        expect((await publish()).statusCode).toBe(409);
        await db
            .update(root)
            .set({ moderation: null })
            .where(eq(root.slugId, hiddenSlug));
        const result = Dto.publishConversationDraftResponse.parse(
            (await publish()).json(),
        );
        if (!result.success) throw new Error("Mapping publication failed");
        const conversation = schema.conversationTable,
            opinion = schema.opinionTable,
            version = schema.opinionContentTable;
        const opinions = await db
            .select({ seed: opinion.isSeed, content: version.content })
            .from(conversation)
            .innerJoin(opinion, eq(opinion.conversationId, conversation.id))
            .innerJoin(version, eq(version.id, opinion.currentContentId))
            .where(eq(conversation.slugId, result.conversationSlugId))
            .orderBy(opinion.id);
        expect(opinions).toEqual([
            { seed: true, content: "Run buses until midnight" },
            { seed: true, content: "Manual" },
        ]);
        const [credit] = await db
            .select({
                title: schema.conversationLinkTable.sourceTitleAtPublish,
                closed: conversation.isClosed,
            })
            .from(conversation)
            .innerJoin(
                schema.conversationLinkTable,
                eq(
                    schema.conversationLinkTable.sourceConversationId,
                    conversation.id,
                ),
            )
            .where(eq(conversation.slugId, sourceSlug));
        expect(credit).toEqual({ title: "Bus service", closed: true });
        expect((await publish()).json()).toEqual(result);
        expect((await save(5, { linkedConversation: null })).statusCode).toBe(
            404,
        );
    });

    it.each(["inherited", "everyone"] as const)(
        "captures the current Gathering at publication with %s visibility",
        async (visibility) => {
            const { userId, projectSlug } = await project();
            const conversation = schema.conversationTable;
            const field = schema.gatheringFieldTable;
            const response = schema.gatheringResponseTable;
            async function createSource(title: string) {
                const fieldId = randomUUID();
                const created = await conversationWrite.create({
                    userId,
                    displayLanguage: "en",
                    request: Dto.createNewConversationRequest.parse({
                        conversationType: "gathering",
                        conversationTitle: title,
                        multilingualSetting: {
                            dynamicTranslationEnabled: false,
                            additionalLanguageCodes: [],
                        },
                        participationMode: "guest",
                        isIndexed: false,
                        gathering: {
                            gatheringMode: "new",
                            responseVisibility: "facilitators",
                            responseFormat: [
                                {
                                    fieldId,
                                    label: "Idea",
                                    required: true,
                                    characterLimit: 100,
                                },
                            ],
                            seedGatheringResponses: [
                                [{ fieldId, value: title }],
                                ...(title === "B" && visibility === "inherited"
                                    ? Array.from({ length: 999 }, (_, i) => [
                                          { fieldId, value: `Seed ${i}` },
                                      ])
                                    : []),
                            ],
                        },
                    }),
                });
                if (!created.success)
                    throw new Error("Missing source Gathering");
                const [source] = await db
                    .select({
                        id: conversation.id,
                        slug: conversation.slugId,
                        fieldId: field.id,
                        configId: field.configId,
                    })
                    .from(conversation)
                    .innerJoin(
                        field,
                        eq(field.configId, conversation.gatheringConfigId),
                    )
                    .where(eq(conversation.slugId, created.conversationSlugId));
                return source;
            }
            const a = await createSource("A");
            const b = await createSource("B");
            const draft = Dto.conversationDraft.parse(
                (
                    await post({
                        action: "create",
                        userId,
                        payload: { projectSlug, conversationType: "gathering" },
                    })
                ).json(),
            );
            const link = (slug: string, revision: number) =>
                post({
                    action: "set-linked-conversation",
                    userId,
                    payload: {
                        draftId: draft.id,
                        expectedRevision: revision,
                        linkedConversation: {
                            sourceType: "gathering",
                            sourceConversationSlugId: slug,
                        },
                    },
                });
            const save = (
                fieldId: string,
                revision: number,
                sourceSlug?: string,
            ) =>
                post({
                    action: "save",
                    userId,
                    payload: {
                        draftId: draft.id,
                        expectedRevision: revision,
                        linkedConversation:
                            sourceSlug === undefined
                                ? undefined
                                : {
                                      sourceType: "gathering",
                                      sourceConversationSlugId: sourceSlug,
                                  },
                        content: {
                            conversationType: "gathering",
                            conversationTitle: "Follow-up",
                            gathering: {
                                gatheringMode: "amend",
                                responseVisibility:
                                    visibility === "inherited"
                                        ? undefined
                                        : visibility,
                                seedGatheringResponses: [
                                    [{ fieldId, value: "My seed" }],
                                ],
                            },
                        },
                    },
                });
            const publish = (revision: number) =>
                post({
                    action: "publish",
                    userId,
                    payload: { draftId: draft.id, expectedRevision: revision },
                });
            expect((await save(a.fieldId, 0, a.slug)).statusCode).toBe(200);
            expect((await save(b.fieldId, 0, b.slug)).statusCode).toBe(409);
            const switched = (await link(b.slug, 1)).json();
            expect(switched.content.gathering.seedGatheringResponses).toEqual([
                [{ fieldId: a.fieldId, value: "My seed" }],
            ]);
            expect(
                switched.content.gathering.responseVisibility,
            ).toBeUndefined();
            expect((await publish(2)).statusCode).toBe(400);
            expect((await save(b.fieldId, 2)).statusCode).toBe(200);
            const participant = await createUser();
            const late = await db.transaction((tx) =>
                insertGatheringResponse({
                    tx,
                    conversationId: b.id,
                    configId: b.configId,
                    owner: { isSeed: false, authorId: participant },
                    answers: [{ fieldId: b.fieldId, value: "Late answer" }],
                }),
            );
            const hidden = await db.transaction((tx) =>
                insertGatheringResponse({
                    tx,
                    conversationId: b.id,
                    configId: b.configId,
                    owner: { isSeed: true, authorId: null },
                    answers: [{ fieldId: b.fieldId, value: "Hidden seed" }],
                }),
            );
            await db
                .update(response)
                .set({ moderation: "hide" })
                .where(eq(response.id, hidden.response.id));
            const result = Dto.publishConversationDraftResponse.parse(
                (await publish(3)).json(),
            );
            if (!result.success)
                throw new Error("Gathering publication failed");
            const config = schema.gatheringConfigTable;
            const [target] = await db
                .select({
                    id: conversation.id,
                    visibility: config.responseVisibility,
                    mode: config.gatheringMode,
                })
                .from(conversation)
                .innerJoin(
                    config,
                    eq(config.id, conversation.gatheringConfigId),
                )
                .where(eq(conversation.slugId, result.conversationSlugId));
            expect(target).toMatchObject({
                mode: "amend",
                visibility:
                    visibility === "inherited" ? "facilitators" : "everyone",
            });
            const answer = schema.gatheringAnswerTable;
            const copies = await db
                .select({
                    author: response.authorId,
                    seed: response.isSeed,
                    source: response.sourceConversationId,
                    version: response.sourceResponseContentId,
                    value: answer.value,
                    field: answer.fieldId,
                })
                .from(response)
                .innerJoin(
                    answer,
                    eq(answer.contentId, response.currentContentId),
                )
                .where(eq(response.conversationId, target.id))
                .orderBy(response.id);
            const otherSeeds = visibility === "inherited" ? 999 : 0;
            expect(copies).toHaveLength(3 + otherSeeds);
            expect(
                copies.slice(1, 1 + otherSeeds).map((copy) => copy.value),
            ).toEqual(
                Array.from({ length: otherSeeds }, (_, i) => `Seed ${i}`),
            );
            expect([copies[0], ...copies.slice(-2)]).toMatchObject([
                { seed: true, author: null, source: b.id, value: "B" },
                {
                    seed: false,
                    author: participant,
                    source: b.id,
                    version: late.content.id,
                    value: "Late answer",
                },
                {
                    seed: true,
                    author: null,
                    source: null,
                    version: null,
                    value: "My seed",
                },
            ]);
            expect(copies[0].field).not.toBe(b.fieldId);
            const isClosed = async (id: number) =>
                (
                    await db
                        .select({ closed: conversation.isClosed })
                        .from(conversation)
                        .where(eq(conversation.id, id))
                )[0].closed;
            expect(await isClosed(a.id)).toBe(false);
            expect(await isClosed(b.id)).toBe(true);
            await openConversation({
                db,
                conversationSlugId: b.slug,
                valkey: undefined,
            });
            expect((await publish(3)).json()).toEqual(result);
            expect(await isClosed(b.id)).toBe(false);
            const fromAmendment = await duplicate({
                userId,
                projectSlug,
                conversationSlugId: result.conversationSlugId,
            });
            if (visibility === "inherited") {
                expect(fromAmendment.statusCode).toBe(400); // Over the manual Gathering seed limit; never silently truncate.
            } else {
                const fresh = Dto.conversationDraft.parse(fromAmendment.json());
                if (
                    fresh.content.conversationType !== "gathering" ||
                    fresh.content.gathering?.gatheringMode !== "new"
                )
                    throw new Error("Expected a fresh Gathering");
                const form = fresh.content.gathering;
                const newField = form.responseFormat?.at(0)?.fieldId;
                expect(newField).toBeDefined();
                expect(newField).not.toBe(copies[0].field);
                expect(form.allowNewResponses).toBe(true);
                expect(form.seedGatheringResponses).toEqual(
                    ["B", "My seed"].map((value) => [
                        { fieldId: newField, value },
                    ]),
                );
                expect(fresh.linkedConversation).toBeUndefined();
            }
        },
    );

    it.each([
        { sourceType: "gathering", method: "qv", close: true },
        { sourceType: "polis", method: "bws", close: true },
        { sourceType: "polis", method: "pairwise", close: false },
        { sourceType: "gathering", method: "bws", close: false },
    ] as const)(
        "publishes $sourceType into $method once, with source closure $close",
        async ({ sourceType, method, close }) => {
            const { userId, projectSlug } = await project();
            const fieldId = randomUUID();
            const created = await conversationWrite.create({
                userId,
                displayLanguage: "en",
                request: Dto.createNewConversationRequest.parse({
                    conversationTitle: "Source title",
                    isIndexed: false,
                    participationMode: "guest",
                    multilingualSetting: {
                        dynamicTranslationEnabled: false,
                        additionalLanguageCodes: [],
                    },
                    ...(sourceType === "polis"
                        ? {
                              conversationType: "polis",
                              seedOpinionList: ["Original"],
                          }
                        : {
                              conversationType: "gathering",
                              seedOpinionList: [],
                              gathering: {
                                  gatheringMode: "new",
                                  responseVisibility: "facilitators",
                                  responseFormat: [
                                      {
                                          fieldId,
                                          label: "Idea",
                                          required: true,
                                          characterLimit: 100,
                                      },
                                  ],
                                  seedGatheringResponses: [
                                      [{ fieldId, value: "Original" }],
                                  ],
                              },
                          }),
                }),
            });
            if (!created.success) throw new Error("Missing source fixture");
            const sourceSlug = created.conversationSlugId;
            const [source] = await db
                .select({ id: schema.conversationTable.id })
                .from(schema.conversationTable)
                .where(eq(schema.conversationTable.slugId, sourceSlug));
            const draft = Dto.conversationDraft.parse(
                (
                    await post({
                        action: "create",
                        userId,
                        payload: {
                            projectSlug,
                            conversationType: "prioritizing",
                        },
                    })
                ).json(),
            );
            const opinions =
                sourceType === "polis"
                    ? Dto.listLinkedMappingOpinionsResponse.parse(
                          (
                              await post({
                                  action: "list-linked-mapping-opinions",
                                  userId,
                                  payload: {
                                      draftId: draft.id,
                                      sourceConversationSlugId: sourceSlug,
                                  },
                              })
                          ).json(),
                      ).opinions
                    : [];
            const linked = Dto.conversationDraft.parse(
                (
                    await post({
                        action: "set-linked-conversation",
                        userId,
                        payload: {
                            draftId: draft.id,
                            expectedRevision: 0,
                            linkedConversation: {
                                sourceConversationSlugId: sourceSlug,
                                sourceType,
                                closeSourceOnPublish: close,
                                ...(sourceType === "polis" && {
                                    selectedOpinions: opinions.map(
                                        ({ opinionSlugId, sourceVersion }) => ({
                                            opinionSlugId,
                                            sourceVersion,
                                        }),
                                    ),
                                }),
                            },
                        },
                    })
                ).json(),
            );
            const item = linked.linkedPrioritizingItems?.at(0);
            if (!item) throw new Error("Missing linked document");
            const adapted = method === "bws";
            const manual =
                method === "qv"
                    ? Array.from(
                          { length: 150 },
                          (_, index) => `Manual ${String(index + 1)}`,
                      )
                    : ["Manual"];
            const saved = Dto.conversationDraft.parse(
                (
                    await post({
                        action: "save",
                        userId,
                        payload: {
                            draftId: draft.id,
                            expectedRevision: 1,
                            linkedPrioritizingItemEdits: adapted
                                ? [
                                      {
                                          sourceVersion: item.sourceVersion,
                                          content: "Adapted",
                                      },
                                  ]
                                : [],
                            content: {
                                conversationType: "prioritizing",
                                conversationTitle: "Follow-up",
                                ...(method === "qv"
                                    ? {
                                          prioritizationType: "qv",
                                          seedStatements: manual.map(
                                              (content) => ({ content }),
                                          ),
                                      }
                                    : {
                                          prioritizationType: "comparisons",
                                          comparisonMethod: method,
                                          seedOpinionList: manual,
                                      }),
                            },
                        },
                    })
                ).json(),
            );
            const publish = () =>
                post({
                    action: "publish",
                    userId,
                    payload: {
                        draftId: draft.id,
                        expectedRevision: saved.revision,
                    },
                });
            if (sourceType === "gathering") {
                await db
                    .update(schema.gatheringResponseTable)
                    .set({ moderation: "hide" })
                    .where(
                        eq(
                            schema.gatheringResponseTable.conversationId,
                            source.id,
                        ),
                    );
                expect((await publish()).statusCode).toBe(409);
                expect(
                    await db.$count(
                        schema.conversationLinkTable,
                        eq(
                            schema.conversationLinkTable.sourceConversationId,
                            source.id,
                        ),
                    ),
                ).toBe(0);
                await db
                    .update(schema.gatheringResponseTable)
                    .set({ moderation: null })
                    .where(
                        eq(
                            schema.gatheringResponseTable.conversationId,
                            source.id,
                        ),
                    );
            }
            if (sourceType === "polis") {
                const version = schema.opinionContentTable;
                const [before] = await db
                    .select()
                    .from(version)
                    .where(eq(version.publicId, item.sourceVersion));
                const [after] = await db
                    .insert(version)
                    .values({
                        opinionId: before.opinionId,
                        conversationContentId: before.conversationContentId,
                        content: "New wording",
                    })
                    .returning({ id: version.id });
                const root = schema.opinionTable;
                const useVersion = (id: number) =>
                    db
                        .update(root)
                        .set({ currentContentId: id })
                        .where(eq(root.id, before.opinionId));
                await useVersion(after.id);
                expect((await publish()).statusCode).toBe(409);
                await useVersion(before.id);
            }
            if (method === "qv") {
                // Fail the final draft write, after the target, origins and source close were written.
                const before = await db.$count(schema.conversationTable);
                await client`ALTER TABLE conversation_draft ADD CONSTRAINT test_publication_failure CHECK (published_at IS NULL) NOT VALID`;
                try {
                    expect((await publish()).statusCode).toBe(500);
                    expect(await db.$count(schema.conversationTable)).toBe(
                        before,
                    );
                    expect(
                        await db.$count(
                            schema.conversationLinkTable,
                            eq(
                                schema.conversationLinkTable
                                    .sourceConversationId,
                                source.id,
                            ),
                        ),
                    ).toBe(0);
                    expect(
                        (
                            await db
                                .select({
                                    closed: schema.conversationTable.isClosed,
                                })
                                .from(schema.conversationTable)
                                .where(
                                    eq(schema.conversationTable.id, source.id),
                                )
                        ).at(0)?.closed,
                    ).toBe(false);
                } finally {
                    await client`ALTER TABLE conversation_draft DROP CONSTRAINT test_publication_failure`;
                }
            }
            const [first, second] = await Promise.all([publish(), publish()]);
            const published = Dto.publishConversationDraftResponse.parse(
                first.json(),
            );
            expect(second.json()).toEqual(published);
            if (!published.success) throw new Error("Publication failed");
            const link = schema.conversationLinkTable;
            const [stored] = await db
                .select()
                .from(link)
                .where(eq(link.sourceConversationId, source.id));
            expect(stored).toMatchObject({
                sourceTypeAtPublish: sourceType,
                sourceTitleAtPublish: "Source title",
            });
            const root = schema.rankingItemTable,
                version = schema.rankingItemContentTable,
                origin = schema.rankingItemOriginTable;
            const items = await db
                .select({
                    content: version.content,
                    kind: version.originKind,
                    responseVersion:
                        schema.gatheringResponseContentTable.publicId,
                    opinionVersion: schema.opinionContentTable.publicId,
                })
                .from(root)
                .innerJoin(version, eq(version.id, root.currentContentId))
                .leftJoin(origin, eq(origin.rankingItemId, root.id))
                .leftJoin(
                    schema.gatheringResponseContentTable,
                    eq(
                        schema.gatheringResponseContentTable.id,
                        origin.gatheringResponseContentId,
                    ),
                )
                .leftJoin(
                    schema.opinionContentTable,
                    eq(schema.opinionContentTable.id, origin.opinionContentId),
                )
                .where(eq(root.conversationId, stored.targetConversationId))
                .orderBy(root.id);
            expect(items).toEqual([
                {
                    content: adapted ? "Adapted" : item.content,
                    kind: adapted ? "adaptation" : "copy",
                    responseVersion:
                        sourceType === "gathering" ? item.sourceVersion : null,
                    opinionVersion:
                        sourceType === "polis" ? item.sourceVersion : null,
                },
                ...manual.map((content) => ({
                    content,
                    kind: null,
                    responseVersion: null,
                    opinionVersion: null,
                })),
            ]);
            const sourceState = async () =>
                (
                    await db
                        .select({
                            closed: schema.conversationTable.isClosed,
                            finalizedAt:
                                schema.conversationTable.closedFinalizedAt,
                            drained: schema.conversationTable.voteBufferDrained,
                        })
                        .from(schema.conversationTable)
                        .where(eq(schema.conversationTable.id, source.id))
                )[0];
            expect((await sourceState()).closed).toBe(close);
            if (close) {
                const state = await sourceState();
                if (sourceType === "gathering")
                    expect(state.finalizedAt).toBeInstanceOf(Date);
                else expect(state.drained).toBe(false);
                await openConversation({
                    db,
                    conversationSlugId: sourceSlug,
                    valkey: undefined,
                });
            }
            expect((await publish()).json()).toEqual(published);
            expect((await sourceState()).closed).toBe(false);
            const fresh = Dto.conversationDraft.parse(
                (
                    await duplicate({
                        userId,
                        projectSlug,
                        conversationSlugId: published.conversationSlugId,
                    })
                ).json(),
            );
            expect(fresh.linkedConversation).toBeUndefined();
            expect(fresh.linkedPrioritizingItems).toBeUndefined();
            expect(fresh.content).toMatchObject(
                method === "qv"
                    ? {
                          prioritizationType: "qv",
                          seedStatements: items.map(({ content }) => ({
                              content,
                          })),
                      }
                    : {
                          comparisonMethod: method,
                          seedOpinionList: items.map((row) => row.content),
                          allowParticipantStatements: false,
                      },
            );
            expect(fresh.content.languageSettingsSource).toBe(
                "project_inherited",
            );
            expect(fresh.content.multilingualSetting).toBeUndefined();
            const independent = Dto.publishConversationDraftResponse.parse(
                (
                    await post({
                        action: "publish",
                        userId,
                        payload: { draftId: fresh.id, expectedRevision: 0 },
                    })
                ).json(),
            );
            if (!independent.success)
                throw new Error("Duplicated draft did not publish");
            const [newTarget] = await db
                .select({ id: schema.conversationTable.id })
                .from(schema.conversationTable)
                .where(
                    eq(
                        schema.conversationTable.slugId,
                        independent.conversationSlugId,
                    ),
                );
            expect(
                await db.$count(
                    link,
                    eq(link.targetConversationId, newTarget.id),
                ),
            ).toBe(0);
            expect(
                await db
                    .select({ kind: version.originKind })
                    .from(root)
                    .innerJoin(version, eq(version.id, root.currentContentId))
                    .where(eq(root.conversationId, newTarget.id)),
            ).toEqual(items.map(() => ({ kind: null })));
            expect(
                await db.$count(link, eq(link.sourceConversationId, source.id)),
            ).toBe(1);
        },
    );

    it("reauthorizes the Mapping picker before serving another page or checking its cursor", async () => {
        const { userId, projectSlug, organizationId } = await project();
        const source = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "polis",
                conversationTitle: "Mapping source",
                seedOpinionList: ["First", "Second"],
                isIndexed: false,
                participationMode: "guest",
                multilingualSetting: {
                    dynamicTranslationEnabled: false,
                    additionalLanguageCodes: [],
                },
            }),
        });
        if (!source.success)
            throw new Error(
                `Mapping source publication failed: ${source.failure.reason}`,
            );
        const draft = async (
            owner: { userId: string; projectSlug: string },
            conversationType: "polis" | "prioritizing",
        ) =>
            Dto.conversationDraft.parse(
                (
                    await post({
                        action: "create",
                        userId: owner.userId,
                        payload: {
                            projectSlug: owner.projectSlug,
                            conversationType,
                        },
                    })
                ).json(),
            );
        const target = await draft({ userId, projectSlug }, "prioritizing");
        const manager = await createUser();
        const list = (draftId: string, userId: string, after?: object) =>
            post({
                action: "list-linked-mapping-opinions",
                userId,
                payload: {
                    draftId,
                    sourceConversationSlugId: source.conversationSlugId,
                    after,
                    limit: 1,
                },
            });
        await setOrganizationMembershipRole({
            db,
            userId: manager,
            organizationId,
            role: "manager",
        });
        const { next } = Dto.listLinkedMappingOpinionsResponse.parse(
            (await list(target.id, manager)).json(),
        );
        if (!next) throw new Error("Missing Mapping cursor");
        expect(next.candidateId).toBeNull();
        const last = Dto.listLinkedMappingOpinionsResponse.parse(
            (await list(target.id, manager, next)).json(),
        );
        expect(last.opinions).toHaveLength(1);
        expect(last.next).toBeUndefined();
        const stale = { ...next, candidateId: 1 };
        expect((await list(target.id, manager, stale)).statusCode).toBe(409);
        await setOrganizationMembershipRole({
            db,
            userId: manager,
            organizationId,
            role: "moderator",
        });
        expect((await list(target.id, manager, stale)).statusCode).toBe(404);
        const other = await project();
        expect(
            (await list((await draft(other, "prioritizing")).id, other.userId))
                .statusCode,
        ).toBe(404);
        expect(
            (
                await list(
                    (await draft({ userId, projectSlug }, "polis")).id,
                    userId,
                )
            ).statusCode,
        ).toBe(404);
    });

    it("lists only compatible published sources in the managed draft's project", async () => {
        const { userId, projectSlug } = await project();
        async function draft(
            conversationType: "prioritizing" | "polis" | "gathering",
        ) {
            return Dto.conversationDraft.parse(
                (
                    await post({
                        action: "create",
                        userId,
                        payload: { projectSlug, conversationType },
                    })
                ).json(),
            );
        }
        const target = await draft("prioritizing");
        const list = (draftId: string, beforeId?: number) =>
            post({
                action: "list-linked-conversations",
                userId,
                payload: { draftId, beforeId, limit: 1 },
            });
        expect((await list(target.id)).json()).toEqual({ conversations: [] });
        const common = {
            isIndexed: false,
            participationMode: "guest",
            multilingualSetting: {
                dynamicTranslationEnabled: false,
                additionalLanguageCodes: [],
            },
            seedOpinionList: [],
        };
        for (const content of [
            {
                conversationType: "gathering",
                conversationTitle: "Private responses",
                gathering: {
                    gatheringMode: "new",
                    responseVisibility: "facilitators",
                    responseFormat: [
                        {
                            fieldId: randomUUID(),
                            label: "Idea",
                            required: true,
                            characterLimit: 100,
                        },
                    ],
                },
            },
            { conversationType: "polis", conversationTitle: "Mapping" },
        ]) {
            const published = await conversationWrite.create({
                userId,
                displayLanguage: "en",
                request: Dto.createNewConversationRequest.parse({
                    ...common,
                    ...content,
                }),
            });
            if (!published.success)
                throw new Error(
                    `Source publication failed: ${published.failure.reason}`,
                );
            if (content.conversationType === "polis")
                await db
                    .update(schema.conversationTable)
                    .set({ isClosed: true })
                    .where(
                        eq(
                            schema.conversationTable.slugId,
                            published.conversationSlugId,
                        ),
                    );
        }
        const mappingPage = Dto.listLinkedConversationsResponse.parse(
            (await list(target.id)).json(),
        );
        expect(mappingPage.conversations).toMatchObject([
            { conversationType: "polis", isClosed: true },
        ]);
        expect(mappingPage.nextBeforeId).toBeDefined();
        const gatheringPage = (
            await list(target.id, mappingPage.nextBeforeId)
        ).json();
        expect(gatheringPage.nextBeforeId).toBeUndefined();
        expect(gatheringPage.conversations).toHaveLength(1);
        expect(gatheringPage).toMatchObject({
            conversations: [
                {
                    conversationSlugId: expect.any(String),
                    conversationType: "gathering",
                    conversationTitle: "Private responses",
                    isClosed: false,
                },
            ],
        });
        for (const type of ["polis", "gathering"] as const)
            expect((await list((await draft(type)).id)).json()).toEqual(
                gatheringPage,
            );
        const other = await project();
        expect(
            (
                await post({
                    action: "list-linked-conversations",
                    userId: other.userId,
                    payload: { draftId: target.id },
                })
            ).statusCode,
        ).toBe(404);
        const otherDraft = Dto.conversationDraft.parse(
            (
                await post({
                    action: "create",
                    userId: other.userId,
                    payload: {
                        projectSlug: other.projectSlug,
                        conversationType: "prioritizing",
                    },
                })
            ).json(),
        );
        expect(
            (
                await post({
                    action: "list-linked-conversations",
                    userId: other.userId,
                    payload: { draftId: otherDraft.id },
                })
            ).json(),
        ).toEqual({ conversations: [] });
    });

    it("pages eligible private Gathering responses with exact versions only for a compatible managed draft", async () => {
        const { userId, projectSlug, organizationId } = await project();
        const other = await project();
        const fieldId = randomUUID();
        const detailFieldId = randomUUID();
        const responseFormat = [
            { fieldId, label: "Idea", required: true, characterLimit: 100 },
            {
                fieldId: detailFieldId,
                label: "Details",
                required: false,
                characterLimit: 100,
            },
        ];
        const source = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationTitle: "Private source",
                conversationType: "gathering",
                isIndexed: false,
                participationMode: "guest",
                multilingualSetting: {
                    dynamicTranslationEnabled: false,
                    additionalLanguageCodes: [],
                },
                gathering: {
                    gatheringMode: "new",
                    responseVisibility: "facilitators",
                    responseFormat,
                    seedGatheringResponses: ["First", "Second", "Hidden"].map(
                        (value) => [
                            {
                                fieldId: detailFieldId,
                                value: `${value} details`,
                            },
                            { fieldId, value },
                        ],
                    ),
                },
            }),
        });
        if (!source.success) throw new Error("Missing Gathering source");
        const versions = await db
            .select({
                responseSlugId: schema.gatheringResponseTable.slugId,
                sourceVersion: schema.gatheringResponseContentTable.publicId,
                value: schema.gatheringAnswerTable.value,
                fieldId: schema.gatheringAnswerTable.fieldId,
            })
            .from(schema.gatheringResponseTable)
            .innerJoin(
                schema.conversationTable,
                eq(
                    schema.conversationTable.id,
                    schema.gatheringResponseTable.conversationId,
                ),
            )
            .innerJoin(
                schema.gatheringResponseContentTable,
                eq(
                    schema.gatheringResponseContentTable.id,
                    schema.gatheringResponseTable.currentContentId,
                ),
            )
            .innerJoin(
                schema.gatheringAnswerTable,
                eq(
                    schema.gatheringAnswerTable.contentId,
                    schema.gatheringResponseContentTable.id,
                ),
            )
            .where(
                eq(schema.conversationTable.slugId, source.conversationSlugId),
            );
        const hidden = versions.find((v) => v.value === "Hidden");
        if (!hidden) throw new Error("Missing response to moderate");
        await db
            .update(schema.gatheringResponseTable)
            .set({ moderation: "hide" })
            .where(
                eq(schema.gatheringResponseTable.slugId, hidden.responseSlugId),
            );
        const create = async (
            owner: { userId: string; projectSlug: string },
            conversationType: "polis" | "gathering" | "prioritizing",
        ) =>
            Dto.conversationDraft.parse(
                (
                    await post({
                        action: "create",
                        userId: owner.userId,
                        payload: {
                            projectSlug: owner.projectSlug,
                            conversationType,
                        },
                    })
                ).json(),
            );
        const target = await create({ userId, projectSlug }, "prioritizing");
        const list = (draftId: string, viewer: string, beforeId?: number) =>
            post({
                action: "list-linked-gathering-responses",
                userId: viewer,
                payload: {
                    draftId,
                    sourceConversationSlugId: source.conversationSlugId,
                    limit: 1,
                    beforeId,
                },
            });
        const first = Dto.listLinkedGatheringResponsesResponse.parse(
            (await list(target.id, userId)).json(),
        );
        expect(first.responseFormat.map((field) => field.label)).toEqual([
            "Idea",
            "Details",
        ]);
        expect(first.nextBeforeId).toBeDefined();
        const last = Dto.listLinkedGatheringResponsesResponse.parse(
            (await list(target.id, userId, first.nextBeforeId)).json(),
        );
        expect(last.nextBeforeId).toBeUndefined();
        expect([...first.responses, ...last.responses]).toEqual(
            ["Second", "First"].map((value) => {
                const row = versions.find((version) => version.value === value);
                const detail = versions.find(
                    (version) => version.value === `${value} details`,
                );
                if (!row || !detail)
                    throw new Error("Missing published response");
                return {
                    responseSlugId: row.responseSlugId,
                    sourceVersion: row.sourceVersion,
                    answers: [
                        { fieldId: row.fieldId, value },
                        { fieldId: detail.fieldId, value: detail.value },
                    ],
                };
            }),
        );
        expect((await list(target.id, userId, 2_147_483_648)).statusCode).toBe(
            400,
        );
        const manager = await createUser();
        await setOrganizationMembershipRole({
            db,
            userId: manager,
            organizationId,
            role: "manager",
        });
        expect((await list(target.id, manager)).json()).toEqual(first);
        await setOrganizationMembershipRole({
            db,
            userId: manager,
            organizationId,
            role: "moderator",
        });
        expect(
            (await list(target.id, manager, first.nextBeforeId)).statusCode,
        ).toBe(404);
        expect((await list(target.id, other.userId)).statusCode).toBe(404);
        expect(
            (await list((await create(other, "polis")).id, other.userId))
                .statusCode,
        ).toBe(404);
        expect(
            (
                await list(
                    (await create({ userId, projectSlug }, "gathering")).id,
                    userId,
                )
            ).statusCode,
        ).toBe(404);
        await post({
            action: "discard",
            userId,
            payload: { draftId: target.id, expectedRevision: target.revision },
        });
        expect((await list(target.id, userId)).statusCode).toBe(404);
    });

    it("shares saved setup only with current facilitators and does not create live activity", async () => {
        const { userId, projectSlug, projectId, organizationId } =
            await project();
        const collaborator = await createUser();
        const payload = { projectSlug, conversationType: "prioritizing" };
        const unauthorized = await server.inject({
            method: "POST",
            url: "/api/v1/conversation/draft/save",
            headers: { "content-type": "application/json" },
            payload: "{ invalid JSON",
        });
        expect(unauthorized.statusCode).toBe(401);
        expect(unauthorized.headers["cache-control"]).toBe("no-store");
        expect((await post({ action: "create", payload })).statusCode).toBe(
            401,
        );
        const created = await post({ action: "create", userId, payload });
        expect(created.statusCode).toBe(200);
        expect(created.headers["cache-control"]).toBe("no-store");
        const draft = Dto.conversationDraft.parse(created.json());
        const lookup = { draftId: draft.id };
        const savePayload = {
            ...lookup,
            expectedRevision: draft.revision,
            content: {
                conversationType: "prioritizing",
                prioritizationType: "qv",
                conversationTitle: "Incomplete QV",
                conversationBody: "<p>Draft <script>alert(1)</script>body</p>",
                seedStatements: [{ content: "" }],
            },
        };
        const saved = await post({
            action: "save",
            userId,
            payload: savePayload,
        });
        expect(saved.statusCode).toBe(200);
        const updated = Dto.conversationDraft.parse(saved.json());
        expect(updated.content.conversationBody).toBe("<p>Draft body</p>");
        const incorrectOverride = await post({
            action: "save",
            userId,
            payload: {
                ...savePayload,
                expectedRevision: updated.revision,
                content: { ...savePayload.content, participationMode: "guest" },
            },
        });
        expect(incorrectOverride.statusCode).toBe(400);
        expect(
            (await post({ action: "save", userId, payload: savePayload }))
                .statusCode,
        ).toBe(409);

        await setOrganizationMembershipRole({
            db,
            userId: collaborator,
            organizationId,
            role: "manager",
        });
        const reopened = await post({
            action: "get",
            userId: collaborator,
            payload: lookup,
        });
        expect(reopened.statusCode).toBe(200);
        expect(reopened.json()).toEqual(saved.json());
        await setOrganizationMembershipRole({
            db,
            userId: collaborator,
            organizationId,
            role: "moderator",
        });
        expect(
            (
                await post({
                    action: "get",
                    userId: collaborator,
                    payload: lookup,
                })
            ).statusCode,
        ).toBe(404);

        const mutation = { ...lookup, expectedRevision: updated.revision };
        const invalid = await post({
            action: "publish",
            userId,
            payload: mutation,
        });
        expect(invalid.json()).toMatchObject({
            success: false,
            failure: { target: "draft" },
        });
        expect(
            await db
                .select({ count: count() })
                .from(schema.conversationTable)
                .where(eq(schema.conversationTable.projectId, projectId)),
        ).toEqual([{ count: 0 }]);
        expect(
            (await post({ action: "discard", userId, payload: mutation }))
                .statusCode,
        ).toBe(200);
        expect(
            (await post({ action: "get", userId, payload: lookup })).statusCode,
        ).toBe(404);
        expect(
            (
                await post({ action: "list", userId, payload: { projectSlug } })
            ).json(),
        ).toEqual({ drafts: [] });
    });

    it("publishes a saved revision once, including its seeds, into a personal default project", async () => {
        const { userId, projectSlug, projectId, organizationId } =
            await project();
        const collaborator = await createUser();
        await setOrganizationMembershipRole({
            db,
            organizationId,
            userId: collaborator,
            role: "manager",
        });
        const created = await post({
            action: "create",
            userId,
            payload: { projectSlug, conversationType: "polis" },
        });
        const draft = Dto.conversationDraft.parse(created.json());
        const saved = await post({
            action: "save",
            userId,
            payload: {
                draftId: draft.id,
                expectedRevision: draft.revision,
                content: {
                    conversationType: "polis",
                    conversationTitle: "A new Mapping activity",
                    seedOpinionList: ["<p>First seed opinion</p>"],
                },
            },
        });
        const updated = Dto.conversationDraft.parse(saved.json());
        await db
            .update(schema.projectTable)
            .set({ participationMode: "email_verification" })
            .where(eq(schema.projectTable.id, projectId));
        broadcast.mockClear();
        const publishRequest = {
            action: "publish" as const,
            userId,
            payload: {
                draftId: updated.id,
                expectedRevision: updated.revision,
            },
        };
        const responses = await Promise.all([
            post({ ...publishRequest, userId: collaborator }),
            post(publishRequest),
        ]);
        expect(responses.map((response) => response.statusCode)).toEqual([
            200, 200,
        ]);
        const [published, replay] = responses.map((response) =>
            Dto.publishConversationDraftResponse.parse(response.json()),
        );
        expect(published).toMatchObject({ success: true });
        expect(replay).toEqual(published);
        expect(broadcast).toHaveBeenCalledTimes(1);

        const rows = await db
            .select({
                id: schema.conversationTable.id,
                slug: schema.conversationTable.slugId,
                title: schema.conversationContentTable.title,
                participationMode: schema.conversationTable.participationMode,
                settingsSource:
                    schema.conversationTable.participationModeSettingsSource,
            })
            .from(schema.conversationTable)
            .innerJoin(
                schema.conversationContentTable,
                eq(
                    schema.conversationContentTable.id,
                    schema.conversationTable.currentContentId,
                ),
            )
            .where(eq(schema.conversationTable.projectId, projectId));
        expect(rows).toHaveLength(1);
        const [conversation] = rows;
        expect(conversation).toMatchObject({
            title: "A new Mapping activity",
            participationMode: "email_verification",
            settingsSource: "project_inherited",
        });
        expect(published).toEqual({
            success: true,
            conversationSlugId: conversation.slug,
        });
        expect(
            await db
                .select({ count: count() })
                .from(schema.opinionTable)
                .where(eq(schema.opinionTable.conversationId, conversation.id)),
        ).toEqual([{ count: 1 }]);
        expect(
            (
                await post({ action: "list", userId, payload: { projectSlug } })
            ).json(),
        ).toEqual({ drafts: [] });
    });

    it("reopens a QV draft and publishes the same sanitized document", async () => {
        const { userId, projectSlug, projectId } = await project();
        const created = await post({
            action: "create",
            userId,
            payload: { projectSlug, conversationType: "prioritizing" },
        });
        const draft = Dto.conversationDraft.parse(created.json());
        const html = "<div><strong>First</strong></div><p><em>Second</em></p>";
        const saved = await post({
            action: "save",
            userId,
            payload: {
                draftId: draft.id,
                expectedRevision: draft.revision,
                content: {
                    conversationType: "prioritizing",
                    prioritizationType: "qv",
                    creditPricing: "quadratic",
                    conversationTitle: "Priorities",
                    seedStatements: [
                        { content: `${html}<script>ignored</script>` },
                    ],
                },
            },
        });
        expect(saved.statusCode).toBe(200);
        expect(saved.json().content.seedStatements).toEqual([
            { content: html },
        ]);
        const updated = Dto.conversationDraft.parse(saved.json());
        const legacy = {
            ...updated.content,
            seedStatements: [
                { title: "First", description: "<p><em>Second</em></p>" },
            ],
        };
        expect(
            (
                await post({
                    action: "save",
                    userId,
                    payload: {
                        draftId: draft.id,
                        expectedRevision: updated.revision,
                        content: legacy,
                    },
                })
            ).statusCode,
        ).toBe(400);
        // A draft already stored by the previous release remains publishable.
        await db
            .update(schema.conversationDraftTable)
            .set({ content: legacy })
            .where(eq(schema.conversationDraftTable.id, draft.id));
        const reopened = await post({
            action: "get",
            userId,
            payload: { draftId: draft.id },
        });
        expect(reopened.json()).toEqual(saved.json());
        const published = await post({
            action: "publish",
            userId,
            payload: {
                draftId: draft.id,
                expectedRevision: Dto.conversationDraft.parse(saved.json())
                    .revision,
            },
        });
        expect(published.json()).toMatchObject({ success: true });
        expect(
            await db
                .select({
                    html: schema.rankingItemContentTable.content,
                    text: schema.rankingItemContentTable.contentPlainText,
                    body: schema.rankingItemContentTable.body,
                })
                .from(schema.rankingItemContentTable)
                .innerJoin(
                    schema.rankingItemTable,
                    eq(
                        schema.rankingItemTable.currentContentId,
                        schema.rankingItemContentTable.id,
                    ),
                )
                .innerJoin(
                    schema.conversationTable,
                    eq(
                        schema.conversationTable.id,
                        schema.rankingItemTable.conversationId,
                    ),
                )
                .where(eq(schema.conversationTable.projectId, projectId)),
        ).toEqual([{ html, text: "First\n\nSecond", body: null }]);
    });

    it.each(["pairwise", "bws", "qv"] as const)(
        "publishes every item from an 80-item %s draft",
        async (method) => {
            const { userId, projectSlug, projectId } = await project();
            const created = await post({
                action: "create",
                userId,
                payload: { projectSlug, conversationType: "prioritizing" },
            });
            const draft = Dto.conversationDraft.parse(created.json());
            const documents = Array.from(
                { length: 80 },
                (_, index) => `<p>Proposal ${index + 1}</p>`,
            );
            const saved = await post({
                action: "save",
                userId,
                payload: {
                    draftId: draft.id,
                    expectedRevision: draft.revision,
                    content: {
                        conversationTitle: "Priorities",
                        conversationType: "prioritizing",
                        ...(method === "qv"
                            ? {
                                  prioritizationType: "qv",
                                  creditPricing: "quadratic",
                                  seedStatements: documents.map((content) => ({
                                      content,
                                  })),
                              }
                            : {
                                  prioritizationType: "comparisons",
                                  comparisonMethod: method,
                                  seedOpinionList: documents,
                              }),
                    },
                },
            });
            expect(saved.statusCode).toBe(200);
            const published = await post({
                action: "publish",
                userId,
                payload: {
                    draftId: draft.id,
                    expectedRevision: Dto.conversationDraft.parse(saved.json())
                        .revision,
                },
            });
            expect(published.json()).toMatchObject({ success: true });
            const items = await db
                .select({ content: schema.rankingItemContentTable.content })
                .from(schema.rankingItemTable)
                .innerJoin(
                    schema.rankingItemContentTable,
                    eq(
                        schema.rankingItemContentTable.id,
                        schema.rankingItemTable.currentContentId,
                    ),
                )
                .innerJoin(
                    schema.conversationTable,
                    eq(
                        schema.conversationTable.id,
                        schema.rankingItemTable.conversationId,
                    ),
                )
                .where(eq(schema.conversationTable.projectId, projectId))
                .orderBy(
                    schema.rankingItemTable.position,
                    schema.rankingItemTable.id,
                );
            expect(items.map((item) => item.content)).toEqual(documents);
        },
    );

    it("reports the invalid QV item before resolving the publication target", async () => {
        const result = await conversationWrite.create({
            userId: randomUUID(),
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "prioritizing",
                prioritizationType: "qv",
                creditPricing: "quadratic",
                conversationTitle: "Priorities",
                isIndexed: true,
                participationMode: "guest",
                multilingualSetting: {
                    dynamicTranslationEnabled: false,
                    additionalLanguageCodes: [],
                },
                projectSlug: "missing-project",
                seedStatements: [
                    { content: "Valid proposal" },
                    { content: "<p><br></p>" },
                ],
            }),
        });
        expect(result).toMatchObject({
            success: false,
            failure: {
                target: "seed_opinion",
                index: 1,
                reason: "plain_text_empty",
            },
        });
    });

    it("still publishes a full legacy create request without creating a draft", async () => {
        const { userId, projectSlug } = await project();
        const result = await conversationWrite.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                conversationType: "polis",
                conversationTitle: "Legacy direct publish",
                isIndexed: true,
                participationMode: "guest",
                multilingualSetting: {
                    dynamicTranslationEnabled: false,
                    additionalLanguageCodes: [],
                },
                seedOpinionList: [],
            }),
        });
        expect(result).toMatchObject({
            success: true,
            conversationSlugId: expect.any(String),
        });
        expect(
            (
                await post({ action: "list", userId, payload: { projectSlug } })
            ).json(),
        ).toEqual({ drafts: [] });
    });

    it("resumes a Gathering draft after a project rename and publishes its configured format", async () => {
        const { userId, projectId, projectSlug } = await project();
        const created = await post({
            action: "create",
            userId,
            payload: { projectSlug, conversationType: "gathering" },
        });
        const draft = Dto.conversationDraft.parse(created.json());
        const newSlug = `${projectSlug}-renamed`;
        await db
            .update(schema.projectTable)
            .set({ slug: newSlug })
            .where(eq(schema.projectTable.id, projectId));
        const fieldId = randomUUID();
        const saved = await post({
            action: "save",
            userId,
            payload: {
                draftId: draft.id,
                expectedRevision: draft.revision,
                content: {
                    conversationType: "gathering",
                    conversationTitle: "Gather ideas",
                    gathering: {
                        gatheringMode: "new",
                        responseVisibility: "facilitators",
                        responseFormat: [
                            {
                                fieldId,
                                label: "Idea",
                                required: true,
                                characterLimit: 100,
                            },
                        ],
                        seedGatheringResponses: [
                            [{ fieldId, value: "Opening suggestion" }],
                        ],
                    },
                },
            },
        });
        const updated = Dto.conversationDraft.parse(saved.json());
        expect(updated.projectSlug).toBe(newSlug);
        const published = await post({
            action: "publish",
            userId,
            payload: { draftId: draft.id, expectedRevision: updated.revision },
        });
        expect(published.json()).toMatchObject({ success: true });
        expect(
            await db
                .select({
                    visibility: schema.gatheringConfigTable.responseVisibility,
                })
                .from(schema.conversationTable)
                .innerJoin(
                    schema.gatheringConfigTable,
                    eq(
                        schema.conversationTable.gatheringConfigId,
                        schema.gatheringConfigTable.id,
                    ),
                )
                .where(eq(schema.conversationTable.projectId, projectId)),
        ).toEqual([{ visibility: "facilitators" }]);
    });

    it("paginates stable draft summaries and omits discarded drafts", async () => {
        const { userId, projectSlug } = await project();
        const drafts = [];
        for (let index = 0; index < 3; index += 1) {
            const response = await post({
                action: "create",
                userId,
                payload: { projectSlug, conversationType: "gathering" },
            });
            const draft = Dto.conversationDraft.parse(response.json());
            // Tie all timestamps so the cursor must also order by draft ID.
            await db
                .update(schema.conversationDraftTable)
                .set({ createdAt: new Date("2026-01-01T00:00:00.000Z") })
                .where(eq(schema.conversationDraftTable.id, draft.id));
            drafts.push(draft);
        }
        const [discarded, ...remaining] = drafts;
        expect(
            (
                await post({
                    action: "discard",
                    userId,
                    payload: {
                        draftId: discarded.id,
                        expectedRevision: discarded.revision,
                    },
                })
            ).statusCode,
        ).toBe(200);
        const first = Dto.listConversationDraftsResponse.parse(
            (
                await post({
                    action: "list",
                    userId,
                    payload: { projectSlug, limit: 1 },
                })
            ).json(),
        );
        expect(first.drafts).toHaveLength(1);
        expect(first.nextCursor).toBeDefined();
        const second = Dto.listConversationDraftsResponse.parse(
            (
                await post({
                    action: "list",
                    userId,
                    payload: {
                        projectSlug,
                        limit: 1,
                        before: first.nextCursor,
                    },
                })
            ).json(),
        );
        expect(second.drafts).toHaveLength(1);
        expect(second.nextCursor).toBeUndefined();
        expect(
            [...first.drafts, ...second.drafts].map(({ id }) => id).sort(),
        ).toEqual(remaining.map(({ id }) => id).sort());
    });
});
