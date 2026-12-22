import { randomUUID } from "node:crypto";
import {
    publishedActivitySaveOutcome,
    savePublishedActivity,
} from "../src/service/publishedActivitySave.js";
import { createPublishedMappingSeedSuggestionService } from "../src/service/seedSuggestionService.js";
import { v3 } from "@google-cloud/translate";
import { count, eq, inArray, sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type postgres from "postgres";
import { GenericContainer } from "testcontainers";
import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it,
    onTestFinished,
    vi,
} from "vitest";
import type { z } from "zod";
import {
    conversationContentTable,
    conversationModerationTable,
    conversationTable,
    mappingSetupSaveTable,
    opinionContentTable,
    opinionTable,
    opinionGroupSpecTable,
    opinionModerationTable,
    organizationMembershipAllProjectCapabilityTable,
    organizationMembershipTable,
    organizationTable,
    polisConversationConfigTable,
    projectContentTable,
    projectOrganizationOwnershipTable,
    projectTable,
    rankingConversationConfigTable,
    qvConfigTable,
    rankingItemTable,
    rankingItemContentTable,
    comparisonResponseTable,
    comparisonAnswerTable,
    deviceTable,
    emailTable,
    userTable,
    voteContentTable,
    voteTable,
} from "../src/shared-backend/schema.js";
import {
    getConversationForEdit,
    updateConversation,
} from "../src/service/postEdit.js";
import { postNewOpinion } from "../src/service/comment.js";
import { syncGitHubIssues } from "../src/service/externalSource/github.js";
import { requireConversationCapabilityBySlug } from "../src/service/organizationAuthorization.js";
import { createConversationWriteService } from "../src/service/conversationWrite.js";
import { RealtimeSSEManager } from "../src/service/realtimeSSE.js";
import { withQvItemSetForResponseSave } from "../src/service/qvParticipation.js";
import {
    prepareQvItemUpdate,
    applyQvItemUpdate,
    normalizeQvItemUpdate,
} from "../src/service/qvItems.js";
import * as translations from "../src/service/contentTranslation.js";
import * as emailUpdates from "../src/service/conversationEmailUpdate.js";
import * as contentLanguages from "../src/service/contentLanguageMetadata.js";
import {
    Dto,
    type UpdateConversationRequest,
} from "../src/shared/types/dto.js";
import { validateSeedOpinionAdditions } from "../src/shared/utils/seedOpinions.js";
import { readDbFixtureSql } from "./dbFixture.js";
import { createTestPostgres } from "./testPostgres.js";
import type { GoogleCloudCredentials } from "../src/shared-backend/googleCloudAuth.js";
import { createVoteBufferMock } from "./fixtures/voteBuffer.js";
import { GlideClient } from "@valkey/valkey-glide";
import { VALKEY_QUEUE_KEYS } from "../src/shared-backend/valkeyQueues.js";
import {
    loadComparisonSession,
    saveComparisonResponse,
} from "../src/service/comparison.js";
import { saveComparisonHistory } from "../src/service/comparisonHistory.js";
import { buildComparisonAppearanceCountQuery } from "../src/service/comparisonQueries.js";
import { castVoteForOpinionSlugId } from "../src/service/voting.js";

process.env.TESTCONTAINERS_RYUK_DISABLED ??= "true";
const OWNER = "00000000-0000-4000-8000-000000000001";
const STRANGER = "00000000-0000-4000-8000-000000000002";

function firstRow<T>(rows: T[]): T {
    const row = rows.at(0);
    if (row === undefined) throw new Error("Missing test fixture row");
    return row;
}

function createBarrier() {
    let release: (() => void) | undefined;
    const promise = new Promise<void>((resolve) => {
        release = resolve;
    });
    return {
        promise,
        resolve() {
            release?.();
        },
    };
}

describe("seed-statement validation", () => {
    it("indexes duplicate and markup-only additions after normalization", () => {
        expect(
            validateSeedOpinionAdditions({
                opinions: [
                    "<p>Already <strong>HERE</strong></p>",
                    "New statement",
                    "<p>new   statement</p>",
                    "<script>hidden</script>",
                    "<p>Valid <strong>addition</strong></p>",
                ],
                existingOpinions: ["<p>Already here</p>"],
                mode: "opinion",
            }),
        ).toMatchObject([
            { index: 0, reason: "duplicate" },
            { index: 1, reason: "duplicate" },
            { index: 2, reason: "duplicate" },
            { index: 3, reason: "plain_text_empty" },
        ]);
    });
    it("requires indexed errors for invalid seed statements", () => {
        expect(
            Dto.updateConversationResponse.parse({
                success: false,
                reason: "invalid_seed_opinion",
                seedOpinionFailure: { index: 0, reason: "duplicate" },
            }),
        ).toMatchObject({ reason: "invalid_seed_opinion" });
        expect(
            Dto.updateConversationResponse.safeParse({
                success: false,
                reason: "invalid_seed_opinion",
            }).success,
        ).toBe(false);
    });
});

