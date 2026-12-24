import { randomUUID } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { eq } from "drizzle-orm";
import { pushTestSchema } from "./pushTestSchema.js";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import Fastify from "fastify";
import {
    serializerCompiler,
    validatorCompiler,
} from "fastify-type-provider-zod";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { conversationRoutes } from "../src/controller/conversation.js";
import { createImportRecord } from "../src/service/conversationImport/database.js";
import { createConversationImportService } from "../src/service/conversationImport/request.js";
import { createConversationWriteService } from "../src/service/conversationWrite.js";
import {
    readPublishedComparisonSetup,
    readPublishedGatheringSetup,
    readPublishedMappingSetup,
    readPublishedQvSetup,
} from "../src/service/managementLinks.js";
import { readPublishedActivitySurvey } from "../src/service/publishedActivitySurvey.js";
import { openConversation } from "../src/service/post.js";
import {
    getOrCreatePersonalOrganization,
    resolveConversationCreateTarget,
    setOrganizationMembershipRole,
} from "../src/service/projectAccess.js";
import { getPublishedParticipationSettings } from "../src/service/publishedParticipationSettings.js";
import { RealtimeSSEManager } from "../src/service/realtimeSSE.js";
import * as schema from "../src/shared-backend/schema.js";
import { Dto } from "../src/shared/types/dto.js";
import { createTestPostgres } from "./testPostgres.js";
import { createVoteBufferMock } from "./fixtures/voteBuffer.js";

