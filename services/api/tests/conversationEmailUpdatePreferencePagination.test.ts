import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
    conversationContentTable,
    conversationEmailUpdateUserConversationPreferenceTable,
    conversationEmailUpdateUserProjectPreferenceTable,
    conversationTable,
    comparisonAnswerTable,
    comparisonResponseTable,
    opinionContentTable,
    opinionTable,
    organizationTable,
    organizationMembershipTable,
    polisConversationConfigTable,
    projectTable,
    projectContactTable,
    projectOrganizationOwnershipTable,
    userTable,
    voteContentTable,
    voteTable,
} from "../src/shared-backend/schema.js";
import {
    queryInitialPreferenceConversationPages,
    queryPreferenceConversationPage,
    queryPreferenceGroupPage,
} from "../src/service/conversationEmailUpdate.js";
import { readDbFixtureSql } from "./dbFixture.js";
import { createTestPostgres } from "./testPostgres.js";

process.env.TESTCONTAINERS_RYUK_DISABLED ??= "true";

const USER_ID = "00000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-08-26T12:00:00.000Z");

describe("conversation Email Update preference pagination", () => {
    const pg = createTestPostgres();
    let db: PostgresJsDatabase;
    let firstProjectId: number;
    let secondProjectId: number;
    let noProjectContainerId: number;
    let organizationId: number;

    beforeAll(async () => {
        const { client } = await pg.start({ max: 8 });
        db = drizzle({ client });
        await db.execute(
            sql.raw(
                readDbFixtureSql(
                    "conversation-email-update-preference-pagination.sql",
                ),
            ),
        );
        await db.insert(userTable).values({ id: USER_ID, username: "reader" });
        const organizations = await db
            .insert(organizationTable)
            .values({
                slug: "reader-organization",
                displayName: "Reader Organization",
                defaultLanguageCode: "en",
                directoryVisibility: "unlisted",
                isFullImagePath: false,
            })
            .returning({ id: organizationTable.id });
        const organization = organizations.at(0);
        if (organization === undefined) {
            throw new Error("Failed to seed organization");
        }
        organizationId = organization.id;
        const projects = await db
            .insert(projectTable)
            .values([
                {
                    slug: "first-project",
                    title: "First Project",
                    directoryVisibility: "listed",
                    conversationEmailUpdateDefaultEnabled: true,
                },
                {
                    slug: "second-project",
                    title: "Second Project",
                    directoryVisibility: "listed",
                    conversationEmailUpdateDefaultEnabled: true,
                },
                {
                    slug: "no-project-container",
                    title: "Private Container",
                    directoryVisibility: "unlisted",
                    conversationEmailUpdateDefaultEnabled: true,
                    autoProvisionedForOrganizationId: organization.id,
                },
            ])
            .returning({ id: projectTable.id });
        const firstProject = projects.at(0);
        const secondProject = projects.at(1);
        const noProjectContainer = projects.at(2);
        if (
            firstProject === undefined ||
            secondProject === undefined ||
            noProjectContainer === undefined
        ) {
            throw new Error("Failed to seed projects");
        }
        firstProjectId = firstProject.id;
        secondProjectId = secondProject.id;
        noProjectContainerId = noProjectContainer.id;
        await Promise.all([
            db.insert(projectOrganizationOwnershipTable).values({
                projectId: firstProject.id,
                organizationId: organization.id,
            }),
            db.insert(projectContactTable).values({
                projectId: firstProject.id,
                firstName: "Participant contact",
                email: "updates@example.com",
            }),
            db.insert(projectOrganizationOwnershipTable).values({
                projectId: noProjectContainer.id,
                organizationId: organization.id,
            }),
            db.insert(projectContactTable).values({
                projectId: noProjectContainer.id,
                firstName: "Private participant contact",
                email: "private-updates@example.com",
            }),
        ]);
        await db
            .insert(conversationEmailUpdateUserProjectPreferenceTable)
            .values({
                userId: USER_ID,
                projectId: firstProject.id,
                enabled: true,
                choiceAt: NOW,
                choiceSource: "settings",
            });
        const secondConversationId = await addConversation({
            projectId: secondProject.id,
            slugId: "second01",
            title: "Needle discussion",
        });
        const noProjectConversationId = await addConversation({
            projectId: noProjectContainer.id,
            slugId: "direct01",
            title: "Standalone discussion",
        });
        await addConversation({
            projectId: noProjectContainer.id,
            slugId: "private1",
            title: "Private undisclosed discussion",
        });
        const percentConversationId = await addConversation({
            projectId: firstProject.id,
            slugId: "percent1",
            title: "Literal % topic",
        });
        await db
            .insert(conversationEmailUpdateUserConversationPreferenceTable)
            .values([
                {
                    userId: USER_ID,
                    conversationId: secondConversationId,
                    enabled: true,
                    choiceAt: NOW,
                    choiceSource: "settings",
                },
                {
                    userId: USER_ID,
                    conversationId: noProjectConversationId,
                    enabled: true,
                    choiceAt: NOW,
                    choiceSource: "settings",
                },
                {
                    userId: USER_ID,
                    conversationId: percentConversationId,
                    enabled: true,
                    choiceAt: NOW,
                    choiceSource: "settings",
                },
            ]);
        for (let index = 1; index <= 12; index += 1) {
            await addConversation({
                projectId: firstProject.id,
                slugId: `child${String(index).padStart(3, "0")}`,
                title: `Child conversation ${String(index)}`,
            });
        }
    }, 120_000);

    afterAll(pg.stop, 120_000);

    async function addConversation({
        projectId,
        slugId,
        title,
    }: {
        projectId: number;
        slugId: string;
        title: string;
    }): Promise<number> {
        const configurations = await db
            .insert(polisConversationConfigTable)
            .values({})
            .returning({ id: polisConversationConfigTable.id });
        const configuration = configurations.at(0);
        if (configuration === undefined) {
            throw new Error("Failed to seed conversation configuration");
        }
        const conversations = await db
            .insert(conversationTable)
            .values({ projectId, slugId, polisConfigId: configuration.id })
            .returning({ id: conversationTable.id });
        const conversation = conversations.at(0);
        if (conversation === undefined) {
            throw new Error("Failed to seed conversation");
        }
        const contents = await db
            .insert(conversationContentTable)
            .values({ conversationId: conversation.id, title })
            .returning({ id: conversationContentTable.id });
        const content = contents.at(0);
        if (content === undefined) {
            throw new Error("Failed to seed conversation content");
        }
        await db
            .update(conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(conversationTable.id, conversation.id));
        return conversation.id;
    }

    async function addParticipation({
        userId,
        conversationId,
        kind,
    }: {
        userId: string;
        conversationId: number;
        kind: "vote" | "opinion" | "comparison";
    }): Promise<() => Promise<void>> {
        if (kind === "comparison") {
            const [result] = await db
                .insert(comparisonResponseTable)
                .values({
                    participantId: userId,
                    conversationId,
                    comparisons: [],
                })
                .returning({ id: comparisonResponseTable.id });
            await db.insert(comparisonAnswerTable).values({
                comparisonResponseId: result.id,
                position: 0,
                bestSlugId: "best0001",
                worstSlugId: "worst001",
                candidateSet: ["best0001", "worst001"],
                createdAt: NOW,
            });
            return async () => {
                await db
                    .update(comparisonAnswerTable)
                    .set({ deletedAt: NOW })
                    .where(
                        eq(
                            comparisonAnswerTable.comparisonResponseId,
                            result.id,
                        ),
                    );
            };
        }
        const conversations = await db
            .select({
                contentId: conversationTable.currentContentId,
            })
            .from(conversationTable)
            .where(eq(conversationTable.id, conversationId));
        const conversation = conversations.at(0);
        if (conversation?.contentId == null)
            throw new Error("Missing conversation content");
        const [opinion] = await db
            .insert(opinionTable)
            .values({
                slugId: randomUUID().slice(0, 8),
                authorId: kind === "opinion" ? userId : USER_ID,
                conversationId,
                createdAt: NOW,
            })
            .returning({ id: opinionTable.id });
        const [content] = await db
            .insert(opinionContentTable)
            .values({
                opinionId: opinion.id,
                conversationContentId: conversation.contentId,
                content: "A statement",
            })
            .returning({ id: opinionContentTable.id });
        await db
            .update(opinionTable)
            .set({ currentContentId: content.id })
            .where(eq(opinionTable.id, opinion.id));
        if (kind === "opinion") {
            return async () => {
                await db
                    .update(opinionTable)
                    .set({ currentContentId: null })
                    .where(eq(opinionTable.id, opinion.id));
            };
        }
        const [vote] = await db
            .insert(voteTable)
            .values({
                authorId: userId,
                opinionId: opinion.id,
            })
            .returning({ id: voteTable.id });
        const [voteContent] = await db
            .insert(voteContentTable)
            .values({
                voteId: vote.id,
                opinionContentId: content.id,
                vote: "agree",
                createdAt: NOW,
            })
            .returning({ id: voteContentTable.id });
        await db
            .update(voteTable)
            .set({ currentContentId: voteContent.id })
            .where(eq(voteTable.id, vote.id));
        return async () => {
            await db
                .update(voteTable)
                .set({ currentContentId: null })
                .where(eq(voteTable.id, vote.id));
        };
    }

    it("paginates project groups before the No Project group", async () => {
        const firstPage = await queryPreferenceGroupPage({
            db,
            userId: USER_ID,
            request: { mode: "browse", limit: 2 },
        });
        expect(firstPage).toMatchObject({
            success: true,
            groupKeys: [
                {
                    kind: "project",
                    projectId: firstProjectId,
                    projectSlug: "first-project",
                },
                {
                    kind: "project",
                    projectId: secondProjectId,
                    projectSlug: "second-project",
                },
            ],
        });
        if (!firstPage.success || firstPage.nextCursor === undefined)
            throw new Error("Expected a second preference page");

        await expect(
            queryPreferenceGroupPage({
                db,
                userId: USER_ID,
                request: {
                    mode: "browse",
                    limit: 2,
                    cursor: firstPage.nextCursor,
                },
            }),
        ).resolves.toEqual({
            success: true,
            groupKeys: [{ kind: "no_project" }],
            nextCursor: undefined,
        });
    });

    it("matches child titles and treats search metacharacters literally", async () => {
        await expect(
            queryPreferenceGroupPage({
                db,
                userId: USER_ID,
                request: { mode: "browse", limit: 20, search: "needle" },
            }),
        ).resolves.toEqual({
            success: true,
            groupKeys: [
                {
                    kind: "project",
                    projectId: secondProjectId,
                    projectSlug: "second-project",
                },
            ],
            nextCursor: undefined,
        });
        await expect(
            queryPreferenceGroupPage({
                db,
                userId: USER_ID,
                request: { mode: "browse", limit: 20, search: "%" },
            }),
        ).resolves.toEqual({
            success: true,
            groupKeys: [
                {
                    kind: "project",
                    projectId: firstProjectId,
                    projectSlug: "first-project",
                },
            ],
            nextCursor: undefined,
        });
    });

    it("searches No Project children but not the synthetic label", async () => {
        await expect(
            queryPreferenceGroupPage({
                db,
                userId: USER_ID,
                request: {
                    mode: "browse",
                    limit: 20,
                    search: "standalone",
                },
            }),
        ).resolves.toEqual({
            success: true,
            groupKeys: [{ kind: "no_project" }],
            nextCursor: undefined,
        });
        await expect(
            queryPreferenceGroupPage({
                db,
                userId: USER_ID,
                request: {
                    mode: "browse",
                    limit: 20,
                    search: "no project",
                },
            }),
        ).resolves.toEqual({
            success: true,
            groupKeys: [],
            nextCursor: undefined,
        });
    });

    it("rejects invalid and search-excluded cursors", async () => {
        await expect(
            queryPreferenceGroupPage({
                db,
                userId: USER_ID,
                request: { mode: "browse", limit: 20, cursor: "invalid" },
            }),
        ).resolves.toEqual({ success: false });
        const unfilteredPage = await queryPreferenceGroupPage({
            db,
            userId: USER_ID,
            request: { mode: "browse", limit: 1 },
        });
        expect(unfilteredPage.success).toBe(true);
        if (
            !unfilteredPage.success ||
            unfilteredPage.nextCursor === undefined
        ) {
            return;
        }
        await expect(
            queryPreferenceGroupPage({
                db,
                userId: USER_ID,
                request: {
                    mode: "browse",
                    limit: 20,
                    cursor: unfilteredPage.nextCursor,
                    search: "needle",
                },
            }),
        ).resolves.toEqual({ success: false });
    });

    it("paginates explicit conversations before inherited conversations", async () => {
        const group = {
            kind: "project",
            projectId: firstProjectId,
            projectSlug: "first-project",
        } satisfies Parameters<
            typeof queryPreferenceConversationPage
        >[0]["group"];
        const firstPage = await queryPreferenceConversationPage({
            db,
            userId: USER_ID,
            now: NOW,
            group,
            search: undefined,
            focusConversationSlugId: undefined,
            cursor: undefined,
        });
        expect(firstPage.success).toBe(true);
        if (!firstPage.success) return;
        expect(firstPage.rows).toHaveLength(10);
        expect(firstPage.rows[0]).toMatchObject({
            conversation_slug_id: "percent1",
            conversation_enabled: true,
        });
        expect(
            firstPage.rows
                .slice(1)
                .every((row) => row.conversation_enabled === undefined),
        ).toBe(true);
        expect(firstPage.nextCursor).toBeDefined();
        const cursor = firstPage.nextCursor;
        if (cursor === undefined) return;

        await expect(
            queryPreferenceConversationPage({
                db,
                userId: USER_ID,
                now: NOW,
                group: { kind: "no_project" },
                search: undefined,
                focusConversationSlugId: undefined,
                cursor,
            }),
        ).resolves.toEqual({ success: false });
        await expect(
            queryPreferenceConversationPage({
                db,
                userId: USER_ID,
                now: NOW,
                group,
                search: "needle",
                focusConversationSlugId: undefined,
                cursor,
            }),
        ).resolves.toEqual({ success: false });

        const secondPage = await queryPreferenceConversationPage({
            db,
            userId: USER_ID,
            now: NOW,
            group,
            search: undefined,
            focusConversationSlugId: undefined,
            cursor,
        });
        expect(secondPage.success).toBe(true);
        if (!secondPage.success) return;
        expect(secondPage.rows).toHaveLength(3);
        expect(secondPage.rows[0]?.conversation_slug_id).toBe("child010");
        expect(secondPage.nextCursor).toBeUndefined();
    });

    it("batches the same initial conversation page for every group", async () => {
        const groups = [
            {
                kind: "project",
                projectId: firstProjectId,
                projectSlug: "first-project",
            },
            {
                kind: "project",
                projectId: secondProjectId,
                projectSlug: "second-project",
            },
            { kind: "no_project" },
        ] satisfies Parameters<
            typeof queryInitialPreferenceConversationPages
        >[0]["groupKeys"];
        const batch = await queryInitialPreferenceConversationPages({
            db,
            userId: USER_ID,
            now: NOW,
            groupKeys: groups,
            search: undefined,
            focusConversationSlugId: undefined,
        });

        for (const group of groups) {
            const page = await queryPreferenceConversationPage({
                db,
                userId: USER_ID,
                now: NOW,
                group,
                search: undefined,
                focusConversationSlugId: undefined,
                cursor: undefined,
            });
            expect(page.success).toBe(true);
            if (!page.success) return;
            const scopeKind = group.kind;
            expect(
                batch.rows.filter(
                    (row) =>
                        row.scope_kind === scopeKind &&
                        (group.kind === "no_project" ||
                            row.project_id === group.projectId),
                ),
            ).toEqual(page.rows);
            const groupKey =
                group.kind === "project"
                    ? `project:${group.projectSlug}`
                    : "no-project";
            expect(batch.nextCursorByGroup.get(groupKey)).toBe(page.nextCursor);
        }
    });

    it("returns all valid children for a project-title search and exact focus", async () => {
        const group = {
            kind: "project",
            projectId: firstProjectId,
            projectSlug: "first-project",
        } satisfies Parameters<
            typeof queryPreferenceConversationPage
        >[0]["group"];
        const titleSearchPage = await queryPreferenceConversationPage({
            db,
            userId: USER_ID,
            now: NOW,
            group,
            search: "first project",
            focusConversationSlugId: undefined,
            cursor: undefined,
        });
        expect(titleSearchPage.success).toBe(true);
        if (!titleSearchPage.success) return;
        expect(titleSearchPage.rows).toHaveLength(10);

        const focusedPage = await queryPreferenceConversationPage({
            db,
            userId: USER_ID,
            now: NOW,
            group,
            search: undefined,
            focusConversationSlugId: "child012",
            cursor: undefined,
        });
        expect(focusedPage).toMatchObject({
            success: true,
            rows: [{ conversation_slug_id: "child012" }],
            nextCursor: undefined,
        });
    });

    it("unlisting preserves saved choices without exposing the project or sibling activities to strangers", async () => {
        await db.transaction(async (tx) => {
            await tx
                .update(projectTable)
                .set({ directoryVisibility: "unlisted" })
                .where(eq(projectTable.id, firstProjectId));
            const stranger = randomUUID();
            await tx
                .insert(userTable)
                .values({ id: stranger, username: "stranger" });
            const readGroups = (userId: string, search: string) =>
                queryPreferenceGroupPage({
                    db: tx,
                    now: NOW,
                    userId,
                    request: { mode: "browse", limit: 20, search },
                });
            expect(await readGroups(stranger, "First Project")).toMatchObject({
                groupKeys: [],
            });
            expect(
                await readGroups(stranger, "Child conversation"),
            ).toMatchObject({ groupKeys: [] });
            expect(await readGroups(USER_ID, "First Project")).toMatchObject({
                groupKeys: [{ kind: "project", projectId: firstProjectId }],
            });
            const page = await queryPreferenceConversationPage({
                db: tx,
                now: NOW,
                userId: USER_ID,
                group: {
                    kind: "project",
                    projectId: firstProjectId,
                    projectSlug: "first-project",
                },
                search: undefined,
                focusConversationSlugId: undefined,
                cursor: undefined,
            });
            expect(page).toMatchObject({
                rows: [{ conversation_slug_id: "percent1", available: true }],
            });
            await tx
                .update(projectTable)
                .set({ directoryVisibility: "listed" })
                .where(eq(projectTable.id, firstProjectId));
        });
    });

    it("only searches undisclosed No Project conversations available to the user", async () => {
        const request = {
            mode: "browse",
            limit: 20,
            search: "private undisclosed",
        } satisfies Parameters<typeof queryPreferenceGroupPage>[0]["request"];
        await expect(
            queryPreferenceGroupPage({
                db,
                userId: USER_ID,
                request,
                now: NOW,
            }),
        ).resolves.toEqual({
            success: true,
            groupKeys: [],
            nextCursor: undefined,
        });

        await db
            .update(conversationTable)
            .set({ isIndexed: false })
            .where(eq(conversationTable.slugId, "private1"));
        const focusedQuery = {
            db,
            userId: USER_ID,
            now: NOW,
            group: { kind: "no_project" },
            search: undefined,
            focusConversationSlugId: "private1",
            cursor: undefined,
        } satisfies Parameters<typeof queryPreferenceConversationPage>[0];
        const focusedBatchQuery = {
            db,
            userId: USER_ID,
            now: NOW,
            groupKeys: [focusedQuery.group],
            search: undefined,
            focusConversationSlugId: focusedQuery.focusConversationSlugId,
        } satisfies Parameters<
            typeof queryInitialPreferenceConversationPages
        >[0];
        const focusRequest = {
            mode: "focus",
            focus: { kind: "conversation", conversationSlugId: "private1" },
        } satisfies Parameters<typeof queryPreferenceGroupPage>[0]["request"];
        await expect(
            queryPreferenceGroupPage({
                db,
                userId: USER_ID,
                request: focusRequest,
                now: NOW,
            }),
        ).resolves.toMatchObject({ success: true, groupKeys: [] });
        await expect(
            queryPreferenceConversationPage(focusedQuery),
        ).resolves.toEqual({ success: true, rows: [], nextCursor: undefined });
        const inaccessibleBatch =
            await queryInitialPreferenceConversationPages(focusedBatchQuery);
        expect(inaccessibleBatch.rows).toEqual([]);
        expect(inaccessibleBatch.nextCursorByGroup.size).toBe(0);

        await db.insert(organizationMembershipTable).values({
            role: "admin",
            organizationId,
            userId: USER_ID,
        });
        await expect(
            queryPreferenceGroupPage({
                db,
                userId: USER_ID,
                request,
                now: NOW,
            }),
        ).resolves.toEqual({
            success: true,
            groupKeys: [],
            nextCursor: undefined,
        });
        await expect(
            queryPreferenceGroupPage({
                db,
                userId: USER_ID,
                request: focusRequest,
                now: NOW,
            }),
        ).resolves.toMatchObject({
            success: true,
            groupKeys: [{ kind: "no_project" }],
        });
        const expectedFocusedRows = [
            {
                conversation_slug_id: "private1",
                conversation_enabled: undefined,
                available: true,
            },
        ];
        await expect(
            queryPreferenceConversationPage(focusedQuery),
        ).resolves.toMatchObject({
            success: true,
            rows: expectedFocusedRows,
            nextCursor: undefined,
        });
        const focusedBatch =
            await queryInitialPreferenceConversationPages(focusedBatchQuery);
        expect(focusedBatch.rows).toMatchObject(expectedFocusedRows);
        expect(focusedBatch.nextCursorByGroup.size).toBe(0);
        await db
            .update(conversationTable)
            .set({ isIndexed: true })
            .where(eq(conversationTable.slugId, "private1"));
        await expect(
            queryPreferenceGroupPage({
                db,
                userId: USER_ID,
                request,
                now: NOW,
            }),
        ).resolves.toEqual({
            success: true,
            groupKeys: [],
            nextCursor: undefined,
        });
        await db
            .update(projectTable)
            .set({ directoryVisibility: "listed" })
            .where(eq(projectTable.id, noProjectContainerId));
        await expect(
            queryPreferenceGroupPage({
                db,
                userId: USER_ID,
                request,
                now: NOW,
            }),
        ).resolves.toEqual({
            success: true,
            groupKeys: [{ kind: "no_project" }],
            nextCursor: undefined,
        });
        const page = await queryPreferenceConversationPage({
            db,
            userId: USER_ID,
            now: NOW,
            group: { kind: "no_project" },
            search: request.search,
            focusConversationSlugId: undefined,
            cursor: undefined,
        });
        expect(page).toMatchObject({
            success: true,
            rows: [
                {
                    project_id: noProjectContainerId,
                    conversation_slug_id: "private1",
                    conversation_enabled: undefined,
                },
            ],
        });
    });

    it.each([
        { kind: "vote", scope: "project" },
        { kind: "opinion", scope: "project" },
        { kind: "comparison", scope: "project" },
        { kind: "vote", scope: "no_project" },
        { kind: "opinion", scope: "no_project" },
        { kind: "comparison", scope: "no_project" },
    ] satisfies {
        kind: "vote" | "opinion" | "comparison";
        scope: "project" | "no_project";
    }[])(
        "lists private $scope conversations after $kind participation without a saved preference",
        async ({ kind, scope }) => {
            const userId = randomUUID();
            await db
                .insert(userTable)
                .values({ id: userId, username: userId.slice(0, 20) });
            const slugId = randomUUID().slice(0, 8);
            const conversationId = await addConversation({
                projectId:
                    scope === "project" ? firstProjectId : noProjectContainerId,
                slugId,
                title: `Participated ${slugId}`,
            });
            await db
                .update(conversationTable)
                .set({ isIndexed: false })
                .where(eq(conversationTable.id, conversationId));
            const group =
                scope === "project"
                    ? ({
                          kind: "project",
                          projectId: firstProjectId,
                          projectSlug: "first-project",
                      } satisfies Parameters<
                          typeof queryPreferenceConversationPage
                      >[0]["group"])
                    : ({ kind: "no_project" } satisfies Parameters<
                          typeof queryPreferenceConversationPage
                      >[0]["group"]);
            const request = {
                mode: "browse",
                limit: 20,
                search: slugId,
            } satisfies Parameters<
                typeof queryPreferenceGroupPage
            >[0]["request"];
            await expect(
                queryPreferenceGroupPage({ db, userId, now: NOW, request }),
            ).resolves.toMatchObject({ success: true, groupKeys: [] });

            const removeParticipation = await addParticipation({
                userId,
                conversationId,
                kind,
            });
            for (const search of [undefined, slugId]) {
                await expect(
                    queryPreferenceGroupPage({
                        db,
                        userId,
                        now: NOW,
                        request: { mode: "browse", limit: 20, search },
                    }),
                ).resolves.toMatchObject({ success: true, groupKeys: [group] });
            }
            const pageQuery = {
                db,
                userId,
                now: NOW,
                group,
                search: slugId,
                focusConversationSlugId: undefined,
                cursor: undefined,
            };
            const page = await queryPreferenceConversationPage(pageQuery);
            expect(page).toMatchObject({
                success: true,
                rows: [
                    {
                        conversation_slug_id: slugId,
                        conversation_enabled: undefined,
                        available: true,
                    },
                ],
                nextCursor: undefined,
            });
            if (!page.success) return;
            const batchQuery = {
                db,
                userId,
                now: NOW,
                groupKeys: [group],
                search: slugId,
                focusConversationSlugId: undefined,
            };
            const batch =
                await queryInitialPreferenceConversationPages(batchQuery);
            expect(batch.rows).toEqual(page.rows);

            const strangerId = randomUUID();
            await db
                .insert(userTable)
                .values({ id: strangerId, username: strangerId.slice(0, 20) });
            await expect(
                queryPreferenceGroupPage({
                    db,
                    userId: strangerId,
                    now: NOW,
                    request,
                }),
            ).resolves.toMatchObject({ success: true, groupKeys: [] });
            await expect(
                queryPreferenceConversationPage({
                    ...pageQuery,
                    userId: strangerId,
                }),
            ).resolves.toMatchObject({ success: true, rows: [] });

            await db
                .update(conversationTable)
                .set({ isImporting: true })
                .where(eq(conversationTable.id, conversationId));
            await expect(
                queryPreferenceGroupPage({ db, userId, now: NOW, request }),
            ).resolves.toMatchObject({ success: true, groupKeys: [] });
            expect(
                (await queryInitialPreferenceConversationPages(batchQuery))
                    .rows,
            ).toEqual([]);
            await db
                .update(conversationTable)
                .set({ isImporting: false })
                .where(eq(conversationTable.id, conversationId));
            await removeParticipation();
            await expect(
                queryPreferenceGroupPage({ db, userId, now: NOW, request }),
            ).resolves.toMatchObject({ success: true, groupKeys: [] });
            await expect(
                queryPreferenceConversationPage(pageQuery),
            ).resolves.toMatchObject({ success: true, rows: [] });
        },
    );

    it.each([
        { participationMode: "account_required", slugId: "focusacc" },
        { participationMode: "email_verification", slugId: "focuseml" },
    ] satisfies {
        participationMode: typeof conversationTable.$inferSelect.participationMode;
        slugId: string;
    }[])(
        "focuses a private $participationMode conversation with only an inherited preference",
        async ({ participationMode, slugId }) => {
            const conversationId = await addConversation({
                projectId: firstProjectId,
                slugId,
                title: `Private ${slugId}`,
            });
            await db
                .update(conversationTable)
                .set({ isIndexed: false, participationMode })
                .where(eq(conversationTable.id, conversationId));
            const group = {
                kind: "project",
                projectId: firstProjectId,
                projectSlug: "first-project",
            } satisfies Parameters<
                typeof queryPreferenceConversationPage
            >[0]["group"];
            const request = {
                mode: "focus",
                focus: { kind: "conversation", conversationSlugId: slugId },
            } satisfies Parameters<
                typeof queryPreferenceGroupPage
            >[0]["request"];

            await expect(
                queryPreferenceGroupPage({
                    db,
                    userId: USER_ID,
                    request,
                    now: NOW,
                }),
            ).resolves.toMatchObject({
                success: true,
                groupKeys: [group],
                nextCursor: undefined,
            });
            const focusedPage = await queryPreferenceConversationPage({
                db,
                userId: USER_ID,
                now: NOW,
                group,
                search: undefined,
                focusConversationSlugId: slugId,
                cursor: undefined,
            });
            expect(focusedPage).toMatchObject({
                success: true,
                rows: [
                    {
                        conversation_slug_id: slugId,
                        conversation_enabled: undefined,
                        project_enabled: true,
                        available: true,
                    },
                ],
                nextCursor: undefined,
            });
            if (!focusedPage.success) return;
            const focusedBatch = await queryInitialPreferenceConversationPages({
                db,
                userId: USER_ID,
                now: NOW,
                groupKeys: [group],
                search: undefined,
                focusConversationSlugId: slugId,
            });
            expect(focusedBatch.rows).toEqual(focusedPage.rows);
            expect(focusedBatch.nextCursorByGroup.size).toBe(0);

            await expect(
                queryPreferenceGroupPage({
                    db,
                    userId: USER_ID,
                    now: NOW,
                    request: { mode: "browse", search: slugId, limit: 20 },
                }),
            ).resolves.toMatchObject({ success: true, groupKeys: [] });
            await expect(
                queryPreferenceConversationPage({
                    db,
                    userId: USER_ID,
                    now: NOW,
                    group,
                    search: slugId,
                    focusConversationSlugId: undefined,
                    cursor: undefined,
                }),
            ).resolves.toMatchObject({ success: true, rows: [] });
            const unfocusedBatch =
                await queryInitialPreferenceConversationPages({
                    db,
                    userId: USER_ID,
                    now: NOW,
                    groupKeys: [group],
                    search: slugId,
                    focusConversationSlugId: undefined,
                });
            expect(unfocusedBatch.rows).toEqual([]);

            await db
                .update(conversationTable)
                .set({ isImporting: true })
                .where(eq(conversationTable.id, conversationId));
            await expect(
                queryPreferenceGroupPage({
                    db,
                    userId: USER_ID,
                    request,
                    now: NOW,
                }),
            ).resolves.toMatchObject({ success: true, groupKeys: [] });
            const unavailableBatch =
                await queryInitialPreferenceConversationPages({
                    db,
                    userId: USER_ID,
                    now: NOW,
                    groupKeys: [group],
                    search: undefined,
                    focusConversationSlugId: slugId,
                });
            expect(unavailableBatch.rows).toEqual([]);
        },
    );
});