describe("conversation seed statements", () => {
    const pg = createTestPostgres();
    let client: postgres.Sql;
    let db: PostgresJsDatabase;
    let projectId: number;
    let translatedProjectId: number;
    const moveToTranslatedProject = {
        expectedProjectSlug: "seed-project",
        target: { kind: "project", projectSlug: "translated-project" },
    } satisfies UpdateConversationRequest["projectChange"];
    let lockProbeTail = Promise.resolve();
    const googleCloudCredentials: GoogleCloudCredentials = {
        client: new v3.TranslationServiceClient({
            projectId: "language-test",
            universeDomain: "googleapis.com",
            credentials: {
                client_email: "language@example.test",
                private_key: "test-only",
            },
        }),
        config: { projectId: "language-test", location: "global" },
    };

    beforeAll(async () => {
        ({ client } = await pg.start({ max: 8 }));
        db = drizzle({ client });
        await db.execute(
            sql.raw(readDbFixtureSql("conversation-seed-opinions.sql")),
        );
        await db.insert(userTable).values([
            { id: OWNER, username: "seed-editor" },
            { id: STRANGER, username: "stranger" },
        ]);
        await db.insert(deviceTable).values({
            didWrite: "did:key:comparison-participant",
            userId: STRANGER,
            userAgent: "Comparison tests",
            sessionExpiry: new Date("2100-01-01"),
        });
        await db.insert(emailTable).values({
            email: "comparison-participant@example.test",
            userId: STRANGER,
            type: "primary",
        });
        await db.insert(opinionGroupSpecTable).values({
            analysisSpecId: 1,
            key: "test",
            version: 1,
            reducer: "pca",
            clusterer: "kmeans",
            selectionPolicy: "silhouette_size_balance",
            minClusterableParticipants: 7,
            minVotesPerParticipant: 3,
            maxGroupCount: 6,
        });
        const organization = firstRow(
            await db
                .insert(organizationTable)
                .values({
                    slug: "seed-organization",
                    displayName: "Seed organization",
                    defaultLanguageCode: "en",
                    isFullImagePath: false,
                    directoryVisibility: "listed",
                })
                .returning(),
        );
        const membership = firstRow(
            await db
                .insert(organizationMembershipTable)
                .values({
                    organizationId: organization.id,
                    userId: OWNER,
                    role: "admin",
                })
                .returning(),
        );
        await db
            .insert(organizationMembershipAllProjectCapabilityTable)
            .values([
                {
                    organizationMembershipId: membership.id,
                    capability: "conversation_edit",
                    grantedByUserId: OWNER,
                },
                {
                    organizationMembershipId: membership.id,
                    capability: "conversation_create",
                    grantedByUserId: OWNER,
                },
            ]);
        const [source, destination] = await db
            .insert(projectTable)
            .values([
                {
                    slug: moveToTranslatedProject.expectedProjectSlug,
                    title: "Seed project",
                    directoryVisibility: "listed",
                },
                {
                    slug: moveToTranslatedProject.target.projectSlug,
                    title: "Translated project",
                    directoryVisibility: "listed",
                    dynamicTranslationEnabled: true,
                },
            ])
            .returning();
        projectId = source.id;
        translatedProjectId = destination.id;
        for (const project of [source, destination]) {
            const content = firstRow(
                await db
                    .insert(projectContentTable)
                    .values({ projectId: project.id, title: project.title })
                    .returning({ id: projectContentTable.id }),
            );
            await db
                .update(projectTable)
                .set({ currentContentId: content.id })
                .where(eq(projectTable.id, project.id));
            await db.insert(projectOrganizationOwnershipTable).values({
                projectId: project.id,
                organizationId: organization.id,
            });
        }
    }, 120_000);

    afterAll(async () => {
        await googleCloudCredentials.client.close();
        await pg.stop();
    }, 120_000);

    const configs = {
        polis: { conversationType: "polis", votingPresentation: "list" },
        bws: {
            conversationType: "prioritizing",
            prioritizationType: "comparisons",
            comparisonMethod: "bws",
        },
        pairwise: {
            conversationType: "prioritizing",
            prioritizationType: "comparisons",
            comparisonMethod: "pairwise",
        },
        qv: {
            conversationType: "prioritizing",
            prioritizationType: "qv",
            creditPricing: "quadratic",
            allowOpposition: true,
        },
    } satisfies Record<
        string,
        UpdateConversationRequest["conversationTypeConfig"]
    >;

    async function createConversation({
        method = "polis",
        sourceManaged = false,
        closed = false,
        absentBody = false,
    }: {
        method?: keyof typeof configs;
        sourceManaged?: boolean;
        closed?: boolean;
        absentBody?: boolean;
    } = {}) {
        const qv = method === "qv";
        const ranking = method === "bws" || method === "pairwise";
        const config = qv
            ? firstRow(await db.insert(qvConfigTable).values({}).returning())
            : ranking
              ? firstRow(
                    await db
                        .insert(rankingConversationConfigTable)
                        .values({
                            rankingMode: method,
                            externalSourceConfig: sourceManaged
                                ? {
                                      sourceType: "github_issue",
                                      repository: "test/repository",
                                      label: "priority",
                                  }
                                : null,
                        })
                        .returning(),
                )
              : firstRow(
                    await db
                        .insert(polisConversationConfigTable)
                        .values({})
                        .returning(),
                );
        const conversation = firstRow(
            await db
                .insert(conversationTable)
                .values({
                    slugId: randomUUID().slice(0, 8),
                    projectId,
                    conversationType: ranking || qv ? "prioritizing" : "polis",
                    prioritizationType: qv
                        ? "qv"
                        : ranking
                          ? "comparisons"
                          : undefined,
                    creditVotingConfigId: qv ? config.id : undefined,
                    polisConfigId: ranking || qv ? undefined : config.id,
                    rankingConfigId: ranking ? config.id : undefined,
                    isClosed: closed,
                })
                .returning(),
        );
        const content = firstRow(
            await db
                .insert(conversationContentTable)
                .values({
                    conversationId: conversation.id,
                    title: "Original title",
                    body: absentBody ? undefined : "<p>Original body</p>",
                    bodyPlainText: absentBody ? "" : "Original body",
                })
                .returning(),
        );
        await db
            .update(conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(conversationTable.id, conversation.id));
        const request = Dto.updateConversationRequest.parse({
            conversationSlugId: conversation.slugId,
            expectedSourceVersion: content.publicId,
            conversationTitle: content.title,
            conversationBody: content.body ?? undefined,
            isIndexed: conversation.isIndexed,
            participationMode: conversation.participationMode,
            conversationTypeConfig: configs[method],
        });
        return { conversation, content, config, request };
    }

    async function qvFixture() {
        const fixture = await createConversation({ method: "qv" });
        const result = await save({
            ...fixture.request,
            qvStatementUpdate: {
                expectedRevision: 0,
                changes: [
                    {
                        action: "add",
                        content: {
                            content:
                                "<p>First proposal</p><p>Detailed first proposal</p>",
                        },
                    },
                    { action: "add", content: { content: "Second proposal" } },
                ],
            },
        });
        if (!result.success || result.qvStatements === undefined)
            throw new Error("Missing QV fixture statements");
        return { ...fixture, statements: result.qvStatements };
    }

    function readForEdit(conversationSlugId: string) {
        return getConversationForEdit({
            db,
            userId: OWNER,
            conversationSlugId,
        });
    }

    async function storedConversation(id: number) {
        return firstRow(
            await db
                .select()
                .from(conversationTable)
                .where(eq(conversationTable.id, id)),
        );
    }

    it.each(["polis", "bws", "pairwise", "qv"] as const)(
        "rejects every published conversion from %s atomically, with or without an expected config",
        async (method) => {
            const fixture =
                method === "qv"
                    ? await qvFixture()
                    : await createConversation({ method });
            const { conversation, request } = fixture;
            const before = await storedConversation(conversation.id);
            const current = configs[method];
            for (const target of Object.values(configs)) {
                if (target === current) continue;
                for (const expectedConversationTypeConfig of [
                    undefined,
                    current,
                ]) {
                    expect(
                        await save({
                            ...request,
                            conversationTitle: "Must not be saved",
                            expectedConversationTypeConfig,
                            conversationTypeConfig: target,
                        }),
                    ).toMatchObject({
                        success: false,
                        reason: "conversation_type_fixed",
                    });
                }
            }
            expect(await storedConversation(conversation.id)).toEqual(before);
            expect(
                await db
                    .select({ id: conversationContentTable.id })
                    .from(conversationContentTable)
                    .where(
                        eq(
                            conversationContentTable.conversationId,
                            conversation.id,
                        ),
                    ),
            ).toEqual([{ id: fixture.content.id }]);
            const unchanged = await save({
                ...request,
                expectedConversationTypeConfig: current,
            });
            expect(unchanged.success).toBe(true);
            if ("statements" in fixture) {
                expect(unchanged).toMatchObject({
                    qvStatements: fixture.statements,
                });
                expect(await readForEdit(conversation.slugId)).toMatchObject({
                    success: true,
                    conversationTypeConfig: current,
                    qvStatements: fixture.statements,
                });
            }
        },
    );

    it("rejects direct publication when the author loses creation access while waiting for the account lock", async () => {
        const [owner] = await db
            .select({
                organizationId:
                    projectOrganizationOwnershipTable.organizationId,
            })
            .from(projectOrganizationOwnershipTable)
            .where(eq(projectOrganizationOwnershipTable.projectId, projectId));
        const [membership] = await db
            .insert(organizationMembershipTable)
            .values({
                userId: STRANGER,
                organizationId: owner.organizationId,
                role: "manager",
            })
            .returning({ id: organizationMembershipTable.id });
        onTestFinished(async () => {
            await db
                .delete(organizationMembershipTable)
                .where(eq(organizationMembershipTable.id, membership.id));
        });
        const service = createConversationWriteService({
            db,
            googleCloudCredentials: undefined,
            valkeyRef: { current: undefined },
            realtimeSSEManager: new RealtimeSSEManager(),
            voteBuffer: createVoteBufferMock(),
            assertComparisonGitHubAllowed: vi.fn(),
            enqueueTranslationWork: vi.fn(),
        });
        const request = Dto.createNewConversationRequest.parse({
            conversationTitle: "Pending publication",
            seedOpinionList: [],
            projectSlug: "seed-project",
            postAsOrganization: "seed-organization",
            isIndexed: true,
            participationMode: "guest",
            conversationType: "polis",
        });
        const held = createBarrier();
        const release = createBarrier();
        const demotion = db.transaction(async (tx) => {
            await tx
                .select({ id: userTable.id })
                .from(userTable)
                .where(eq(userTable.id, STRANGER))
                .for("update");
            await tx
                .update(organizationMembershipTable)
                .set({ role: "moderator" })
                .where(eq(organizationMembershipTable.id, membership.id));
            held.resolve();
            await release.promise;
        });
        await held.promise;
        const publication = service.create({
            request,
            userId: STRANGER,
            displayLanguage: "en",
        });
        await releaseAfterLockWait({ release });
        await demotion;
        await expect(publication).rejects.toMatchObject({ statusCode: 403 });
        expect(
            await db.$count(
                conversationContentTable,
                eq(conversationContentTable.title, request.conversationTitle),
            ),
        ).toBe(0);
    });

    it("creates and announces a QV activity without scheduling disabled translations", async () => {
        const request = Dto.createNewConversationRequest.parse({
            conversationTitle: "A QV priority list",
            projectSlug: "seed-project",
            postAsOrganization: "seed-organization",
            isIndexed: true,
            participationMode: "guest",
            conversationType: "prioritizing",
            prioritizationType: "qv",
            creditPricing: "quadratic",
            allowOpposition: false,
            seedStatements: [
                { content: "<p>First</p><p>First description</p>" },
                { content: "<p>Second</p>" },
            ],
        });
        const realtimeSSEManager = new RealtimeSSEManager();
        const broadcast = vi.spyOn(realtimeSSEManager, "broadcastToAllExcept");
        const enqueueTranslationWork = vi
            .fn<(workIds: number[]) => Promise<void>>()
            .mockResolvedValue(undefined);
        const service = createConversationWriteService({
            db,
            googleCloudCredentials: undefined,
            valkeyRef: { current: undefined },
            realtimeSSEManager,
            voteBuffer: createVoteBufferMock(),
            assertComparisonGitHubAllowed: vi.fn(),
            enqueueTranslationWork,
        });
        const result = await service.create({
            request,
            userId: OWNER,
            displayLanguage: "en",
        });
        expect(result.success).toBe(true);
        if (!result.success) return;
        expect(result).not.toHaveProperty("eagerContentTranslationWorkIds");
        expect(enqueueTranslationWork).not.toHaveBeenCalled();
        expect(broadcast).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "new_conversation",
                excludeUserId: OWNER,
            }),
        );
        const editable = await readForEdit(result.conversationSlugId);
        expect(editable).toMatchObject({
            success: true,
            conversationTypeConfig: {
                conversationType: "prioritizing",
                prioritizationType: "qv",
                creditPricing: "quadratic",
                allowOpposition: false,
            },
            qvStatements: {
                revision: 0,
                editing: { allowed: true },
                items: [
                    { content: "<p>First</p><p>First description</p>" },
                    { content: "<p>Second</p>" },
                ],
            },
        });
        const [stored] = await db
            .select({ creditBudget: qvConfigTable.creditBudget })
            .from(qvConfigTable)
            .innerJoin(
                conversationTable,
                eq(conversationTable.creditVotingConfigId, qvConfigTable.id),
            )
            .where(eq(conversationTable.slugId, result.conversationSlugId));
        expect(stored.creditBudget).toBe(100);
    });

    it("adds a large QV ballot and reorders it across database batches", async () => {
        const { request } = await createConversation({ method: "qv" });
        const documents = Array.from(
            { length: 503 },
            (_, index) => `Proposal ${String(index + 1)}`,
        );
        const added = await save(
            Dto.updateConversationRequest.parse({
                ...request,
                qvStatementUpdate: {
                    expectedRevision: 0,
                    changes: documents.map((content) => ({
                        action: "add",
                        content: { content },
                    })),
                },
            }),
        );
        if (!added.success || !added.qvStatements)
            throw new Error("Missing QV items");
        expect(added.qvStatements.items.map((item) => item.content)).toEqual(
            documents,
        );
        const reordered = await save(
            Dto.updateConversationRequest.parse({
                ...request,
                qvStatementUpdate: {
                    expectedRevision: added.qvStatements.revision,
                    changes: [],
                    order: added.qvStatements.items
                        .map((item) => item.slugId)
                        .reverse(),
                },
            }),
        );
        if (!reordered.success || !reordered.qvStatements)
            throw new Error("Missing reordered QV items");
        expect(
            reordered.qvStatements.items.map((item) => item.content),
        ).toEqual(documents.toReversed());
    });

    it("edits QV content versions, preserves descriptions, reorders and soft-deletes before participation", async () => {
        const fixture = await qvFixture();
        const first = firstRow(fixture.statements.items);
        const second = firstRow(fixture.statements.items.slice(1));
        const edit = await save({
            ...fixture.request,
            qvStatementUpdate: {
                expectedRevision: fixture.statements.revision,
                changes: [
                    {
                        action: "edit",
                        slugId: first.slugId,
                        sourceVersion: first.sourceVersion,
                        content: {
                            content:
                                "<p>Updated first</p><p>Detailed first proposal</p>",
                        },
                    },
                ],
                order: [second.slugId, first.slugId],
            },
        });
        expect(edit).toMatchObject({
            success: true,
            qvStatements: {
                items: [
                    { slugId: second.slugId },
                    {
                        slugId: first.slugId,
                        content:
                            "<p>Updated first</p><p>Detailed first proposal</p>",
                    },
                ],
            },
        });
        if (!edit.success || edit.qvStatements === undefined)
            throw new Error("QV edit failed");
        expect(edit.qvStatements.items.at(1)?.sourceVersion).not.toBe(
            first.sourceVersion,
        );
        const deletion = await save({
            ...fixture.request,
            qvStatementUpdate: {
                expectedRevision: edit.qvStatements.revision,
                changes: [
                    {
                        action: "delete",
                        slugId: second.slugId,
                        sourceVersion: second.sourceVersion,
                    },
                ],
            },
        });
        expect(deletion).toMatchObject({
            success: true,
            qvStatements: { items: [{ slugId: first.slugId }] },
        });
        const deletedItem = firstRow(
            await db
                .select({
                    contentId: rankingItemTable.currentContentId,
                    deletedAt: rankingItemTable.deletedAt,
                })
                .from(rankingItemTable)
                .where(eq(rankingItemTable.slugId, second.slugId)),
        );
        expect(deletedItem.contentId).toBeNull();
        expect(deletedItem.deletedAt).toBeInstanceOf(Date);
        expect(
            (
                await db
                    .select()
                    .from(rankingItemContentTable)
                    .innerJoin(
                        rankingItemTable,
                        eq(
                            rankingItemTable.id,
                            rankingItemContentTable.rankingItemId,
                        ),
                    )
                    .where(eq(rankingItemTable.slugId, second.slugId))
            ).length,
        ).toBeGreaterThan(0);
    });

    it("round-trips a document without creating a new version and rejects a stale replacement", async () => {
        const fixture = await qvFixture();
        const first = firstRow(fixture.statements.items);
        const forEdit = await readForEdit(fixture.request.conversationSlugId);
        if (!forEdit.success || forEdit.qvStatements === undefined)
            throw new Error("Missing QV statements");
        const originalDocument = firstRow(forEdit.qvStatements.items).content;
        expect(first).not.toHaveProperty("title");
        const edit = (content: string) =>
            save({
                ...fixture.request,
                qvStatementUpdate: {
                    expectedRevision: fixture.statements.revision,
                    changes: [
                        {
                            action: "edit",
                            slugId: first.slugId,
                            sourceVersion: first.sourceVersion,
                            content: { content },
                        },
                    ],
                    order: fixture.statements.items.map((item) => item.slugId),
                },
            });
        expect(await edit(originalDocument)).toMatchObject({
            success: true,
            qvStatements: fixture.statements,
        });
        const replacement = "<div>Lead</div><p>Details</p>";
        const changed = await edit(replacement);
        if (!changed.success || changed.qvStatements === undefined)
            throw new Error("QV edit failed");
        const item = firstRow(changed.qvStatements.items);
        expect(item.content).toBe(replacement);
        expect(item).not.toHaveProperty("description");
        expect(item.sourceVersion).not.toBe(first.sourceVersion);
        expect(await edit(replacement)).toMatchObject({
            success: false,
            reason: "qv_statement_change_rejected",
            changeFailure: "version_conflict",
        });
    });

    it.each(["qv", "comparisons"] as const)(
        "marks only changed versions of linked %s items as adaptations",
        async (method) => {
            const fixture =
                method === "qv"
                    ? await qvFixture()
                    : await seedFixture({ ranking: true });
            const [copied, manual] =
                "statements" in fixture
                    ? fixture.statements.items
                    : [fixture.first, fixture.second];
            await db
                .update(rankingItemContentTable)
                .set({ originKind: "copy" })
                .where(
                    eq(rankingItemContentTable.publicId, copied.sourceVersion),
                );
            const edits = [copied, manual].map(
                ({ slugId, sourceVersion }, index) => ({
                    action: "edit" as const,
                    slugId,
                    sourceVersion,
                    content: `Updated proposal ${String(index + 1)}`,
                }),
            );
            const result = await save({
                ...fixture.request,
                ...("statements" in fixture
                    ? {
                          qvStatementUpdate: {
                              expectedRevision: fixture.statements.revision,
                              changes: edits.map((change) => ({
                                  ...change,
                                  content: { content: change.content },
                              })),
                          },
                      }
                    : { seedOpinionChanges: edits }),
            });
            expect(result.success).toBe(true);
            const versions = await db
                .select({
                    slug: rankingItemTable.slugId,
                    originKind: rankingItemContentTable.originKind,
                })
                .from(rankingItemTable)
                .innerJoin(
                    rankingItemContentTable,
                    eq(
                        rankingItemContentTable.rankingItemId,
                        rankingItemTable.id,
                    ),
                )
                .where(
                    eq(
                        rankingItemTable.conversationId,
                        fixture.conversation.id,
                    ),
                )
                .orderBy(rankingItemContentTable.id);
            expect(
                versions
                    .filter((v) => v.slug === copied.slugId)
                    .map((v) => v.originKind),
            ).toEqual(["copy", "adaptation"]);
            expect(
                versions
                    .filter((v) => v.slug === manual.slugId)
                    .map((v) => v.originKind),
            ).toEqual([null, null]);
        },
    );

    it("reads an empty internally staged QV statement set without inventing an item", async () => {
        const fixture = await createConversation({ method: "qv" });
        expect(await readForEdit(fixture.conversation.slugId)).toMatchObject({
            success: true,
            qvStatements: { revision: 0, items: [] },
        });
    });

    it("keeps QV ordering and counts consistent when deleting, adding and reordering together", async () => {
        const fixture = await qvFixture();
        const first = firstRow(fixture.statements.items);
        const second = firstRow(fixture.statements.items.slice(1));
        const result = await save({
            ...fixture.request,
            qvStatementUpdate: {
                expectedRevision: fixture.statements.revision,
                changes: [
                    {
                        action: "delete",
                        slugId: first.slugId,
                        sourceVersion: first.sourceVersion,
                    },
                    {
                        action: "add",
                        content: {
                            content:
                                "<p>Appended proposal</p><p>Append description</p>",
                        },
                    },
                ],
                order: [second.slugId],
            },
        });
        expect(result).toMatchObject({
            success: true,
            qvStatements: {
                revision: fixture.statements.revision + 1,
                items: [
                    { slugId: second.slugId },
                    {
                        content:
                            "<p>Appended proposal</p><p>Append description</p>",
                    },
                ],
            },
        });
        expect(
            firstRow(
                await db
                    .select()
                    .from(qvConfigTable)
                    .where(eq(qvConfigTable.id, fixture.config.id)),
            ).itemCount,
        ).toBe(2);
        const positions = await db
            .select({ position: rankingItemTable.position })
            .from(rankingItemTable)
            .where(
                eq(rankingItemTable.conversationId, fixture.conversation.id),
            );
        expect(positions.filter(({ position }) => position === 1)).toHaveLength(
            1,
        );
    });

    it("rejects unauthorized QV statement maintenance", async () => {
        const fixture = await qvFixture();
        await expect(
            requireConversationCapabilityBySlug({
                db,
                userId: STRANGER,
                conversationSlugId: fixture.conversation.slugId,
                capability: "conversation_edit",
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
        expect(await readForEdit(fixture.conversation.slugId)).toMatchObject({
            success: true,
            qvStatements: fixture.statements,
        });
    });

    it("rejects published QV settings changes and legacy seed mutation bypasses", async () => {
        const fixture = await qvFixture();
        expect(
            await save({
                ...fixture.request,
                conversationTypeConfig: {
                    conversationType: "prioritizing",
                    prioritizationType: "qv",
                    creditPricing: "quadratic",
                    allowOpposition: false,
                },
            }),
        ).toMatchObject({
            success: false,
            reason: "conversation_type_fixed",
        });
        expect(
            await save({
                ...fixture.request,
                newSeedOpinionList: ["Bypass structured statement maintenance"],
            }),
        ).toMatchObject({
            success: false,
            reason: "seed_opinions_not_allowed",
        });
    });

    it("rejects foreign, stale, duplicate and empty QV updates atomically", async () => {
        const fixture = await qvFixture();
        const other = await qvFixture();
        const remove = ({
            slugId,
            sourceVersion,
        }: {
            slugId: string;
            sourceVersion: string;
        }) => ({ action: "delete", slugId, sourceVersion }) as const;
        const all = fixture.statements.items.map(remove);
        const first = firstRow(all);
        for (const { update, changeFailure } of [
            {
                update: { changes: [remove(firstRow(other.statements.items))] },
                changeFailure: "not_found",
            },
            {
                update: {
                    changes: [{ ...first, sourceVersion: randomUUID() }],
                },
                changeFailure: "version_conflict",
            },
            {
                update: { changes: [first, first] },
                changeFailure: "invalid_changes",
            },
            {
                update: { changes: [], order: [first.slugId, first.slugId] },
                changeFailure: "invalid_changes",
            },
            { update: { changes: all }, changeFailure: "invalid_changes" },
        ]) {
            expect(
                await save({
                    ...fixture.request,
                    conversationTitle: "Must not be saved",
                    qvStatementUpdate: {
                        expectedRevision: fixture.statements.revision,
                        ...update,
                    },
                }),
            ).toMatchObject({
                success: false,
                reason: "qv_statement_change_rejected",
                changeFailure,
            });
        }
        expect(await readForEdit(fixture.conversation.slugId)).toMatchObject({
            success: true,
            conversationTitle: fixture.content.title,
            qvStatements: fixture.statements,
        });
    });
    it("rejects closed QV writes without calling persistence or changing statements", async () => {
        const fixture = await qvFixture();
        await db
            .update(conversationTable)
            .set({ isClosed: true })
            .where(eq(conversationTable.id, fixture.conversation.id));
        const persist = vi.fn(() => Promise.resolve("Should not run"));
        expect(
            await db.transaction(
                async (tx) =>
                    await withQvItemSetForResponseSave({
                        tx,
                        conversationId: fixture.conversation.id,
                        expectedRevision: fixture.statements.revision,
                        persist,
                    }),
            ),
        ).toEqual({ success: false, reason: "closed" });
        expect(persist).not.toHaveBeenCalled();
        expect(
            await save({
                ...fixture.request,
                qvStatementUpdate: {
                    expectedRevision: fixture.statements.revision,
                    changes: [],
                    order: [...fixture.statements.items]
                        .reverse()
                        .map((item) => item.slugId),
                },
            }),
        ).toMatchObject({
            success: false,
            reason: "qv_statement_change_rejected",
            changeFailure: "closed",
        });
    });

    it("rejects markup-only QV documents before writing and sanitizes rich text", async () => {
        const fixture = await qvFixture();
        const first = firstRow(fixture.statements.items);
        await expect(
            save({
                ...fixture.request,
                conversationTitle: "Must not be saved",
                qvStatementUpdate: {
                    expectedRevision: fixture.statements.revision,
                    changes: [
                        {
                            action: "edit",
                            slugId: first.slugId,
                            sourceVersion: first.sourceVersion,
                            content: { content: "<p><br></p>" },
                        },
                    ],
                },
            }),
        ).rejects.toThrow("plain_text_empty");
        const result = await save({
            ...fixture.request,
            qvStatementUpdate: {
                expectedRevision: fixture.statements.revision,
                changes: [
                    {
                        action: "edit",
                        slugId: first.slugId,
                        sourceVersion: first.sourceVersion,
                        content: {
                            content:
                                '<p onclick="alert(1)">Safe text</p><script>alert(2)</script>',
                        },
                    },
                ],
            },
        });
        expect(result).toMatchObject({
            success: true,
            qvStatements: {
                items: [{ content: "<p>Safe text</p>" }, {}],
            },
        });
    });

    const detectedEnglish = {
        sourceLanguageCode: "en",
        sourceRawLanguageCode: "en",
        sourceLanguageProvider: "google_translate",
        sourceLanguageConfidence: 1,
    } as const;

    async function saveWithDetection(request: UpdateConversationRequest) {
        const setTranslation = async (dynamicTranslationEnabled: boolean) => {
            await db
                .update(projectTable)
                .set({ dynamicTranslationEnabled })
                .where(eq(projectTable.id, projectId));
        };
        if (request.projectChange) {
            const emailMove = vi
                .spyOn(
                    emailUpdates,
                    "prepareConversationEmailUpdateProjectMove",
                )
                .mockResolvedValue({ success: true });
            onTestFinished(() => {
                emailMove.mockRestore();
            });
        } else {
            await setTranslation(true);
        }
        try {
            return await updateConversation({
                db,
                voteBuffer: createVoteBufferMock(),
                userId: OWNER,
                googleCloudCredentials,
                data: request,
            });
        } finally {
            if (!request.projectChange) await setTranslation(false);
        }
    }

    function probeExternalDetection(
        rows: Parameters<typeof assertSaveRowsAreUnlocked>[0],
    ) {
        const detector = vi
            .spyOn(contentLanguages, "resolveContentLanguageMetadata")
            .mockImplementation(async (input) => {
                if (!input.useGoogleLanguageDetection)
                    return {
                        ...detectedEnglish,
                        sourceLanguageProvider: "lingua",
                    };
                expect(input.googleCloudCredentials).toBe(
                    googleCloudCredentials,
                );
                await assertSaveRowsAreUnlocked(rows);
                return detectedEnglish;
            });
        const eagerWork = vi
            .spyOn(
                translations,
                "createEagerContentTranslationWorkForKnownConversation",
            )
            .mockResolvedValue([]);
        onTestFinished(() => {
            detector.mockRestore();
            eagerWork.mockRestore();
        });
        return () =>
            detector.mock.calls
                .filter(([input]) => input.useGoogleLanguageDetection)
                .map(([input]) => input.text);
    }

    it("prepares external detection for QV edits before acquiring write locks", async () => {
        const fixture = await qvFixture();
        const first = firstRow(fixture.statements.items);
        const second = firstRow(fixture.statements.items.slice(1));

        const externalTexts = probeExternalDetection({
            conversationId: fixture.conversation.id,
            seedSlugId: first.slugId,
            ranking: true,
        });
        expect(
            await saveWithDetection({
                ...fixture.request,
                qvStatementUpdate: {
                    expectedRevision: fixture.statements.revision,
                    changes: [
                        {
                            action: "edit",
                            slugId: first.slugId,
                            sourceVersion: first.sourceVersion,
                            content: {
                                content:
                                    "<p>Updated translated proposal</p><p>Translate this description</p>",
                            },
                        },
                        {
                            action: "edit",
                            slugId: second.slugId,
                            sourceVersion: second.sourceVersion,
                            content: { content: second.content },
                        },
                    ],
                },
            }),
        ).toMatchObject({ success: true });
        const current = firstRow(
            await db
                .select({
                    provider: rankingItemContentTable.sourceLanguageProvider,
                })
                .from(rankingItemContentTable)
                .innerJoin(
                    rankingItemTable,
                    eq(
                        rankingItemTable.currentContentId,
                        rankingItemContentTable.id,
                    ),
                )
                .where(eq(rankingItemTable.slugId, first.slugId)),
        );
        expect(current.provider).toBe("google_translate");

        expect(externalTexts()).not.toContain("Second proposal");
        expect(externalTexts()).toContainEqual(
            expect.stringContaining("Updated translated proposal"),
        );
    });

    it("does not lock QV statements on rejected or rolled-back participant writes", async () => {
        const fixture = await qvFixture();
        const persist = vi.fn(() => Promise.resolve("accepted"));
        const stale = await db.transaction(
            async (tx) =>
                await withQvItemSetForResponseSave({
                    tx,
                    conversationId: fixture.conversation.id,
                    expectedRevision: 0,
                    persist,
                }),
        );
        expect(stale).toMatchObject({
            success: false,
            reason: "version_conflict",
        });
        expect(persist).not.toHaveBeenCalled();
        await expect(
            db.transaction(async (tx) => {
                await withQvItemSetForResponseSave({
                    tx,
                    conversationId: fixture.conversation.id,
                    expectedRevision: fixture.statements.revision,
                    persist,
                });
                throw new Error("Rollback participant write");
            }),
        ).rejects.toThrow("Rollback participant write");
        expect(
            firstRow(
                await db
                    .select()
                    .from(qvConfigTable)
                    .where(eq(qvConfigTable.id, fixture.config.id)),
            ).statementsLockedAt,
        ).toBeNull();
    });

    async function releaseAfterLockWait({
        release,
        queryPattern = "%",
    }: {
        release: ReturnType<typeof createBarrier>;
        queryPattern?: string;
    }) {
        try {
            await vi.waitFor(async () => {
                const rows = await client<{ waiting: boolean }[]>`
                  SELECT EXISTS (
                    SELECT 1 FROM pg_stat_activity
                    WHERE datname=current_database() AND pid<>pg_backend_pid()
                      AND wait_event_type='Lock' AND query ILIKE ${queryPattern}
                  ) AS waiting`;
                expect(rows.at(0)?.waiting).toBe(true);
            });
        } finally {
            release.resolve();
        }
    }

    it("locks QV editing and rejects deletion racing the first accepted response", async () => {
        const fixture = await qvFixture();
        const held = createBarrier();
        const release = createBarrier();
        const participantWrite = db.transaction(
            async (tx) =>
                await withQvItemSetForResponseSave({
                    tx,
                    conversationId: fixture.conversation.id,
                    expectedRevision: fixture.statements.revision,
                    persist: async () => {
                        held.resolve();
                        await release.promise;
                        return "accepted response";
                    },
                }),
        );
        await held.promise;
        const target = firstRow(fixture.statements.items);
        const deletion = save({
            ...fixture.request,
            qvStatementUpdate: {
                expectedRevision: fixture.statements.revision,
                changes: [
                    {
                        action: "delete",
                        slugId: target.slugId,
                        sourceVersion: target.sourceVersion,
                    },
                ],
            },
        });
        await releaseAfterLockWait({ release });
        expect(await participantWrite).toMatchObject({ success: true });
        expect(await deletion).toMatchObject({
            success: false,
            reason: "qv_statement_change_rejected",
            changeFailure: "participation_started",
        });
        const editable = await readForEdit(fixture.conversation.slugId);
        expect(editable).toMatchObject({
            success: true,
            qvStatements: {
                editing: { allowed: false, reason: "participation_started" },
            },
        });
    });

    it("rejects a stale first participant write when the statement edit wins the lock", async () => {
        const fixture = await qvFixture();
        const held = createBarrier();
        const release = createBarrier();
        const target = firstRow(fixture.statements.items);
        const edit = db.transaction(async (tx) => {
            await tx
                .select()
                .from(conversationTable)
                .where(eq(conversationTable.id, fixture.conversation.id))
                .for("update");
            const prepared = await prepareQvItemUpdate({
                db: tx,
                conversationId: fixture.conversation.id,
                configId: fixture.config.id,
                isClosed: false,
                lockConfig: true,
                update: await normalizeQvItemUpdate({
                    expectedRevision: fixture.statements.revision,
                    changes: [
                        {
                            action: "edit",
                            slugId: target.slugId,
                            sourceVersion: target.sourceVersion,
                            content: {
                                content: "A changed proposal",
                            },
                        },
                    ],
                }),
            });
            if (!prepared.success) throw new Error("Failed to prepare edit");
            held.resolve();
            await release.promise;
            await applyQvItemUpdate({
                db: tx,
                prepared,
                conversation: {
                    id: fixture.conversation.id,
                    slugId: fixture.conversation.slugId,
                    contentId: fixture.content.id,
                },
                configId: fixture.config.id,
                userId: OWNER,
                now: new Date(),
                resolveLanguageMetadata: () =>
                    Promise.resolve(
                        contentLanguages.UNKNOWN_CONTENT_LANGUAGE_METADATA,
                    ),
                useGoogleLanguageDetection: false,
            });
        });
        await held.promise;
        const persist = vi.fn(() => Promise.resolve("accepted response"));
        const participantWrite = db.transaction(
            async (tx) =>
                await withQvItemSetForResponseSave({
                    tx,
                    conversationId: fixture.conversation.id,
                    expectedRevision: fixture.statements.revision,
                    persist,
                }),
        );
        await releaseAfterLockWait({ release });
        await edit;
        expect(await participantWrite).toMatchObject({
            success: false,
            reason: "version_conflict",
        });
        expect(persist).not.toHaveBeenCalled();
        expect(
            firstRow(
                await db
                    .select()
                    .from(qvConfigTable)
                    .where(eq(qvConfigTable.id, fixture.config.id)),
            ).statementsLockedAt,
        ).toBeNull();
    });

    function save(request: UpdateConversationRequest) {
        return updateConversation({
            db,
            voteBuffer: createVoteBufferMock(),
            userId: OWNER,
            data: request,
            displayContentViewerPreferences: {
                viewerUserId: OWNER,
                displayLanguage: "en",
                spokenLanguages: [],
            },
        });
    }

    function loadAnswers(conversationSlugId: string) {
        return loadComparisonSession({
            db,
            conversationSlugId,
            userId: STRANGER,
        });
    }

    async function saveAnswers(
        request: Omit<z.input<typeof Dto.comparisonSaveRequest>, "revision"> & {
            revision?: string;
        },
    ) {
        const revision =
            request.revision ??
            (await loadAnswers(request.conversationSlugId)).revision;
        return saveComparisonResponse({
            db,
            request: Dto.comparisonSaveRequest.parse({ ...request, revision }),
            didWrite: "did:key:comparison-participant",
            userAgent: "Comparison tests",
            now: new Date(),
            currentDisplayLanguage: "en",
            valkey: undefined,
            performance: undefined,
        });
    }

    function comparison({
        first,
        second,
    }: Awaited<ReturnType<typeof seedFixture>>) {
        return {
            best: first.slugId,
            worst: second.slugId,
            set: [first.slugId, second.slugId],
        };
    }

    it("rejects stale histories and keeps the published method fixed across Undo", async () => {
        const fixture = await seedFixture({ ranking: true });
        const conversationSlugId = fixture.conversation.slugId;
        const { revision } = await loadAnswers(conversationSlugId);
        const request = {
            conversationSlugId,
            revision,
            ranking: null,
            isComplete: false,
            comparisons: [comparison(fixture)],
        };
        const change = {
            ...fixture.request,
            expectedConversationTypeConfig: configs.bws,
            conversationTypeConfig: configs.pairwise,
        };
        const saved = await saveAnswers(request);
        if (!saved.success) throw new Error(saved.reason);
        expect(await save(change)).toMatchObject({
            success: false,
            reason: "conversation_type_fixed",
        });
        await expect(
            saveAnswers({ ...request, comparisons: [] }),
        ).rejects.toMatchObject({ statusCode: 409 });
        expect((await loadAnswers(conversationSlugId)).comparisons).toEqual(
            request.comparisons,
        );
        expect(
            await saveAnswers({
                ...request,
                revision: saved.revision,
                comparisons: [],
            }),
        ).toMatchObject({ success: true });
        await expect(saveAnswers(request)).rejects.toMatchObject({
            statusCode: 409,
        });
        expect((await loadAnswers(conversationSlugId)).comparisons).toEqual([]);

        expect(await save(change)).toMatchObject({
            success: false,
            reason: "conversation_type_fixed",
        });
    });
    it("counts canonical active answers even when the JSON backup differs", async () => {
        const fixture = await seedFixture({ ranking: true });
        const answer = comparison(fixture);
        expect(
            await saveAnswers({
                conversationSlugId: fixture.conversation.slugId,
                ranking: null,
                comparisons: [answer],
                isComplete: false,
            }),
        ).toMatchObject({ success: true });
        await db
            .update(comparisonResponseTable)
            .set({ comparisons: [] })
            .where(
                eq(
                    comparisonResponseTable.conversationId,
                    fixture.conversation.id,
                ),
            );
        expect(
            await buildComparisonAppearanceCountQuery({
                db,
                conversationId: fixture.conversation.id,
            }),
        ).toEqual(
            expect.arrayContaining(
                answer.set.map((itemSlugId) => ({
                    itemSlugId,
                    appearanceCount: 1,
                })),
            ),
        );
        await saveAnswers({
            conversationSlugId: fixture.conversation.slugId,
            ranking: null,
            comparisons: [],
            isComplete: false,
        });
        expect(
            await buildComparisonAppearanceCountQuery({
                db,
                conversationId: fixture.conversation.id,
            }),
        ).toEqual([]);
    });

    it("preserves a changed candidate display order in normalized answer history", async () => {
        const fixture = await seedFixture({ ranking: true });
        const answer = comparison(fixture);
        const request = {
            conversationSlugId: fixture.conversation.slugId,
            ranking: null,
            comparisons: [answer],
            isComplete: false,
        };
        await saveAnswers(request);
        await saveAnswers({
            ...request,
            comparisons: [{ ...answer, set: [...answer.set].reverse() }],
        });
        const rows = await db
            .select({
                candidateSet: comparisonAnswerTable.candidateSet,
                deletedAt: comparisonAnswerTable.deletedAt,
            })
            .from(comparisonAnswerTable)
            .innerJoin(
                comparisonResponseTable,
                eq(
                    comparisonResponseTable.id,
                    comparisonAnswerTable.comparisonResponseId,
                ),
            )
            .where(
                eq(
                    comparisonResponseTable.conversationId,
                    fixture.conversation.id,
                ),
            )
            .orderBy(comparisonAnswerTable.id);
        expect(rows[0].deletedAt).toBeInstanceOf(Date);
        expect(rows).toMatchObject([
            { candidateSet: answer.set },
            { candidateSet: [...answer.set].reverse(), deletedAt: null },
        ]);
    });

    it("rechecks admission when a requirements edit wins the write boundary", async () => {
        const fixture = await seedFixture({ ranking: true });
        const { revision } = await loadAnswers(fixture.conversation.slugId);
        const locked = createBarrier();
        const release = createBarrier();
        const editing = db.transaction(async (tx) => {
            await tx
                .update(conversationTable)
                .set({ participationMode: "strong_verification" })
                .where(eq(conversationTable.id, fixture.conversation.id));
            // This edit changes no key, so explicitly match the settings writer's lock.
            await tx
                .select({ id: conversationTable.id })
                .from(conversationTable)
                .where(eq(conversationTable.id, fixture.conversation.id))
                .for("update");
            locked.resolve();
            await release.promise;
        });
        await locked.promise;
        const voting = saveAnswers({
            revision,
            conversationSlugId: fixture.conversation.slugId,
            ranking: null,
            isComplete: false,
            comparisons: [comparison(fixture)],
        });
        await releaseAfterLockWait({ release, queryPattern: "%for share%" });
        await editing;
        expect(await voting).toMatchObject({
            success: false,
            reason: "strong_verification_required",
        });
        expect(
            await db
                .select()
                .from(comparisonResponseTable)
                .where(
                    eq(
                        comparisonResponseTable.conversationId,
                        fixture.conversation.id,
                    ),
                ),
        ).toEqual([]);
    });

    it("serializes a method edit behind a vote transaction", async () => {
        const fixture = await seedFixture({ ranking: true });
        const locked = createBarrier();
        const release = createBarrier();
        const vote = db.transaction(async (tx) => {
            await tx
                .select({ id: conversationTable.id })
                .from(conversationTable)
                .where(eq(conversationTable.id, fixture.conversation.id))
                .for("share");
            locked.resolve();
            await release.promise;
            await saveComparisonHistory({
                tx,
                participantId: STRANGER,
                conversationId: fixture.conversation.id,
                now: new Date(),
                prepare: () =>
                    Promise.resolve({
                        comparisons: [comparison(fixture)],
                        ranking: null,
                        isComplete: false,
                        result: undefined,
                    }),
            });
        });
        await locked.promise;

        const edit = save({
            ...fixture.request,
            expectedConversationTypeConfig: configs.bws,
            conversationTypeConfig: configs.pairwise,
        });
        await releaseAfterLockWait({ release });
        await vote;
        expect(await edit).toMatchObject({
            success: false,
            reason: "conversation_type_fixed",
        });
    });

    it("allows published Polis presentation settings and rejects stale settings atomically", async () => {
        const fixture = await seedFixture();
        const changed = await save({
            ...fixture.request,
            expectedConversationTypeConfig:
                fixture.request.conversationTypeConfig,
            conversationTypeConfig: {
                conversationType: "polis",
                votingPresentation: "one_at_a_time",
            },
        });
        expect(changed).toMatchObject({
            success: true,
            conversationTypeConfig: {
                conversationType: "polis",
                votingPresentation: "one_at_a_time",
            },
        });
        expect(
            await save({
                ...fixture.request,
                conversationTitle: "Must not be saved",
                expectedConversationTypeConfig:
                    fixture.request.conversationTypeConfig,
            }),
        ).toMatchObject({
            success: false,
            reason: "conversation_type_changed",
        });
        expect(await readForEdit(fixture.conversation.slugId)).toMatchObject({
            success: true,
            conversationTitle: fixture.content.title,
            conversationTypeConfig: {
                conversationType: "polis",
                votingPresentation: "one_at_a_time",
            },
        });
    });

    it("rechecks mutable settings after waiting for a concurrent editor", async () => {
        const fixture = await createConversation();
        const locked = createBarrier();
        const release = createBarrier();
        const editing = db.transaction(async (tx) => {
            await tx
                .select({ id: conversationTable.id })
                .from(conversationTable)
                .where(eq(conversationTable.id, fixture.conversation.id))
                .for("update");
            await tx
                .update(polisConversationConfigTable)
                .set({ votingPresentation: "one_at_a_time" })
                .where(eq(polisConversationConfigTable.id, fixture.config.id));
            locked.resolve();
            await release.promise;
        });
        await locked.promise;
        const saving = save({
            ...fixture.request,
            conversationTitle: "Must not be saved",
            expectedConversationTypeConfig:
                fixture.request.conversationTypeConfig,
        });
        await releaseAfterLockWait({ release });
        await editing;
        expect(await saving).toMatchObject({
            success: false,
            reason: "conversation_type_changed",
        });
        expect(await readForEdit(fixture.conversation.slugId)).toMatchObject({
            success: true,
            conversationTitle: fixture.content.title,
            conversationTypeConfig: { votingPresentation: "one_at_a_time" },
        });
    });

    it("keeps the published method fixed while closed when no votes exist", async () => {
        const fixture = await createConversation({
            method: "bws",
            closed: true,
        });
        expect(
            await save({
                ...fixture.request,
                expectedConversationTypeConfig: configs.bws,
                conversationTypeConfig: configs.pairwise,
            }),
        ).toMatchObject({ success: false, reason: "conversation_type_fixed" });
        expect(
            (await storedConversation(fixture.conversation.id)).isClosed,
        ).toBe(true);
        expect(
            await saveAnswers({
                conversationSlugId: fixture.conversation.slugId,
                comparisonMethod: "bws",
                ranking: null,
                isComplete: false,
                comparisons: [],
            }),
        ).toMatchObject({ success: false, reason: "conversation_closed" });
    });

    it.each([
        { mode: "account_required", deleted: undefined, rejection: undefined },
        {
            mode: "strong_verification",
            deleted: undefined,
            rejection: "strong_verification_required",
        },
        {
            mode: "account_required",
            deleted: "conversation",
            rejection: "statement_changed",
        },
        {
            mode: "account_required",
            deleted: "project",
            rejection: "statement_changed",
        },
    ] as const)(
        "checks Polis admission before accepting into the buffer ($mode, deleted=$deleted)",
        async ({ mode, deleted, rejection }) => {
            const fixture = await seedFixture();
            await db
                .update(conversationTable)
                .set({
                    participationMode: mode,
                    deletedAt:
                        deleted === "conversation" ? new Date() : undefined,
                    currentContentId:
                        deleted === "conversation" ? null : undefined,
                })
                .where(eq(conversationTable.id, fixture.conversation.id));
            if (deleted === "project") {
                // Leave the conversation published to exercise the parent check.
                onTestFinished(async () => {
                    await db
                        .update(projectTable)
                        .set({ deletedAt: null })
                        .where(eq(projectTable.id, projectId));
                });
                await db
                    .update(projectTable)
                    .set({ deletedAt: new Date() })
                    .where(eq(projectTable.id, projectId));
            }
            const voteBuffer = createVoteBufferMock();
            const response = await castVoteForOpinionSlugId({
                db,
                voteBuffer,
                opinionSlugId: fixture.first.slugId,
                didWrite: "did:key:comparison-participant",
                votingAction: "agree",
                userAgent: "Comparison tests",
                now: new Date(),
                currentDisplayLanguage: "en",
                sourceVersion: fixture.first.sourceVersion,
            });
            if (rejection) {
                expect(response).toMatchObject({
                    success: false,
                    reason: rejection,
                });
                expect(voteBuffer.add).not.toHaveBeenCalled();
                return;
            }
            expect(response.success).toBe(true);
            expect(voteBuffer.add.mock.calls).toMatchObject([
                [{ vote: { userId: STRANGER } }],
            ]);
        },
    );

    async function addAgreement({
        slugId,
        authorId,
    }: {
        slugId: string;
        authorId: string;
    }) {
        const [opinion] = await db
            .select()
            .from(opinionTable)
            .where(eq(opinionTable.slugId, slugId));
        if (opinion.currentContentId === null)
            throw new Error("Missing seed content");
        const [vote] = await db
            .insert(voteTable)
            .values({ authorId, opinionId: opinion.id })
            .returning({ id: voteTable.id });
        const [content] = await db
            .insert(voteContentTable)
            .values({
                voteId: vote.id,
                opinionContentId: opinion.currentContentId,
                vote: "agree",
            })
            .returning({ id: voteContentTable.id });
        await db
            .update(voteTable)
            .set({ currentContentId: content.id })
            .where(eq(voteTable.id, vote.id));

        return { opinion, vote, content };
    }

    it("rejects conversion without reading or applying malformed or cancelled buffered votes", async () => {
        const cacheContainer = await new GenericContainer("redis:7-alpine")
            .withExposedPorts(6379)
            .start();
        onTestFinished(async () => {
            await cacheContainer.stop();
        });
        const cache = await GlideClient.createClient({
            addresses: [
                {
                    host: cacheContainer.getHost(),
                    port: cacheContainer.getMappedPort(6379),
                },
            ],
        });
        onTestFinished(() => {
            cache.close();
        });
        const fixture = await seedFixture();
        const { opinion, vote, content } = await addAgreement({
            slugId: fixture.first.slugId,
            authorId: STRANGER,
        });
        const member = `${STRANGER}:${fixture.conversation.voteBufferEpoch}:${String(opinion.id)}`;
        const payload = {
            userId: STRANGER,
            conversationId: fixture.conversation.id,
            opinionId: opinion.id,
            opinionContentId: opinion.currentContentId,
            timestamp: new Date(),
            voteBufferEpoch: fixture.conversation.voteBufferEpoch,
            vote: "cancel",
            bufferSequence: 2,
        };
        await cache.hset(
            `${VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA}:conversation:${String(fixture.conversation.id)}`,
            { [member]: "1" },
        );

        for (const value of ["invalid JSON", JSON.stringify(payload)]) {
            await cache.hset(VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA, {
                [member]: value,
            });
            expect(
                await updateConversation({
                    db,
                    voteBuffer: createVoteBufferMock(),
                    userId: OWNER,
                    valkey: cache,
                    data: {
                        ...fixture.request,
                        expectedConversationTypeConfig: configs.polis,
                        conversationTypeConfig: configs.pairwise,
                    },
                }),
            ).toMatchObject({
                success: false,
                reason: "conversation_type_fixed",
            });
        }
        const [withdrawn] = await db
            .select()
            .from(voteTable)
            .where(eq(voteTable.id, vote.id));
        expect(withdrawn.currentContentId).toBe(content.id);
        expect(withdrawn.withdrawnAt).toBeNull();
        const current = await readForEdit(fixture.conversation.slugId);
        expect(current).toMatchObject({
            success: true,
            seedOpinions: [
                { slugId: fixture.first.slugId },
                { slugId: fixture.second.slugId },
            ],
        });
    }, 120_000);

    async function seedFixture({
        ranking = false,
    }: { ranking?: boolean } = {}) {
        const fixture = await createConversation({
            method: ranking ? "bws" : "polis",
        });
        const result = await save({
            ...fixture.request,
            newSeedOpinionList: ["First seed", "Second seed"],
        });
        if (!result.success) throw new Error("Failed to create seed fixture");
        const editable = await readForEdit(fixture.conversation.slugId);
        if (!editable.success) throw new Error("Missing editable seed fixture");
        return {
            ...fixture,
            first: firstRow(editable.seedOpinions),
            second: firstRow(editable.seedOpinions.slice(1)),
        };
    }

    async function assertSaveRowsAreUnlocked({
        conversationId,
        seedSlugId,
        ranking,
    }: {
        conversationId: number;
        seedSlugId: string;
        ranking: boolean;
    }): Promise<void> {
        const previous = lockProbeTail;

        const barrier = createBarrier();
        lockProbeTail = barrier.promise;
        await previous;
        try {
            await db.transaction(async (tx) => {
                await tx
                    .select({ id: projectTable.id })
                    .from(projectTable)
                    .where(
                        inArray(projectTable.id, [
                            projectId,
                            translatedProjectId,
                        ]),
                    )
                    .for("no key update", { noWait: true });
                await tx
                    .select({ id: conversationTable.id })
                    .from(conversationTable)
                    .where(eq(conversationTable.id, conversationId))
                    .for("no key update", { noWait: true });
                if (ranking)
                    await tx
                        .select({ id: rankingItemTable.id })
                        .from(rankingItemTable)
                        .where(eq(rankingItemTable.slugId, seedSlugId))
                        .for("update", { noWait: true });
                else
                    await tx
                        .select({ id: opinionTable.id })
                        .from(opinionTable)
                        .where(eq(opinionTable.slugId, seedSlugId))
                        .for("update", { noWait: true });
            });
        } finally {
            barrier.resolve();
        }
    }

    it.each([false, true])(
        "prepares external detection before locking the save rows (ranking=%s)",
        async (ranking) => {
            const fixture = await seedFixture({ ranking });

            const externalTexts = probeExternalDetection({
                conversationId: fixture.conversation.id,
                seedSlugId: fixture.first.slugId,
                ranking,
            });
            expect(
                await saveWithDetection({
                    ...fixture.request,
                    conversationTitle: "Changed with external detection",
                    newSeedOpinionList: ["New prepared seed"],
                    seedOpinionChanges: [
                        {
                            action: "edit",
                            slugId: fixture.first.slugId,
                            sourceVersion: fixture.first.sourceVersion,
                            content: "Prepared existing edit",
                        },
                        {
                            action: "delete",
                            slugId: fixture.second.slugId,
                            sourceVersion: fixture.second.sourceVersion,
                        },
                    ],
                }),
            ).toMatchObject({ success: true });
            expect(externalTexts()).toHaveLength(3);
        },
    );

    it("prepares existing-content refreshes outside locks and reuses prepared metadata for additions", async () => {
        const fixture = await seedFixture();

        const externalTexts = probeExternalDetection({
            conversationId: fixture.conversation.id,
            seedSlugId: fixture.first.slugId,
            ranking: false,
        });
        expect(
            await saveWithDetection({
                ...fixture.request,
                projectChange: moveToTranslatedProject,
                newSeedOpinionList: ["New prepared seed"],
            }),
        ).toMatchObject({ success: true });
        const texts = externalTexts();
        expect(texts).toHaveLength(4);
        expect(texts).toEqual(
            expect.arrayContaining([
                "First seed",
                "Second seed",
                "New prepared seed",
            ]),
        );
        expect(
            (await storedConversation(fixture.conversation.id)).projectId,
        ).toBe(translatedProjectId);
        const content = firstRow(
            await db
                .select()
                .from(conversationContentTable)
                .where(eq(conversationContentTable.id, fixture.content.id)),
        );
        expect(content.sourceLanguageProvider).toBe("google_translate");
    });

    it("rejects a statement revision changed during external detection before committing the save", async () => {
        const fixture = await seedFixture();

        const detector = vi
            .spyOn(contentLanguages, "resolveContentLanguageMetadata")
            .mockResolvedValue(detectedEnglish)
            .mockImplementationOnce(async () => {
                const opinion = firstRow(
                    await db
                        .select()
                        .from(opinionTable)
                        .where(eq(opinionTable.slugId, fixture.first.slugId)),
                );
                await db.transaction(async (tx) => {
                    const revision = firstRow(
                        await tx
                            .insert(opinionContentTable)
                            .values({
                                opinionId: opinion.id,
                                conversationContentId: fixture.content.id,
                                content: "Concurrent edit",
                                contentPlainText: "Concurrent edit",
                                isEdited: true,
                                editedByUserId: OWNER,
                            })
                            .returning(),
                    );
                    await tx
                        .update(opinionTable)
                        .set({ currentContentId: revision.id })
                        .where(eq(opinionTable.id, opinion.id));
                });

                return detectedEnglish;
            });
        onTestFinished(() => {
            detector.mockRestore();
        });
        expect(
            await saveWithDetection({
                ...fixture.request,
                conversationTitle: "Must not apply",
                seedOpinionChanges: [
                    {
                        action: "edit",
                        slugId: fixture.first.slugId,
                        sourceVersion: fixture.first.sourceVersion,
                        content: "Prepared edit",
                    },
                ],
            }),
        ).toMatchObject({
            success: false,
            reason: "seed_opinion_change_rejected",
            changeFailure: "version_conflict",
        });
        expect(
            (await storedConversation(fixture.conversation.id))
                .currentContentId,
        ).toBe(fixture.content.id);
    });

    it("rolls back when a concurrent new statement introduces an unprepared provider input", async () => {
        const fixture = await seedFixture();

        const detector = vi
            .spyOn(contentLanguages, "resolveContentLanguageMetadata")
            .mockResolvedValue(detectedEnglish)
            .mockImplementationOnce(async () => {
                await db.transaction(async (tx) => {
                    const opinion = firstRow(
                        await tx
                            .insert(opinionTable)
                            .values({
                                slugId: "latepaid",
                                authorId: OWNER,
                                conversationId: fixture.conversation.id,
                                isSeed: true,
                            })
                            .returning(),
                    );
                    const content = firstRow(
                        await tx
                            .insert(opinionContentTable)
                            .values({
                                opinionId: opinion.id,
                                conversationContentId: fixture.content.id,
                                content: "Late unprepared statement",
                                contentPlainText: "Late unprepared statement",
                            })
                            .returning(),
                    );
                    await tx
                        .update(opinionTable)
                        .set({ currentContentId: content.id })
                        .where(eq(opinionTable.id, opinion.id));
                });

                return detectedEnglish;
            });
        onTestFinished(() => {
            detector.mockRestore();
        });
        await expect(
            saveWithDetection({
                ...fixture.request,
                projectChange: moveToTranslatedProject,
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        expect(detector).toHaveBeenCalledTimes(3);
        expect(
            (await storedConversation(fixture.conversation.id)).projectId,
        ).toBe(projectId);
        expect(
            firstRow(
                await db
                    .select()
                    .from(conversationContentTable)
                    .where(eq(conversationContentTable.id, fixture.content.id)),
            ).sourceLanguageProvider,
        ).toBeNull();
    });

    it.each([false, true])(
        "atomically edits and soft-deletes existing seeds, preserving history (ranking=%s)",
        async (ranking) => {
            const fixture = await seedFixture({ ranking });
            const saved = await save({
                ...fixture.request,
                conversationTitle: "Updated together",
                seedOpinionChanges: [
                    {
                        action: "edit",
                        slugId: fixture.first.slugId,
                        sourceVersion: fixture.first.sourceVersion,
                        content: "Edited first seed",
                    },
                    {
                        action: "delete",
                        slugId: fixture.second.slugId,
                        sourceVersion: fixture.second.sourceVersion,
                    },
                ],
                newSeedOpinionList: ["Second seed"],
            });
            expect(saved.success).toBe(true);
            if (!ranking)
                expect(
                    saved.success && saved.updatedOpinions?.at(0),
                ).toMatchObject({
                    opinion: "Edited first seed",
                    isEdited: true,
                });
            const edited = await readForEdit(fixture.conversation.slugId);
            expect(
                edited.success &&
                    edited.seedOpinions.map((opinion) => opinion.content),
            ).toEqual(["Edited first seed", "Second seed"]);
            if (ranking) {
                const removed = firstRow(
                    await db
                        .select()
                        .from(rankingItemTable)
                        .where(
                            eq(rankingItemTable.slugId, fixture.second.slugId),
                        ),
                );
                expect(removed.currentContentId).toBeNull();
                expect(
                    await db
                        .select()
                        .from(rankingItemContentTable)
                        .where(
                            eq(
                                rankingItemContentTable.rankingItemId,
                                removed.id,
                            ),
                        ),
                ).toHaveLength(1);
                const config = firstRow(
                    await db
                        .select()
                        .from(rankingConversationConfigTable)
                        .where(
                            eq(
                                rankingConversationConfigTable.id,
                                fixture.config.id,
                            ),
                        ),
                );
                expect(config.itemCount).toBe(2);
                expect(config.totalItemCount).toBe(2);
            } else {
                const removed = firstRow(
                    await db
                        .select()
                        .from(opinionTable)
                        .where(eq(opinionTable.slugId, fixture.second.slugId)),
                );
                expect(removed.currentContentId).toBeNull();
                expect(
                    await db
                        .select()
                        .from(opinionContentTable)
                        .where(eq(opinionContentTable.opinionId, removed.id)),
                ).toHaveLength(1);
                const changed = firstRow(
                    await db
                        .select()
                        .from(opinionTable)
                        .where(eq(opinionTable.slugId, fixture.first.slugId)),
                );
                const versions = await db
                    .select()
                    .from(opinionContentTable)
                    .where(eq(opinionContentTable.opinionId, changed.id));
                expect(versions).toHaveLength(2);
                expect(
                    versions.find(
                        (version) => version.id === changed.currentContentId,
                    ),
                ).toMatchObject({ isEdited: true, editedByUserId: OWNER });
            }
        },
    );

    it("rejects stale, cross-conversation, and duplicate edits before applying details or deletions", async () => {
        const fixture = await seedFixture();
        for (const { sourceVersion, content, reason } of [
            {
                sourceVersion: randomUUID(),
                content: "Changed",
                reason: "seed_opinion_change_rejected",
            },
            {
                sourceVersion: fixture.first.sourceVersion,
                content: fixture.second.content,
                reason: "invalid_seed_opinion",
            },
        ]) {
            expect(
                await save({
                    ...fixture.request,
                    conversationTitle: "Must not apply",
                    seedOpinionChanges: [
                        {
                            action: "edit",
                            slugId: fixture.first.slugId,
                            sourceVersion,
                            content,
                        },
                    ],
                }),
            ).toMatchObject({ success: false, reason });
        }
        const other = await createConversation();
        expect(
            await save({
                ...other.request,
                seedOpinionChanges: [
                    {
                        action: "delete",
                        slugId: fixture.first.slugId,
                        sourceVersion: fixture.first.sourceVersion,
                    },
                ],
            }),
        ).toMatchObject({
            success: false,
            reason: "seed_opinion_change_rejected",
            changeFailure: "not_found",
        });
        const unchanged = await readForEdit(fixture.conversation.slugId);
        expect(unchanged.success && unchanged.conversationTitle).toBe(
            "Original title",
        );
        expect(unchanged.success && unchanged.seedOpinions).toHaveLength(2);
    });

    it("reports voted seeds as uneditable and rejects changes atomically while allowing soft-deletion", async () => {
        const fixture = await seedFixture();
        const { vote, content } = await addAgreement({
            slugId: fixture.first.slugId,
            authorId: STRANGER,
        });
        const edit = await readForEdit(fixture.conversation.slugId);
        expect(
            edit.success &&
                edit.seedOpinions.find(
                    (seed) => seed.slugId === fixture.first.slugId,
                )?.editing.allowed,
        ).toBe(false);
        expect(
            await save({
                ...fixture.request,
                conversationTitle: "Must not apply",
                seedOpinionChanges: [
                    {
                        action: "delete",
                        slugId: fixture.second.slugId,
                        sourceVersion: fixture.second.sourceVersion,
                    },
                    {
                        action: "edit",
                        slugId: fixture.first.slugId,
                        sourceVersion: fixture.first.sourceVersion,
                        content: "Rewritten voted seed",
                    },
                ],
            }),
        ).toMatchObject({
            success: false,
            reason: "seed_opinion_change_rejected",
            changeFailure: "has_votes",
            seedOpinionSlugId: fixture.first.slugId,
        });
        expect(
            firstRow(
                await db
                    .select()
                    .from(opinionTable)
                    .where(eq(opinionTable.slugId, fixture.second.slugId)),
            ).currentContentId,
        ).not.toBeNull();
        expect(
            (
                await save({
                    ...fixture.request,
                    seedOpinionChanges: [
                        {
                            action: "delete",
                            slugId: fixture.first.slugId,
                            sourceVersion: fixture.first.sourceVersion,
                        },
                    ],
                })
            ).success,
        ).toBe(true);
        expect(
            firstRow(
                await db
                    .select()
                    .from(voteTable)
                    .where(eq(voteTable.id, vote.id)),
            ).currentContentId,
        ).toBe(content.id);
    });

    it("rolls back details, additions, edits and deletions when translation scheduling fails", async () => {
        const fixture = await seedFixture();
        const failure = vi
            .spyOn(
                translations,
                "createEagerContentTranslationWorkForKnownConversation",
            )
            .mockRejectedValueOnce(new Error("translation unavailable"));
        try {
            await expect(
                save({
                    ...fixture.request,
                    conversationTitle: "Changed title",
                    newSeedOpinionList: ["Third seed", "Fourth seed"],
                    seedOpinionChanges: [
                        {
                            action: "edit",
                            slugId: fixture.first.slugId,
                            sourceVersion: fixture.first.sourceVersion,
                            content: "Draft edit",
                        },
                        {
                            action: "delete",
                            slugId: fixture.second.slugId,
                            sourceVersion: fixture.second.sourceVersion,
                        },
                    ],
                }),
            ).rejects.toThrow("translation unavailable");
        } finally {
            failure.mockRestore();
        }

        expect(await storedConversation(fixture.conversation.id)).toMatchObject(
            { currentContentId: fixture.content.id },
        );
        expect(await readForEdit(fixture.conversation.slugId)).toMatchObject({
            success: true,
            conversationTitle: fixture.content.title,
            seedOpinions: [fixture.first, fixture.second],
        });
        expect(
            await db
                .select()
                .from(opinionTable)
                .where(
                    eq(opinionTable.conversationId, fixture.conversation.id),
                ),
        ).toHaveLength(2);
    });

    it("rejects an old revision even when the statement text has returned to its original value", async () => {
        const fixture = await seedFixture();
        expect(
            (
                await save({
                    ...fixture.request,
                    seedOpinionChanges: [
                        {
                            action: "edit",
                            slugId: fixture.first.slugId,
                            sourceVersion: fixture.first.sourceVersion,
                            content: "Temporary edit",
                        },
                    ],
                })
            ).success,
        ).toBe(true);
        const changed = await readForEdit(fixture.conversation.slugId);
        if (!changed.success) throw new Error("Missing changed fixture");
        const temporary = firstRow(changed.seedOpinions);
        expect(
            (
                await save({
                    ...fixture.request,
                    seedOpinionChanges: [
                        {
                            action: "edit",
                            slugId: temporary.slugId,
                            sourceVersion: temporary.sourceVersion,
                            content: fixture.first.content,
                        },
                    ],
                })
            ).success,
        ).toBe(true);
        expect(
            await save({
                ...fixture.request,
                seedOpinionChanges: [
                    {
                        action: "delete",
                        slugId: fixture.first.slugId,
                        sourceVersion: fixture.first.sourceVersion,
                    },
                ],
            }),
        ).toMatchObject({
            success: false,
            reason: "seed_opinion_change_rejected",
            changeFailure: "version_conflict",
        });
    });

    it("reports hidden statements as restricted and prevents edits or publication via conversion", async () => {
        const fixture = await seedFixture();
        const opinion = firstRow(
            await db
                .select()
                .from(opinionTable)
                .where(eq(opinionTable.slugId, fixture.first.slugId)),
        );
        await db.insert(opinionModerationTable).values({
            opinionId: opinion.id,
            authorId: OWNER,
            moderationAction: "hide",
            moderationReason: "spam",
        });

        expect(
            await save({
                ...fixture.request,
                expectedConversationTypeConfig: configs.polis,
                conversationTypeConfig: configs.pairwise,
            }),
        ).toMatchObject({ success: false, reason: "conversation_type_fixed" });
        expect(
            await db
                .select()
                .from(rankingItemTable)
                .where(
                    eq(
                        rankingItemTable.conversationId,
                        fixture.conversation.id,
                    ),
                ),
        ).toEqual([]);
        const editable = await readForEdit(fixture.conversation.slugId);
        expect(
            editable.success &&
                editable.seedOpinions.find(
                    (seed) => seed.slugId === fixture.first.slugId,
                )?.editing,
        ).toEqual({ allowed: false, reason: "not_allowed" });
        expect(
            await save({
                ...fixture.request,
                seedOpinionChanges: [
                    {
                        action: "edit",
                        slugId: fixture.first.slugId,
                        sourceVersion: fixture.first.sourceVersion,
                        content: "Hidden edit",
                    },
                ],
            }),
        ).toMatchObject({
            success: false,
            reason: "seed_opinion_change_rejected",
            changeFailure: "not_allowed",
        });
    });

    it("does not add a database round trip per statement when loading edit permissions", async () => {
        const fixture = await seedFixture();
        const queryLogger = vi.fn();
        const measuredDb = drizzle({
            client,
            logger: { logQuery: queryLogger },
        });
        await getConversationForEdit({
            db: measuredDb,
            userId: OWNER,
            conversationSlugId: fixture.conversation.slugId,
        });
        const twoStatementQueries = queryLogger.mock.calls.length;
        expect(
            (
                await save({
                    ...fixture.request,
                    newSeedOpinionList: ["Third", "Fourth", "Fifth", "Sixth"],
                })
            ).success,
        ).toBe(true);
        queryLogger.mockClear();
        await getConversationForEdit({
            db: measuredDb,
            userId: OWNER,
            conversationSlugId: fixture.conversation.slugId,
        });
        expect(queryLogger.mock.calls).toHaveLength(twoStatementQueries);
    });

    it("requires explicit edit permissions and bounds Mapping change batches at the API boundary", async () => {
        expect(
            Dto.editableConversationSeedOpinion.safeParse({
                slugId: "seedtest",
                content: "Text",
                sourceVersion: randomUUID(),
            }).success,
        ).toBe(false);
        const { request } = await createConversation({});
        const batch = {
            ...request,
            seedOpinionChanges: Array.from({ length: 51 }, () => ({
                action: "delete",
                slugId: "seedtest",
                sourceVersion: randomUUID(),
            })),
        };
        expect(Dto.updateConversationRequest.safeParse(batch).success).toBe(
            false,
        );
        expect(
            Dto.updateConversationRequest.safeParse({
                ...batch,
                conversationTypeConfig: configs.pairwise,
            }).success,
        ).toBe(true);
    });

    it("sanitizes edits through the normal statement rich-text boundary", async () => {
        const fixture = await seedFixture();
        expect(
            (
                await save({
                    ...fixture.request,
                    seedOpinionChanges: [
                        {
                            action: "edit",
                            slugId: fixture.first.slugId,
                            sourceVersion: fixture.first.sourceVersion,
                            content:
                                '<p>Safe text<script>alert(1)</script><img src="x" onerror="alert(1)"></p>',
                        },
                    ],
                })
            ).success,
        ).toBe(true);
        const edited = await readForEdit(fixture.conversation.slugId);
        expect(edited.success && firstRow(edited.seedOpinions).content).toBe(
            "<p>Safe text</p>",
        );
    });

    it("resolves each seed language once with bounded concurrency on addition and edit", async () => {
        const { request } = await createConversation();
        const seeds = Array.from({ length: 7 }, (_, i) => `Seed ${String(i)}`);
        let active = 0;
        let maximumActive = 0;
        const detector = vi
            .spyOn(contentLanguages, "resolveContentLanguageMetadata")
            .mockImplementation(async () => {
                active += 1;
                maximumActive = Math.max(maximumActive, active);
                await new Promise((resolve) => setTimeout(resolve, 5));
                active -= 1;
                return {
                    sourceLanguageCode: "en",
                    sourceRawLanguageCode: "en",
                    sourceLanguageProvider: "lingua",
                    sourceLanguageConfidence: 1,
                };
            });
        try {
            expect(
                await save({ ...request, newSeedOpinionList: seeds }),
            ).toMatchObject({ success: true });
            expect(detector).toHaveBeenCalledTimes(7);
            expect(maximumActive).toBeGreaterThan(1);
            expect(maximumActive).toBeLessThanOrEqual(5);
            const editable = await readForEdit(request.conversationSlugId);
            if (!editable.success) throw new Error("Missing editable fixture");
            detector.mockClear();
            maximumActive = 0;
            expect(
                await save({
                    ...request,
                    seedOpinionChanges: editable.seedOpinions.map(
                        ({ slugId, sourceVersion, content }) => ({
                            action: "edit",
                            slugId,
                            sourceVersion,
                            content: `${content} edited`,
                        }),
                    ),
                }),
            ).toMatchObject({ success: true });
            expect(detector).toHaveBeenCalledTimes(7);
            expect(maximumActive).toBeGreaterThan(1);
            expect(maximumActive).toBeLessThanOrEqual(5);
        } finally {
            detector.mockRestore();
        }
    });

    it("rejects the entire save when a buffered vote exists before staging an edit", async () => {
        const fixture = await seedFixture();
        const voteBuffer = createVoteBufferMock();
        voteBuffer.hasBlockingVotes.mockResolvedValueOnce(true);
        expect(
            await updateConversation({
                db,
                userId: OWNER,
                voteBuffer,
                data: {
                    ...fixture.request,
                    conversationTitle: "Must not apply",
                    seedOpinionChanges: [
                        {
                            action: "edit",
                            slugId: fixture.first.slugId,
                            sourceVersion: fixture.first.sourceVersion,
                            content: "Changed while voting",
                        },
                        {
                            action: "delete",
                            slugId: fixture.second.slugId,
                            sourceVersion: fixture.second.sourceVersion,
                        },
                    ],
                },
            }),
        ).toMatchObject({
            success: false,
            reason: "seed_opinion_change_rejected",
            changeFailure: "has_votes",
        });
        const unchanged = await readForEdit(fixture.conversation.slugId);
        expect(unchanged.success && unchanged.conversationTitle).toBe(
            "Original title",
        );
        expect(
            unchanged.success &&
                unchanged.seedOpinions.map((seed) => seed.content),
        ).toEqual(["First seed", "Second seed"]);
    });

    it("reopens a backfilled comparison document and replaces its entire content on edit", async () => {
        const fixture = await seedFixture({ ranking: true });
        const { slugId, sourceVersion } = fixture.first;
        const document =
            "<div><strong>Proposal</strong></div><p>Old details</p>";
        await db
            .update(rankingItemContentTable)
            .set({
                title: "Proposal",
                body: "<p>Old details</p>",
                bodyPlainText: "Old details",
                content: document,
                contentPlainText: "Proposal\n\nOld details",
            })
            .where(eq(rankingItemContentTable.publicId, sourceVersion));
        const read = () => readForEdit(fixture.conversation.slugId);
        const edit = (content: string) =>
            save({
                ...fixture.request,
                seedOpinionChanges: [
                    { action: "edit", slugId, sourceVersion, content },
                ],
            });
        expect(await read()).toMatchObject({
            seedOpinions: [
                { slugId, sourceVersion, content: document },
                fixture.second,
            ],
        });
        expect((await edit(document)).success).toBe(true);
        const replacement = `<p>${"😀".repeat(500)}</p>`;
        expect((await edit(replacement)).success).toBe(true);
        const updated = await read();
        if (!updated.success) throw new Error("Failed to read edited seed");
        const current = firstRow(updated.seedOpinions);
        expect(current).toMatchObject({ slugId, content: replacement });
        expect(current.sourceVersion).not.toBe(sourceVersion);
        const stored = firstRow(
            await db
                .select()
                .from(rankingItemContentTable)
                .where(
                    eq(rankingItemContentTable.publicId, current.sourceVersion),
                ),
        );
        expect(stored).toMatchObject({
            content: replacement,
            contentPlainText: "😀".repeat(500),
            body: null,
        });
        await db
            .update(rankingItemTable)
            .set({ accountHiddenAt: new Date() })
            .where(eq(rankingItemTable.slugId, slugId));
        expect(await read()).toMatchObject({ seedOpinions: [fixture.second] });
        expect(
            await save({
                ...fixture.request,
                seedOpinionChanges: [
                    {
                        action: "edit",
                        slugId,
                        sourceVersion: current.sourceVersion,
                        content: "Hidden",
                    },
                ],
            }),
        ).toMatchObject({
            success: false,
            reason: "seed_opinion_change_rejected",
            changeFailure: "not_found",
        });
    });

    it("blocks ranked edits for valid votes but allows them after the voter deletes their account", async () => {
        const fixture = await seedFixture({ ranking: true });
        const result = firstRow(
            await db
                .insert(comparisonResponseTable)
                .values({
                    participantId: STRANGER,
                    conversationId: fixture.conversation.id,
                    comparisons: [],
                })
                .returning(),
        );
        await db.insert(comparisonAnswerTable).values({
            comparisonResponseId: result.id,
            position: 0,
            bestSlugId: fixture.first.slugId,
            worstSlugId: fixture.second.slugId,
            candidateSet: [fixture.first.slugId, fixture.second.slugId],
        });
        const edit = await readForEdit(fixture.conversation.slugId);
        expect(
            edit.success &&
                edit.seedOpinions.every((seed) => !seed.editing.allowed),
        ).toBe(true);
        expect(
            await save({
                ...fixture.request,
                seedOpinionChanges: [
                    {
                        action: "edit",
                        slugId: fixture.first.slugId,
                        sourceVersion: fixture.first.sourceVersion,
                        content: "Rewritten ranked seed",
                    },
                ],
            }),
        ).toMatchObject({
            success: false,
            reason: "seed_opinion_change_rejected",
            changeFailure: "has_votes",
        });
        await db
            .update(userTable)
            .set({ isDeleted: true })
            .where(eq(userTable.id, STRANGER));
        try {
            const afterDeletion = await readForEdit(
                fixture.conversation.slugId,
            );
            expect(
                afterDeletion.success &&
                    afterDeletion.seedOpinions.every(
                        (seed) => seed.editing.allowed,
                    ),
            ).toBe(true);
            expect(
                (
                    await save({
                        ...fixture.request,
                        seedOpinionChanges: [
                            {
                                action: "edit",
                                slugId: fixture.first.slugId,
                                sourceVersion: fixture.first.sourceVersion,
                                content: "Rewritten ranked seed",
                            },
                        ],
                    })
                ).success,
            ).toBe(true);
        } finally {
            await db
                .update(userTable)
                .set({ isDeleted: false })
                .where(eq(userTable.id, STRANGER));
        }
    });

    it("keeps the content version unchanged when adding seeds to a conversation without a body", async () => {
        const { request, conversation, content } = await createConversation({
            absentBody: true,
        });
        expect(
            (await save({ ...request, newSeedOpinionList: ["A new seed"] }))
                .success,
        ).toBe(true);
        expect(
            (await storedConversation(conversation.id)).currentContentId,
        ).toBe(content.id);
        expect(
            firstRow(
                await db
                    .select({ count: count() })
                    .from(conversationContentTable)
                    .where(
                        eq(
                            conversationContentTable.conversationId,
                            conversation.id,
                        ),
                    ),
            ).count,
        ).toBe(1);
    });

    it("saves details without requiring new statements and rejects empty additions atomically", async () => {
        const { request, conversation } = await createConversation();
        expect(
            (await save({ ...request, conversationTitle: "Details only" }))
                .success,
        ).toBe(true);
        expect(
            await save({
                ...request,
                conversationTitle: "Invalid update",
                newSeedOpinionList: ["<p></p>"],
            }),
        ).toMatchObject({
            success: false,
            reason: "invalid_seed_opinion",
            seedOpinionFailure: { index: 0, reason: "plain_text_empty" },
        });
        const current = firstRow(
            await db
                .select({ title: conversationContentTable.title })
                .from(conversationTable)
                .innerJoin(
                    conversationContentTable,
                    eq(
                        conversationContentTable.id,
                        conversationTable.currentContentId,
                    ),
                )
                .where(eq(conversationTable.id, conversation.id)),
        );
        expect(current.title).toBe("Details only");
        expect(
            Dto.updateConversationRequest.safeParse({
                ...request,
                seedOpinions: [{ slugId: "oldseed1", content: "Changed" }],
            }).success,
        ).toBe(false);
    });

    it("returns the committed statement when its automatic agreement cannot be queued", async () => {
        const original = await createConversation();
        const voteBuffer = createVoteBufferMock();
        voteBuffer.add.mockRejectedValue(new Error("Cache unavailable"));
        const result = await postNewOpinion({
            db,
            normalizedContent: {
                html: "<p>Committed statement</p>",
                plainText: "Committed statement",
            },
            conversationSlugId: original.conversation.slugId,
            now: new Date(),
            isSeed: false,
            voteBuffer,
            conversationMetadata: {
                conversationId: original.conversation.id,
                conversationContentId: original.content.id,
                conversationAuthorId: OWNER,
            },
        });
        expect(result.success).toBe(true);
        expect(voteBuffer.add).toHaveBeenCalledOnce();
        expect(
            firstRow(
                await db
                    .select()
                    .from(polisConversationConfigTable)
                    .where(
                        eq(polisConversationConfigTable.id, original.config.id),
                    ),
            ),
        ).toMatchObject({
            analysisDataGeneration: 1,
            analysisInvalidationGeneration: 0,
        });
        expect(
            await db
                .select()
                .from(opinionTable)
                .where(
                    eq(opinionTable.conversationId, original.conversation.id),
                ),
        ).toHaveLength(1);
    });

    it("appends new seeds without altering existing content or votes", async () => {
        const original = await createConversation();
        const oldSeed = await postNewOpinion({
            db,
            normalizedContent: {
                html: "<p>Existing seed</p>",
                plainText: "Existing seed",
            },
            conversationSlugId: original.conversation.slugId,
            now: new Date(),
            isSeed: true,
            conversationMetadata: {
                conversationId: original.conversation.id,
                conversationContentId: original.content.id,
                conversationAuthorId: OWNER,
            },
        });
        const { opinion, vote, content } = await addAgreement({
            slugId: oldSeed.opinionSlugId,
            authorId: OWNER,
        });
        const result = await save({
            ...original.request,
            newSeedOpinionList: ["<p>New <strong>seed</strong></p>"],
        });

        expect(result).toMatchObject({
            success: true,
            addedOpinions: [{ numAgrees: 0 }],
        });
        expect(
            await db
                .select()
                .from(opinionTable)
                .where(eq(opinionTable.id, opinion.id)),
        ).toEqual([opinion]);
        expect(
            await db
                .select()
                .from(voteTable)
                .where(eq(voteTable.opinionId, opinion.id)),
        ).toMatchObject([{ id: vote.id, currentContentId: content.id }]);
        expect(await readForEdit(original.conversation.slugId)).toMatchObject({
            success: true,
            canAddSeedOpinions: true,
            seedOpinions: [
                { content: "<p>Existing seed</p>" },
                { content: "<p>New <strong>seed</strong></p>" },
            ],
        });
    });

    it("rejects duplicate concurrent saves without inserting twice", async () => {
        const { request, conversation } = await createConversation();
        const results = await Promise.all([
            save({ ...request, newSeedOpinionList: ["One seed"] }),
            save({ ...request, newSeedOpinionList: ["<p>ONE SEED</p>"] }),
        ]);
        expect(results.filter((result) => result.success)).toHaveLength(1);
        expect(results.find((result) => !result.success)).toMatchObject({
            reason: "invalid_seed_opinion",
            seedOpinionFailure: { index: 0, reason: "duplicate" },
        });
        expect(
            firstRow(
                await db
                    .select({ count: count() })
                    .from(opinionTable)
                    .where(eq(opinionTable.conversationId, conversation.id)),
            ).count,
        ).toBe(1);
    });

    it.each([false, true])(
        "allows only seed removals while closed (ranking=%s)",
        async (ranking) => {
            const { request, conversation, first } = await seedFixture({
                ranking,
            });
            await db
                .update(conversationTable)
                .set({ isClosed: true })
                .where(eq(conversationTable.id, conversation.id));
            const legacy = await readForEdit(conversation.slugId);
            expect(legacy).toMatchObject({
                success: true,
                canAddSeedOpinions: false,
            });
            expect(legacy).not.toHaveProperty("canRemoveSeedOpinions");
            const editor = await getConversationForEdit({
                db,
                userId: OWNER,
                conversationSlugId: conversation.slugId,
                includeSeedRemovalPermission: true,
            });
            expect(editor).toMatchObject({
                canAddSeedOpinions: false,
                canRemoveSeedOpinions: true,
                seedOpinions: [
                    { editing: { allowed: false } },
                    { editing: { allowed: false } },
                ],
            });
            const { slugId, sourceVersion } = first;
            expect(
                await save({
                    ...request,
                    newSeedOpinionList: ["Prepared for later"],
                }),
            ).toMatchObject({
                success: false,
                reason: "seed_opinions_not_allowed",
            });
            expect(
                await save({
                    ...request,
                    seedOpinionChanges: [
                        {
                            action: "edit",
                            slugId,
                            sourceVersion,
                            content: "New wording",
                        },
                    ],
                }),
            ).toMatchObject({
                success: false,
                reason: "seed_opinions_not_allowed",
            });
            expect(
                await save({
                    ...request,
                    seedOpinionChanges: [
                        { action: "delete", slugId, sourceVersion },
                    ],
                }),
            ).toMatchObject({ success: true });
            expect((await storedConversation(conversation.id)).isClosed).toBe(
                true,
            );
        },
    );

    it("protects a management edit from stale and unversioned Vue saves while allowing unrelated changes", async () => {
        const { request, content } = await createConversation();
        const { conversationSlugId } = request;
        const scope = { db, userId: OWNER };
        expect(await readForEdit(conversationSlugId)).not.toHaveProperty("sourceVersion");
        const editor = await getConversationForEdit({
            ...scope,
            conversationSlugId,
            includeSourceVersion: true,
        });
        if (!editor.success) throw new Error("Missing editor");
        expect(editor.sourceVersion).toBe(content.publicId);
        await savePublishedActivity({
            ...scope,
            voteBuffer: createVoteBufferMock(),
            valkey: undefined,
            scheduleTranslations: vi.fn(),
            request: {
                conversationSlugId,
                saveId: randomUUID(),
                method: "polis",
                setup: {
                    conversationTitle: "Management title",
                    description: {
                        expectedSourceVersion: content.publicId,
                        conversationBody: "<p>Management body</p>",
                    },
                },
            },
        });
        const stale = {
            ...request,
            expectedSourceVersion: editor.sourceVersion,
            isIndexed: !request.isIndexed,
            editIntent: { title: true, body: false, participationMode: false },
            conversationTitle: "Vue title",
        };
        await expect(save(stale)).rejects.toMatchObject({ statusCode: 409 });
        await expect(save({
            ...request,
            expectedSourceVersion: undefined,
        })).rejects.toMatchObject({ statusCode: 409 });
        expect(await readForEdit(conversationSlugId)).toMatchObject({
            isIndexed: request.isIndexed,
        });
        expect(await save({
            ...stale,
            editIntent: { ...stale.editIntent, title: false },
        })).toMatchObject({ success: true });
        expect(await readForEdit(conversationSlugId)).toMatchObject({
            isIndexed: !request.isIndexed,
            conversationTitle: "Management title",
            conversationBody: "<p>Management body</p>",
        });
    });

    it("confirms only the original published save after another edit and rolls back a reused receipt", async () => {
        const { conversation, content, config } = await createConversation();
        const generation = async () =>
            firstRow(
                await db
                    .select({
                        value: polisConversationConfigTable.analysisDataGeneration,
                    })
                    .from(polisConversationConfigTable)
                    .where(eq(polisConversationConfigTable.id, config.id)),
            ).value;
        const scope = { db, userId: OWNER };
        const conversationSlugId = conversation.slugId;
        const first = randomUUID();
        const legacy = randomUUID();
        await db.insert(mappingSetupSaveTable).values({
            saveId: legacy,
            conversationId: conversation.id,
            userId: OWNER,
        });
        const confirm = (saveId: string) =>
            publishedActivitySaveOutcome({
                ...scope,
                request: { conversationSlugId, saveId },
            });
        const rename = ({
            saveId,
            title,
            version = content.publicId,
        }: {
            saveId: string;
            title: string;
            version?: string;
        }) =>
            savePublishedActivity({
                ...scope,
                voteBuffer: createVoteBufferMock(),
                valkey: undefined,
                scheduleTranslations: vi.fn(),
                request: {
                    conversationSlugId,
                    saveId,
                    method: "polis",
                    setup: {
                        conversationTitle: title,
                        description: {
                            expectedSourceVersion: version,
                            conversationBody: content.body,
                        },
                    },
                },
            });
        expect(await confirm(first)).toEqual({ saved: false });
        expect(await confirm(legacy)).toEqual({ saved: true });
        await expect(
            rename({ saveId: legacy, title: "Duplicate" }),
        ).rejects.toMatchObject({ statusCode: 409 });
        const before = await generation();
        await rename({ saveId: first, title: "First edit" });
        const edited = await generation();
        expect(edited).toBeGreaterThan(before);
        const stale = randomUUID();
        await expect(
            rename({ saveId: stale, title: "Stale edit" }),
        ).rejects.toMatchObject({ statusCode: 409 });
        const { version } = firstRow(
            await db
                .select({ version: conversationContentTable.publicId })
                .from(conversationTable)
                .innerJoin(
                    conversationContentTable,
                    eq(
                        conversationContentTable.id,
                        conversationTable.currentContentId,
                    ),
                )
                .where(eq(conversationTable.id, conversation.id)),
        );
        await expect(
            rename({ saveId: first, title: "Reused ID", version }),
        ).rejects.toMatchObject({ statusCode: 409 });
        await rename({ saveId: randomUUID(), title: "First edit", version });
        expect(await generation()).toBe(edited);
        await rename({ saveId: randomUUID(), title: "Later edit", version });
        expect(await confirm(stale)).toEqual({ saved: false });
        expect(await confirm(first)).toEqual({ saved: true });
        expect(await readForEdit(conversationSlugId)).toMatchObject({
            conversationTitle: "Later edit",
        });
    });

    it("rejects a published Setup batch containing a closed addition without saving its title", async () => {
        const { conversation, content } = await createConversation({
            closed: true,
        });
        await expect(
            savePublishedActivity({
                db,
                userId: OWNER,
                voteBuffer: createVoteBufferMock(),
                valkey: undefined,
                scheduleTranslations: vi.fn(),
                request: {
                    conversationSlugId: conversation.slugId,
                    saveId: randomUUID(),
                    method: "polis",
                    setup: {
                        conversationTitle: "Staged replacement",
                        description: {
                            expectedSourceVersion: content.publicId,
                            conversationBody: content.body,
                        },
                        newSeedOpinionList: ["Needs reopening"],
                    },
                },
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        const editable = await readForEdit(conversation.slugId);
        expect(editable).toMatchObject({
            success: true,
            conversationTitle: "Original title",
            seedOpinions: [],
        });
    });

    it("withholds published seed suggestions when the Mapping closes during generation", async () => {
        const { conversation, content } = await createConversation();
        const suggestions = createPublishedMappingSeedSuggestionService({
            db,
            suggestions: {
                async generate() {
                    await db
                        .update(conversationTable)
                        .set({ isClosed: true })
                        .where(eq(conversationTable.id, conversation.id));
                    return {
                        success: true,
                        response: {
                            generationId: randomUUID(),
                            confident: false,
                            tip: "Add detail to the description",
                        },
                    };
                },
                recordAcceptance: vi.fn(),
            },
        });
        await expect(
            suggestions.generate({
                userId: OWNER,
                request: {
                    conversationSlugId: conversation.slugId,
                    expectedSourceVersion: content.publicId,
                    existingStatements: [],
                },
                turnstileToken: undefined,
                signal: new AbortController().signal,
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
    });

    it("enforces editor permissions and locking", async () => {
        const { request, conversation } = await createConversation();
        await expect(
            requireConversationCapabilityBySlug({
                db,
                userId: STRANGER,
                conversationSlugId: conversation.slugId,
                capability: "conversation_edit",
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
        await db.insert(conversationModerationTable).values({
            conversationId: conversation.id,
            authorId: OWNER,
            moderationAction: "lock",
            moderationReason: "spam",
        });
        expect(
            await save({ ...request, newSeedOpinionList: ["Locked"] }),
        ).toMatchObject({ success: false, reason: "conversation_locked" });
    });

    it("retains an oversized GitHub issue and its version on sync replay", async () => {
        const { conversation } = await createConversation({
            method: "bws",
            sourceManaged: true,
        });
        const sync = (body: string) =>
            syncGitHubIssues({
                db,
                conversationSlugId: conversation.slugId,
                requestingUserId: OWNER,
                githubClient: {
                    listIssues: () =>
                        Promise.resolve([
                            {
                                number: 1,
                                title: "Roadmap & \u202Escope",
                                body,
                                state: "open",
                                stateReason: null,
                                htmlUrl:
                                    "https://github.com/test/repository/issues/1",
                                labels: ["priority"],
                                assignees: [],
                                milestone: null,
                            },
                        ]),
                },
            });
        const read = async () => {
            const edit = await readForEdit(conversation.slugId);
            if (!edit.success) throw new Error("Missing GitHub fixture");
            return firstRow(edit.seedOpinions);
        };
        const body = "a".repeat(6000);
        expect(await sync(body)).toEqual({ created: 1, updated: 0 });
        const first = await read();
        expect(first.content).toContain("<strong>Roadmap &amp; scope</strong>");
        expect(first.content).toContain(body);
        expect(first.editing.allowed).toBe(false);
        expect(await sync(body)).toEqual({ created: 0, updated: 1 });
        expect(await read()).toEqual(first);
        await sync("Changed details");
        const updated = await read();
        expect(updated.slugId).toBe(first.slugId);
        expect(updated.sourceVersion).not.toBe(first.sourceVersion);
        expect(updated.content).toContain("Changed details");
    });

    it("marks manual ranking additions as seeds and protects source-managed lists", async () => {
        const manual = await seedFixture({ ranking: true });
        expect(
            await db
                .select({ isSeed: rankingItemTable.isSeed })
                .from(rankingItemTable)
                .where(
                    eq(rankingItemTable.conversationId, manual.conversation.id),
                ),
        ).toEqual([{ isSeed: true }, { isSeed: true }]);
        const linked = await createConversation({
            method: "bws",
            sourceManaged: true,
        });
        expect(
            await save({
                ...linked.request,
                newSeedOpinionList: ["Manual item"],
            }),
        ).toMatchObject({
            success: false,
            reason: "seed_opinions_not_allowed",
        });
    });
});