describe("published activity save", () => {
    const pg = createTestPostgres();
    const server = Fastify();
    let db: PostgresJsDatabase;
    let writes: ReturnType<typeof createConversationWriteService>;
    const userId = randomUUID();
    const other = randomUUID();
    const enqueueTranslationWork = vi
        .fn<(ids: number[]) => Promise<void>>()
        .mockResolvedValue(undefined);
    const path = "/api/v1/conversation/management/activity";

    beforeAll(async () => {
        const { client, connection } = await pg.start({
            onnotice: () => undefined,
        });
        db = drizzle({ client });
        const pool = new Pool(connection);
        try {
            await pushTestSchema(drizzlePg({ client: pool }));
        } finally {
            await pool.end();
        }
        await db.insert(schema.userTable).values([
            { id: userId, username: "editor" },
            { id: other, username: "other" },
        ]);
        const { projectId } = await resolveConversationCreateTarget({
            db,
            userId,
            postAsOrganizationSlug: undefined,
            autoProvisionedDefaultLanguage: "en",
        });
        await db.update(schema.projectTable)
            .set({ dynamicTranslationEnabled: true })
            .where(eq(schema.projectTable.id, projectId));
        await db.insert(schema.projectTranslationTargetLanguageTable)
            .values({ projectId, languageCode: "fr" });
        const voteBuffer = createVoteBufferMock();
        writes = createConversationWriteService({
            db,
            googleCloudCredentials: undefined,
            valkeyRef: { current: undefined },
            realtimeSSEManager: new RealtimeSSEManager(),
            voteBuffer,
            assertComparisonGitHubAllowed: vi.fn(),
            enqueueTranslationWork,
        });
        server.setValidatorCompiler(validatorCompiler);
        server.setSerializerCompiler(serializerCompiler);
        server.register(conversationRoutes, {
            db,
            prefix: "/api/v1/conversation",
            auth: {
                requireAuthenticatedUserId(request) {
                    const id = request.headers["x-test-user"];
                    if (typeof id !== "string") throw httpErrors.unauthorized();
                    return Promise.resolve(id);
                },
                requireRegisteredDevice: vi.fn(),
            },
            refuseUnreviewedDeletion: vi.fn(),
            conversationWriteService: writes,
            baseImageServiceUrl: "https://images.example.com",
            mediaOrigin: "https://api.example.com",
            queueValkeyRef: { current: undefined },
            voteBuffer,
        });
        await server.ready();
    }, 120_000);
    afterAll(async () => {
        await server.close();
        await pg.stop();
    });

    it("rolls back a new listed project when another import is active", async () => {
        const author = randomUUID();
        await db.insert(schema.userTable).values({ id: author, username: "importer" });
        await createImportRecord({ db, userId: author });
        const submit = createConversationImportService({
            db,
            access: { isOrgOnly: false, allowedOrgs: "", allowedUsers: "" },
            importBuffer: { addImport: vi.fn(), shutdown: vi.fn() },
            realtimeSSEManager: new RealtimeSSEManager(),
        });
        await expect(submit({
            userId: author,
            displayLanguage: "en",
            didWrite: "did:test:import",
            input: {
                polisUrl: "https://pol.is/123",
                createListedPersonalProject: true,
                participationMode: "guest",
                isIndexed: true,
                aiLabelingEnabled: true,
                preferredOpinionGroupCount: null,
            },
        })).rejects.toMatchObject({ statusCode: 409 });
        expect(await db.select().from(schema.organizationTable)
            .where(eq(schema.organizationTable.autoProvisionedForUserId, author))).toHaveLength(0);
    });

    it("publishes into a new listed personal project without relisting the signup project", async () => {
        const author = randomUUID();
        await db.insert(schema.userTable).values({ id: author, username: "personal" });
        const existing = await resolveConversationCreateTarget({
            db, userId: author, postAsOrganizationSlug: undefined, autoProvisionedDefaultLanguage: "en",
        });
        const response = await server.inject({
            method: "POST",
            url: "/api/v1/conversation/create",
            headers: { "x-test-user": author },
            payload: {
                conversationType: "polis",
                conversationTitle: "Public consultation",
                seedOpinionList: [],
                participationMode: "guest",
                isIndexed: true,
                createListedPersonalProject: true,
            },
        });
        const result = Dto.createNewConversationResponse.parse(response.json());
        if (!result.success) throw new Error("Publication failed");
        const projects = await db.select({
            id: schema.projectTable.id,
            visibility: schema.projectTable.directoryVisibility,
        }).from(schema.projectTable)
            .where(eq(schema.projectTable.autoProvisionedForOrganizationId, existing.organizationId));
        const [published] = await db.select({
            projectId: schema.conversationTable.projectId,
            isIndexed: schema.conversationTable.isIndexed,
        }).from(schema.conversationTable)
            .where(eq(schema.conversationTable.slugId, result.conversationSlugId));
        expect(published.isIndexed).toBe(true);
        expect(projects).toEqual(expect.arrayContaining([
            {id: existing.projectId, visibility: "unlisted"},
            {id: published.projectId, visibility: "listed"},
        ]));
    });

    async function create(config: object) {
        const result = await writes.create({
            userId,
            displayLanguage: "en",
            request: Dto.createNewConversationRequest.parse({
                ...config,
                conversationTitle: "Before",
                isIndexed: true,
                participationMode: "guest",
            }),
        });
        if (!result.success) throw new Error("Published fixture rejected");
        return { db, userId, conversationSlugId: result.conversationSlugId };
    }

    function post({
        action,
        payload,
        actor = userId,
    }: {
        action: "save" | "outcome";
        payload: object;
        actor?: string | null;
    }) {
        return server.inject({
            method: "POST",
            url: `${path}/${action}`,
            payload,
            headers: actor ? { "x-test-user": actor } : {},
        });
    }

    const surveyConfig = {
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
    };

    it("preserves Vue partial email reach on unrelated edits and requires verification on participation changes", async () => {
        const scope = await create({
            conversationType: "polis",
            seedOpinionList: [],
        });
        const { conversationSlugId } = scope;
        await db
            .update(schema.conversationTable)
            .set({ conversationEmailUpdateEnabledOverride: true })
            .where(eq(schema.conversationTable.slugId, conversationSlugId));
        const { choice, preferences } =
            await getPublishedParticipationSettings(scope);
        const save = (participation: object) =>
            post({
                action: "save",
                payload: {
                    method: "polis",
                    conversationSlugId,
                    saveId: randomUUID(),
                    participation: { expected: choice, ...participation },
                },
            });
        const unrelated = await save({
            choice,
            preferences: {
                expected: preferences,
                changes: { isIndexed: false },
            },
        });
        expect(unrelated.statusCode, unrelated.body).toBe(200);
        expect(await getPublishedParticipationSettings(scope)).toMatchObject({
            effectiveParticipationMode: "guest",
            preferences: {
                isIndexed: false,
                conversationEmailUpdateEnabledOverride: true,
            },
        });
        const changeMode = (participationMode: string) =>
            save({
                choice: {
                    participationModeSettingsSource: "conversation_override",
                    participationMode,
                },
            });
        expect((await changeMode("account_required")).statusCode).toBe(400);
        expect((await changeMode("email_verification")).statusCode).toBe(200);
    });

    it("keeps an empty vote-only Mapping closed until the editor enables statements", async () => {
        const scope = await create({
            conversationType: "polis",
            seedOpinionList: [],
        });
        const { conversationSlugId } = scope;
        await db
            .update(schema.conversationTable)
            .set({ isClosed: true })
            .where(eq(schema.conversationTable.slugId, conversationSlugId));
        const setPolicy = (value: boolean) =>
            post({
                action: "save",
                payload: {
                    method: "polis",
                    conversationSlugId,
                    saveId: randomUUID(),
                    setup: {
                        allowParticipantStatements: { expected: !value, value },
                    },
                },
            });
        expect((await setPolicy(false)).statusCode).toBe(200);
        const reopen = () =>
            openConversation({ db, conversationSlugId, valkey: undefined });
        await expect(reopen()).rejects.toMatchObject({ statusCode: 422 });
        expect(await readPublishedMappingSetup(scope)).toMatchObject({
            isClosed: true,
        });
        expect((await setPolicy(true)).statusCode).toBe(200);
        await expect(reopen()).resolves.toEqual({ success: true });
    });

    it("rolls back all sections, the receipt and wakeups on a stale survey", async () => {
        const scope = await create({
            conversationType: "polis",
            seedOpinionList: [],
        });
        const { conversationSlugId } = scope;
        const before = await readPublishedMappingSetup(scope);
        const { choice } = await getPublishedParticipationSettings(scope);
        const { version } = await readPublishedActivitySurvey(scope);
        const change = {
            conversationSlugId,
            method: "polis",
            setup: {
                conversationTitle: "After",
                description: {
                    expectedSourceVersion: before?.sourceVersion,
                    conversationBody: null,
                },
                newSeedOpinionList: ["Plant more trees", "Protect parks"],
                votingPresentation: {
                    expected: "list",
                    value: "one_at_a_time",
                },
            },
            participation: {
                expected: choice,
                choice: {
                    participationModeSettingsSource: "conversation_override",
                    participationMode: "account_required",
                },
            },
        };
        const failed = { conversationSlugId, saveId: randomUUID() };
        enqueueTranslationWork.mockClear();
        const stale = await post({
            action: "save",
            payload: {
                ...change,
                ...failed,
                survey: { expectedVersion: "0".repeat(64), surveyConfig },
            },
        });
        expect(stale.statusCode, stale.body).toBe(409);
        expect(enqueueTranslationWork).not.toHaveBeenCalled();
        expect(await readPublishedMappingSetup(scope)).toEqual(before);
        expect((await getPublishedParticipationSettings(scope)).choice).toEqual(
            choice,
        );
        expect(
            (await post({ action: "outcome", payload: failed })).json(),
        ).toEqual({ saved: false });

        const reference = { conversationSlugId, saveId: randomUUID() };
        const payload = {
            ...change,
            ...reference,
            survey: { expectedVersion: version, surveyConfig },
        };
        let visibleAtWake = false;
        enqueueTranslationWork.mockImplementationOnce(async () => {
            const outcome = await post({
                action: "outcome",
                payload: reference,
            });
            visibleAtWake = outcome.json<{ saved: boolean }>().saved;
        });
        const saved = await post({ action: "save", payload });
        expect(saved.statusCode, saved.body).toBe(200);
        expect(saved.json()).toEqual({ saved: true });
        expect(enqueueTranslationWork).toHaveBeenCalledTimes(1);
        expect(visibleAtWake).toBe(true);
        expect(await readPublishedMappingSetup(scope)).toMatchObject({
            conversationTitle: "After",
            votingPresentation: "one_at_a_time",
            seedOpinions: expect.arrayContaining([
                expect.objectContaining({
                    content: expect.stringContaining("Protect parks"),
                }),
            ]),
        });
        expect((await getPublishedParticipationSettings(scope)).choice).toEqual(
            change.participation.choice,
        );
        expect((await readPublishedActivitySurvey(scope)).version).not.toBe(
            version,
        );
    });

    it("requires current access and confirms only the original editor's exact save after later edits", async () => {
        const { conversationSlugId } = await create({
            conversationType: "polis",
            seedOpinionList: [],
        });
        const reference = { conversationSlugId, saveId: randomUUID() };
        const payload = {
            ...reference,
            method: "polis",
            setup: {
                votingPresentation: {
                    expected: "list",
                    value: "one_at_a_time",
                },
            },
        };
        for (const action of ["save", "outcome"] as const) {
            const input = {
                action,
                payload: action === "save" ? payload : reference,
            };
            expect((await post({ ...input, actor: null })).statusCode).toBe(
                401,
            );
            expect((await post({ ...input, actor: other })).statusCode).toBe(
                404,
            );
        }
        expect((await post({ action: "save", payload })).statusCode).toBe(200);
        const later = {
            ...reference,
            method: "polis",
            setup: {
                votingPresentation: {
                    expected: "one_at_a_time",
                    value: "list",
                },
            },
        };
        expect(
            (await post({ action: "save", payload: later })).statusCode,
        ).toBe(409);
        expect(
            (
                await post({
                    action: "save",
                    payload: { ...later, saveId: randomUUID() },
                })
            ).statusCode,
        ).toBe(200);
        const outcome = await post({ action: "outcome", payload: reference });
        expect(outcome.headers["cache-control"]).toContain("no-store");
        expect(outcome.json()).toEqual({ saved: true });
        const { organizationId } = await getOrCreatePersonalOrganization({
            db,
            userId,
            autoProvisionedDefaultLanguage: "en",
        });
        await setOrganizationMembershipRole({
            db,
            userId: other,
            organizationId,
            role: "manager",
        });
        const otherEditor = await post({
            action: "outcome",
            payload: reference,
            actor: other,
        });
        expect(otherEditor.statusCode, otherEditor.body).toBe(200);
        expect(otherEditor.json()).toEqual({ saved: false });
        await db
            .update(schema.organizationMembershipTable)
            .set({ deletedAt: new Date() })
            .where(eq(schema.organizationMembershipTable.userId, other));
        expect(
            (
                await post({
                    action: "outcome",
                    payload: reference,
                    actor: other,
                })
            ).statusCode,
        ).toBe(404);
        const second = await create({
            conversationType: "polis",
            seedOpinionList: [],
        });
        expect(
            (
                await post({
                    action: "outcome",
                    payload: {
                        ...reference,
                        conversationSlugId: second.conversationSlugId,
                    },
                })
            ).json(),
        ).toEqual({ saved: false });
    });

    it("checks the new submission policy even if the accompanying seed edit is unchanged", async () => {
        const scope = await create({
            conversationType: "prioritizing",
            prioritizationType: "comparisons",
            comparisonMethod: "pairwise",
            seedOpinionList: ["First"],
            allowParticipantStatements: true,
        });
        const setup = await readPublishedComparisonSetup(scope);
        if (setup?.kind !== "comparisons") throw new Error("Missing comparisons");
        const { itemSlugId, sourceVersion, content } = setup.seedItems[0];
        const result = await post({
            action: "save",
            payload: {
                conversationSlugId: scope.conversationSlugId,
                saveId: randomUUID(),
                method: "comparisons",
                setup: {
                    changes: [
                        { action: "set_policy", expectedEnabled: true, enabled: false },
                        { action: "edit", itemSlugId, sourceVersion, content },
                    ],
                },
            },
        });
        expect(result.statusCode, result.body).toBe(422);
        expect(await readPublishedComparisonSetup(scope)).toMatchObject({
            participantStatements: { enabled: true },
        });
    });

    it.each(["bws", "pairwise"])(
        "commits %s changes as a set, rejecting a duplicate attempt",
        async (comparisonMethod) => {
            const scope = await create({
                conversationType: "prioritizing",
                prioritizationType: "comparisons",
                comparisonMethod,
                seedOpinionList: [],
                allowParticipantStatements: true,
            });
            const payload = {
                conversationSlugId: scope.conversationSlugId,
                saveId: randomUUID(),
                method: "comparisons",
                setup: {
                    changes: [
                        {
                            action: "add",
                            itemSlugId: randomUUID().slice(0, 8),
                            content: "First",
                        },
                        {
                            action: "add",
                            itemSlugId: randomUUID().slice(0, 8),
                            content: "Second",
                        },
                        {
                            action: "set_policy",
                            expectedEnabled: true,
                            enabled: false,
                        },
                    ],
                },
            };
            const results = await Promise.all([
                post({ action: "save", payload }),
                post({ action: "save", payload }),
            ]);
            expect(
                results.map((result) => result.statusCode).sort(),
                results.map((result) => result.body).join(),
            ).toEqual([200, 409]);
            const setup = await readPublishedComparisonSetup(scope);
            if (setup?.kind !== "comparisons")
                throw new Error("Missing comparisons");
            expect(setup.seedItems).toHaveLength(2);
            expect(setup.participantStatements).toMatchObject({
                enabled: false,
            });
            const [first, second] = setup.seedItems;
            const removal = {
                action: "remove",
                itemSlugId: first.itemSlugId,
                sourceVersion: first.sourceVersion,
            };
            const blocked = await post({
                action: "save",
                payload: {
                    ...payload,
                    saveId: randomUUID(),
                    setup: { changes: [removal] },
                },
            });
            expect(blocked.statusCode, blocked.body).toBe(422);
            const swapped = await post({
                action: "save",
                payload: {
                    ...payload,
                    saveId: randomUUID(),
                    setup: {
                        changes: [
                            {
                                action: "edit",
                                itemSlugId: first.itemSlugId,
                                sourceVersion: first.sourceVersion,
                                content: second.content,
                            },
                            {
                                action: "edit",
                                itemSlugId: second.itemSlugId,
                                sourceVersion: second.sourceVersion,
                                content: first.content,
                            },
                        ],
                    },
                },
            });
            expect(swapped.statusCode, swapped.body).toBe(200);
            expect(await readPublishedComparisonSetup(scope)).toMatchObject({
                seedItems: expect.arrayContaining([
                    expect.objectContaining({
                        itemSlugId: first.itemSlugId,
                        content: second.content,
                    }),
                    expect.objectContaining({
                        itemSlugId: second.itemSlugId,
                        content: first.content,
                    }),
                ]),
            });
        },
    );

    it("rejects changes to admission in a normal Gathering without applying other edits", async () => {
        const scope = await create({
            conversationType: "gathering",
            gathering: {
                gatheringMode: "new",
                responseVisibility: "everyone",
                responseFormat: [
                    {
                        fieldId: randomUUID(),
                        label: "Proposal",
                        required: true,
                        characterLimit: 500,
                    },
                ],
            },
        });
        const setup = await readPublishedGatheringSetup(scope);
        if (setup?.kind !== "gathering") throw new Error("Missing Gathering");
        const saved = await post({
            action: "save",
            payload: {
                conversationSlugId: scope.conversationSlugId,
                method: "gathering",
                saveId: randomUUID(),
                setup: {
                    admission: { expected: true, allowNewResponses: false },
                    visibility: {
                        expected: "everyone",
                        visibility: "facilitators_only",
                    },
                },
            },
        });
        expect(saved.statusCode, saved.body).toBe(400);
        expect(await readPublishedGatheringSetup(scope)).toMatchObject({
            allowNewResponses: true,
            responseVisibility: "everyone",
        });
    });

    it("checks QV item and survey versions and rejects cross-method sections", async () => {
        const scope = await create({
            conversationType: "prioritizing",
            prioritizationType: "qv",
            creditPricing: "quadratic",
            seedStatements: [{ content: "Original" }],
        });
        const before = await readPublishedQvSetup(scope);
        if (!before || before === "other") throw new Error("Missing QV");
        const payload = {
            conversationSlugId: scope.conversationSlugId,
            method: "qv",
            saveId: randomUUID(),
            setup: {
                content: {
                    expectedSourceVersion: before.sourceVersion,
                    conversationTitle: "Updated",
                    conversationBody: null,
                },
                itemSet: {
                    expectedRevision: before.itemSet.revision,
                    changes: [
                        { action: "add", content: { content: "Second" } },
                    ],
                },
                visibility: {
                    expected: "while_closed",
                    visibility: "facilitators_only",
                },
            },
            survey: { expectedSurveyConfig: null, surveyConfig },
        };
        expect(
            (
                await post({
                    action: "save",
                    payload: { ...payload, method: "comparisons" },
                })
            ).statusCode,
        ).toBe(400);
        const saved = await post({ action: "save", payload });
        expect(saved.statusCode, saved.body).toBe(200);
        const after = await readPublishedQvSetup(scope);
        if (!after || after === "other") throw new Error("Missing QV");
        expect(after.conversationTitle).toBe("Updated");
        expect(after.itemSet.items).toHaveLength(2);
        expect(after.surveyConfig?.questions).toHaveLength(1);
        const stale = await post({
            action: "save",
            payload: { ...payload, setup: undefined, saveId: randomUUID() },
        });
        expect(stale.statusCode, stale.body).toBe(409);
    });
});
