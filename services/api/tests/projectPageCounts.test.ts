import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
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
    fetchProjectAggregateCounts,
    fetchProjectPage,
    fetchProjectConversationPage,
    fetchProjectPageActivities,
    fetchConversationProjectContext,
} from "../src/service/projectPage.js";
import {
    comparisonAnalysisCloseTable,
    conversationAnalysisCloseTable,
    conversationContentTable,
    conversationContentTranslationTable,
    conversationTable,
    conversationTranslationTargetLanguageTable,
    conversationViewSnapshotTable,
    organizationTable,
    projectOrganizationAttributionTable,
    projectContactTable,
    projectExternalOrganizationTable,
    projectTable,
    projectContentTable,
    projectContentTranslationTable,
    projectTranslationTargetLanguageTable,
    rankingConversationConfigTable,
    rankingConversationStatsSnapshotTable,
    qvConfigTable,
    qvLiveStatsTable,
} from "../src/shared-backend/schema.js";
import {
    Dto,
    type ConversationLanguageSettingsSource,
} from "../src/shared/types/dto.js";
import { fetchConversationDisplayCountsByConversationId } from "../src/service/conversationDisplayCounts.js";
import { isProjectIndexable } from "../src/service/conversationIndexing.js";
import { readDbFixtureSql } from "./dbFixture.js";
import {
    fetchExploreOrganization,
    fetchExploreOrganizations,
    searchExploreDirectory,
} from "../src/service/exploreDirectory.js";

vi.mock("../src/app.js", () => ({
    config: {},
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

process.env.TESTCONTAINERS_RYUK_DISABLED ??= "true";

describe("project published participation counts", () => {
    let container: StartedTestContainer;
    let client: postgres.Sql;
    let db: PostgresJsDatabase;

    beforeAll(async () => {
        container = await new GenericContainer("postgres:16-alpine")
            .withEnvironment({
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
        db = drizzle({ client });
        // Intentionally no vote, participant, or survey tables: project reads
        // must depend only on the same persisted counters as conversation pages.
        await db.execute(sql.raw(readDbFixtureSql("project-page-counts.sql")));
    }, 120_000);

    afterAll(async () => {
        await client?.end({ timeout: 5 });
        await container?.stop();
    }, 120_000);

    beforeEach(async () => {
        await db.execute(sql`TRUNCATE project_contact, project_external_organization, project_organization_attribution,
            organization, conversation, conversation_view_snapshot,
            ranking_conversation_config, ranking_conversation_stats_snapshot,
            comparison_analysis_close, conversation_analysis_close, project,
            project_content, project_content_translation,
            project_translation_target_language, conversation_content,
            conversation_content_translation, conversation_translation_target_language
            RESTART IDENTITY CASCADE`);
        const projects = await db
            .insert(projectTable)
            .values([
                {
                    slug: "test-project",
                    title: "Test project",
                    directoryVisibility: "listed",
                },
                {
                    slug: "other-project",
                    title: "Other project",
                    directoryVisibility: "listed",
                },
            ])
            .returning({ id: projectTable.id });
        for (const project of projects) {
            const contents = await db
                .insert(projectContentTable)
                .values({
                    projectId: project.id,
                    title: "Test project",
                    sourceLanguageCode: "en",
                })
                .returning({ id: projectContentTable.id });
            const content = contents.at(0);
            if (content === undefined)
                throw new Error("Missing project content fixture");
            await db
                .update(projectTable)
                .set({ currentContentId: content.id })
                .where(eq(projectTable.id, project.id));
        }
    });

    async function addConversation({
        slugId,
        projectId = 1,
        isImporting = false,
        isDeleted = false,
        isIndexed = true,
    }: {
        slugId: string;
        projectId?: number;
        isImporting?: boolean;
        isDeleted?: boolean;
        isIndexed?: boolean;
    }): Promise<number> {
        const rows = await db
            .insert(conversationTable)
            .values({
                slugId,
                projectId,
                polisConfigId: Number(slugId),
                isImporting,
                isIndexed,
            })
            .returning({ id: conversationTable.id });
        const row = rows.at(0);
        if (row === undefined) throw new Error("Missing conversation fixture");
        if (!isDeleted) {
            const contents = await db
                .insert(conversationContentTable)
                .values({
                    conversationId: row.id,
                    title: `Conversation ${slugId}`,
                    sourceLanguageCode: "en",
                })
                .returning({ id: conversationContentTable.id });
            const content = contents.at(0);
            if (content === undefined)
                throw new Error("Missing conversation content fixture");
            await db
                .update(conversationTable)
                .set({ currentContentId: content.id })
                .where(eq(conversationTable.id, row.id));
        }
        return row.id;
    }

    it("lists each publicly credited project once and keeps unlisted projects and activities out of discovery", async () => {
        await db.insert(organizationTable).values({
            slug: "council",
            displayName: "Council",
            defaultLanguageCode: "en",
            directoryVisibility: "listed",
            isFullImagePath: false,
        });
        await db.insert(projectOrganizationAttributionTable).values([
            { projectId: 1, organizationId: 1, role: "project_owner" },
            { projectId: 1, organizationId: 1, role: "partner" },
            { projectId: 2, organizationId: 1, role: "sponsor" },
        ]);
        await db
            .update(projectTable)
            .set({ directoryVisibility: "unlisted" })
            .where(eq(projectTable.id, 2));
        await addConversation({ slugId: "1" });
        await addConversation({ slugId: "2", isIndexed: false });
        const context = {
            db,
            displayLanguage: "en",
            baseImageServiceUrl: "https://example.org",
        } as const;
        const page = await fetchExploreOrganization({
            ...context,
            organizationSlug: "council",
        });
        expect(page?.organization.projectCount).toBe(1);
        expect(page?.projects).toMatchObject([
            {
                projectSlug: "test-project",
                conversationCount: 1,
                credits: [
                    { organizationSlug: "council", role: "project_owner" },
                    { organizationSlug: "council", role: "partner" },
                ],
            },
        ]);
        const results = await searchExploreDirectory({
            ...context,
            query: "council",
            tab: "all",
        });
        expect(results.projects).toEqual(page?.projects);
        await db
            .update(organizationTable)
            .set({ directoryVisibility: "unlisted" })
            .where(eq(organizationTable.id, 1));
        expect(
            await fetchExploreOrganization({
                ...context,
                organizationSlug: "council",
            }),
        ).toBeUndefined();
        const hidden = await searchExploreDirectory({
            ...context,
            query: "council",
            tab: "all",
        });
        expect(hidden.projects).toEqual([]);
        expect(hidden.organizations).toEqual([]);
    });

    it("searches only the displayed project description, including an intentionally empty translation", async () => {
        await db
            .update(projectContentTable)
            .set({
                body: "<p>Community garden</p>",
                bodyPlainText: "Community garden",
            })
            .where(eq(projectContentTable.id, 1));
        await db.insert(projectContentTranslationTable).values({
            projectContentId: 1,
            displayLanguageCode: "en",
            sourceKind: "manual",
            translatedTitle: "Neighbourhood meeting",
        });
        const context = {
            db,
            displayLanguage: "en",
            baseImageServiceUrl: "https://example.org/",
            tab: "projects",
        } as const;
        const byTitle = await searchExploreDirectory({
            ...context,
            query: "neighbourhood",
        });
        expect(
            byTitle.projects.map(({ projectSlug, description }) => ({
                projectSlug,
                description,
            })),
        ).toEqual([{ projectSlug: "test-project", description: undefined }]);
        expect(
            (await searchExploreDirectory({ ...context, query: "garden" }))
                .projects,
        ).toEqual([]);
    });

    it("continues the organizations list in the same localized alphabetical order as its first page", async () => {
        const names = [
            { slug: "ecole", displayName: "École" },
            ...Array.from({ length: 24 }, (_, i) => ({
                slug: `zebra-${String(i).padStart(2, "0")}`,
                displayName: "Zèbre",
            })),
        ];
        await db.insert(organizationTable).values(
            names.map<typeof organizationTable.$inferInsert>((name) => ({
                ...name,
                defaultLanguageCode: "fr",
                directoryVisibility: "listed",
                isFullImagePath: false,
            })),
        );
        const context = {
            db,
            displayLanguage: "fr",
            baseImageServiceUrl: "https://example.org/",
        } as const;
        const first = await fetchExploreOrganizations(context);
        expect(first.organizations[0]?.organizationSlug).toBe("ecole");
        expect(first.nextCursor).toBeDefined();
        const last = await fetchExploreOrganizations({
            ...context,
            cursor: first.nextCursor,
        });
        expect(last.organizations.map((org) => org.organizationSlug)).toEqual([
            "zebra-23",
        ]);
        expect(last.nextCursor).toBeUndefined();
    });

    async function addSnapshot({
        conversationId,
        participantCount,
        voteCount,
        published = true,
        createdAt = new Date("2026-09-01T00:00:00Z"),
    }: {
        conversationId: number;
        participantCount: number;
        voteCount: number;
        published?: boolean;
        createdAt?: Date;
    }): Promise<number> {
        const rows = await db
            .insert(conversationViewSnapshotTable)
            .values({
                conversationId,
                opinionGroupSpecId: 1,
                viewReason: "analysis_completed",
                isClosed: false,
                participantCount,
                voteCount,
                opinionCount: 2,
                totalParticipantCount: participantCount + 10,
                totalVoteCount: voteCount + 100,
                totalOpinionCount: 2,
                moderatedOpinionCount: 0,
                hiddenOpinionCount: 0,
                createdAt,
                activatedAt: published ? createdAt : null,
            })
            .returning({ id: conversationViewSnapshotTable.id });
        const row = rows.at(0);
        if (row === undefined) throw new Error("Missing snapshot fixture");
        return row.id;
    }

    async function addTranslatedActivity(
        languageSettingsSource: ConversationLanguageSettingsSource,
    ): Promise<void> {
        const [projectContent] = await db
            .update(projectContentTable)
            .set({
                title: "Кыргызча долбоор",
                subtitle: "Кыргызча сүрөттөмө",
                sourceLanguageCode: "ky",
            })
            .where(eq(projectContentTable.projectId, 1))
            .returning({ id: projectContentTable.id });
        if (projectContent === undefined)
            throw new Error("Missing project content fixture");
        await db
            .update(projectTable)
            .set({ dynamicTranslationEnabled: true, title: "Кыргызча долбоор" })
            .where(eq(projectTable.id, 1));
        await db.insert(projectTranslationTargetLanguageTable).values([
            { projectId: 1, languageCode: "en" },
            { projectId: 1, languageCode: "ru" },
        ]);
        await db.insert(projectContentTranslationTable).values({
            projectContentId: projectContent.id,
            displayLanguageCode: "en",
            translatedTitle: "English project localization",
            sourceKind: "manual",
        });
        const conversationId = await addConversation({ slugId: "1" });
        await db
            .update(conversationTable)
            .set({
                languageSettingsSource,
                // Inherited policy must win over stale conversation-local settings.
                dynamicTranslationEnabled:
                    languageSettingsSource === "conversation_override",
            })
            .where(eq(conversationTable.id, conversationId));
        await db.insert(conversationTranslationTargetLanguageTable).values(
            languageSettingsSource === "project_inherited"
                ? [{ conversationId, languageCode: "fr" }]
                : [
                      { conversationId, languageCode: "en" },
                      { conversationId, languageCode: "ru" },
                  ],
        );
        const [content] = await db
            .update(conversationContentTable)
            .set({ title: "Кыргызча сунуш", sourceLanguageCode: "ky" })
            .where(eq(conversationContentTable.conversationId, conversationId))
            .returning({ id: conversationContentTable.id });
        if (content === undefined)
            throw new Error("Missing conversation content fixture");
        await db.insert(conversationContentTranslationTable).values([
            {
                conversationContentId: content.id,
                displayLanguageCode: "en",
                translatedTitle: "English activity",
                sourceLanguageCode: "ky",
            },
            {
                conversationContentId: content.id,
                displayLanguageCode: "fr",
                translatedTitle: "Cached but unconfigured French activity",
                sourceLanguageCode: "ky",
            },
        ]);
    }

    describe.each([
        "project_inherited",
        "conversation_override",
    ] satisfies ConversationLanguageSettingsSource[])(
        "translation presentation (%s)",
        (languageSettingsSource) => {
            it("returns originals without controls for unsupported French on every project entry point", async () => {
                await addTranslatedActivity(languageSettingsSource);
                const common = {
                    db,
                    baseImageServiceUrl: "https://images.example.com",
                    currentDisplayLanguage: "fr",
                    requesterUserId: undefined,
                } satisfies Omit<
                    Parameters<typeof fetchProjectPage>[0],
                    "request"
                >;
                const page = Dto.fetchProjectPageResponse.parse(
                    await fetchProjectPage({
                        ...common,
                        request: Dto.fetchProjectPageRequest.parse({
                            projectSlug: "test-project",
                        }),
                    }),
                );
                expect(page.project.displayContent).toMatchObject({
                    status: "available",
                    mode: "original",
                    content: {
                        title: "Кыргызча долбоор",
                        subtitle: "Кыргызча сүрөттөмө",
                    },
                    translationControl: null,
                });
                expect(page.activities[0]?.displayContent).toMatchObject({
                    status: "available",
                    mode: "original",
                    content: { title: "Кыргызча сунуш" },
                    translationControl: null,
                });
                const activities = await fetchProjectPageActivities({
                    db,
                    currentDisplayLanguage: "fr",
                    request: Dto.fetchProjectPageActivitiesRequest.parse({
                        projectSlug: "test-project",
                    }),
                });
                expect(activities.activities).toEqual(page.activities);
                const conversationPage = await fetchProjectConversationPage({
                    ...common,
                    request: {
                        projectSlug: "test-project",
                        conversationSlugId: "1",
                    },
                });
                expect(conversationPage.project.displayContent).toEqual(
                    page.project.displayContent,
                );
                const context = await fetchConversationProjectContext({
                    db,
                    conversationSlugId: "1",
                    currentDisplayLanguage: "fr",
                });
                expect(context).toMatchObject({
                    originalProjectTitle: "Кыргызча долбоор",
                    translatedProjectTitle: undefined,
                });
            });

            it("keeps supported English translations and their original toggle", async () => {
                await addTranslatedActivity(languageSettingsSource);
                let projectReads = 0;
                let projectTargetReads = 0;
                const measuredDb = drizzle({
                    client,
                    logger: {
                        logQuery(query) {
                            if (query.includes('from "project" '))
                                projectReads += 1;
                            if (
                                query.includes(
                                    'from "project_translation_target_language"',
                                )
                            ) {
                                projectTargetReads += 1;
                            }
                        },
                    },
                });
                const page = await fetchProjectPage({
                    db: measuredDb,
                    baseImageServiceUrl: "https://images.example.com",
                    currentDisplayLanguage: "en",
                    requesterUserId: undefined,
                    request: Dto.fetchProjectPageRequest.parse({
                        projectSlug: "test-project",
                    }),
                });
                expect(page.project.displayContent).toMatchObject({
                    content: { title: "English project localization" },
                });
                expect(page.activities[0]?.displayContent).toMatchObject({
                    status: "available",
                    mode: "translated",
                    content: { title: "English activity" },
                    translationControl: {
                        status: "completed",
                        alternateMode: "original",
                    },
                });
                expect(projectReads).toBe(1);
                expect(projectTargetReads).toBe(1);
            });

            it("ignores cached translations when the effective policy is disabled", async () => {
                await addTranslatedActivity(languageSettingsSource);
                if (languageSettingsSource === "project_inherited") {
                    await db
                        .update(projectTable)
                        .set({ dynamicTranslationEnabled: false })
                        .where(eq(projectTable.id, 1));
                } else {
                    await db
                        .update(conversationTable)
                        .set({ dynamicTranslationEnabled: false })
                        .where(eq(conversationTable.slugId, "1"));
                }
                const page = await fetchProjectPageActivities({
                    db,
                    currentDisplayLanguage: "en",
                    request: Dto.fetchProjectPageActivitiesRequest.parse({
                        projectSlug: "test-project",
                    }),
                });
                expect(page.activities[0]?.displayContent).toMatchObject({
                    status: "available",
                    mode: "original",
                    content: { title: "Кыргызча сунуш" },
                    translationControl: null,
                });
            });
        },
    );

    it("sums published counts and switches only when a pending snapshot activates", async () => {
        const first = await addConversation({ slugId: "1" });
        const second = await addConversation({ slugId: "2" });
        await addSnapshot({
            conversationId: first,
            participantCount: 2,
            voteCount: 8,
        });
        await addSnapshot({
            conversationId: second,
            participantCount: 3,
            voteCount: 12,
        });
        const pending = await addSnapshot({
            conversationId: first,
            participantCount: 4,
            voteCount: 20,
            published: false,
            createdAt: new Date("2026-09-02T00:00:00Z"),
        });

        await expect(
            fetchProjectAggregateCounts({ db, projectId: 1 }),
        ).resolves.toEqual({
            activityCount: 2,
            participationCount: 5,
            voteCount: 20,
        });

        await db
            .update(conversationViewSnapshotTable)
            .set({ activatedAt: new Date() })
            .where(eq(conversationViewSnapshotTable.id, pending));
        await expect(
            fetchProjectAggregateCounts({ db, projectId: 1 }),
        ).resolves.toEqual({
            activityCount: 2,
            participationCount: 7,
            voteCount: 32,
        });
    });

    it("excludes other projects, deleted conversations, and unfinished imports", async () => {
        for (const fixture of [
            { slugId: "1", projectId: 2 },
            { slugId: "2", isDeleted: true },
            { slugId: "3", isImporting: true },
        ]) {
            const conversationId = await addConversation(fixture);
            await addSnapshot({
                conversationId,
                participantCount: 100,
                voteCount: 1000,
            });
        }
        await expect(
            fetchProjectAggregateCounts({ db, projectId: 1 }),
        ).resolves.toEqual({
            activityCount: 0,
            participationCount: 0,
            voteCount: 0,
        });
    });

    it("includes invitation-only activities and treats missing published counts as zero", async () => {
        const conversationId = await addConversation({
            slugId: "1",
            isIndexed: false,
        });
        await addSnapshot({
            conversationId,
            participantCount: 7,
            voteCount: 20,
        });
        const unpublishedId = await addConversation({ slugId: "2" });
        await addSnapshot({
            conversationId: unpublishedId,
            participantCount: 100,
            voteCount: 200,
            published: false,
        });

        await expect(
            fetchProjectAggregateCounts({ db, projectId: 1 }),
        ).resolves.toEqual({
            activityCount: 2,
            participationCount: 7,
            voteCount: 20,
        });
    });

    it("keeps direct links working while an unlisted project exposes summary cards only", async () => {
        await addConversation({ slugId: "11" });
        await addConversation({ slugId: "12", isIndexed: false });
        const common = {
            db,
            baseImageServiceUrl: "https://images.example.com",
            currentDisplayLanguage: "en",
            requesterUserId: undefined,
        } as const;
        const fetchPage = async () =>
            await fetchProjectPage({
                ...common,
                request: Dto.fetchProjectPageRequest.parse({
                    projectSlug: "test-project",
                }),
            });
        await db
            .update(projectTable)
            .set({ directoryVisibility: "unlisted" })
            .where(eq(projectTable.id, 1));
        const unlisted = await fetchPage();
        await expect(
            isProjectIndexable({ db, projectSlug: "test-project" }),
        ).resolves.toBe(false);
        expect(unlisted.activities.map(({ isIndexed }) => isIndexed)).toEqual([
            false,
            false,
        ]);
        expect(
            unlisted.activities.every((activity) => !("slugId" in activity)),
        ).toBe(true);
        await expect(
            fetchProjectConversationPage({
                ...common,
                request: {
                    projectSlug: "test-project",
                    conversationSlugId: "11",
                },
            }),
        ).resolves.toMatchObject({ project: { slug: "test-project" } });

        await db
            .update(projectTable)
            .set({ directoryVisibility: "listed" })
            .where(eq(projectTable.id, 1));
        const relisted = await fetchPage();
        await expect(
            isProjectIndexable({ db, projectSlug: "test-project" }),
        ).resolves.toBe(true);
        expect(relisted.activities).toMatchObject([
            { isIndexed: true, slugId: "11" },
            { isIndexed: false },
        ]);
    });

    it("loads both complete project payloads from snapshots alone for 57 conversations", async () => {
        const snapshots: (typeof conversationViewSnapshotTable.$inferInsert)[] =
            [];
        for (let index = 1; index <= 57; index += 1) {
            const conversationId = await addConversation({
                slugId: String(index),
            });
            for (let revision = 0; revision < 100; revision += 1) {
                const createdAt = new Date(Date.UTC(2026, 0, 1, 0, revision));
                snapshots.push({
                    conversationId,
                    opinionGroupSpecId: 1,
                    viewReason: "analysis_completed",
                    isClosed: false,
                    participantCount: revision + 1,
                    totalParticipantCount: revision + 1,
                    voteCount: (revision + 1) * 10,
                    totalVoteCount: (revision + 1) * 10,
                    opinionCount: 10,
                    totalOpinionCount: 10,
                    moderatedOpinionCount: 0,
                    hiddenOpinionCount: 0,
                    createdAt,
                    activatedAt: revision === 99 ? null : createdAt,
                });
            }
        }
        for (let index = 0; index < snapshots.length; index += 1000) {
            await db
                .insert(conversationViewSnapshotTable)
                .values(snapshots.slice(index, index + 1000));
        }
        const common = {
            db,
            baseImageServiceUrl: "https://images.example.com",
            currentDisplayLanguage: "en",
            requesterUserId: undefined,
        } as const;
        const pageStart = performance.now();
        const page = Dto.fetchProjectPageResponse.parse(
            await fetchProjectPage({
                ...common,
                request: Dto.fetchProjectPageRequest.parse({
                    projectSlug: "test-project",
                }),
            }),
        );
        const pageMs = performance.now() - pageStart;
        const conversationStart = performance.now();
        const conversation = Dto.fetchProjectConversationPageResponse.parse(
            await fetchProjectConversationPage({
                ...common,
                request: {
                    projectSlug: "test-project",
                    conversationSlugId: "1",
                },
            }),
        );
        const conversationMs = performance.now() - conversationStart;

        expect(page.project).not.toHaveProperty("participantCount");
        expect(page.project.participationCount).toBe(57 * 99);
        expect(page.project.voteCount).toBe(57 * 990);
        expect(page.activities).toHaveLength(12);
        expect(
            page.activities.every(
                (activity) => activity.stats.participantCount === 99,
            ),
        ).toBe(true);
        expect(conversation.project).toEqual(page.project);
        console.info(
            "Project payload timings (57 conversations, 5,700 snapshots)",
            {
                pageMs: Math.round(pageMs),
                conversationMs: Math.round(conversationMs),
            },
        );
    }, 15_000);

    it("reads an organization-only contact with an affiliation and no fabricated first name", async () => {
        const [organization] = await db
            .insert(organizationTable)
            .values({
                slug: "agrotoulouse",
                displayName: "AgroToulouse",
                defaultLanguageCode: "en",
                directoryVisibility: "listed",
                isFullImagePath: true,
                imagePath: "https://example.com/organization-logo.png",
            })
            .returning({ id: organizationTable.id });
        if (organization === undefined)
            throw new Error("Missing organization fixture");
        await db.insert(projectContactTable).values({
            projectId: 1,
            organizationId: organization.id,
            email: "contact@example.com",
        });

        const page = await fetchProjectPage({
            db,
            baseImageServiceUrl: "https://images.example.com",
            currentDisplayLanguage: "en",
            requesterUserId: undefined,
            request: Dto.fetchProjectPageRequest.parse({
                projectSlug: "test-project",
            }),
        });
        expect(page.project.contact).toMatchObject({
            firstName: undefined,
            affiliationName: "AgroToulouse",
            email: "contact@example.com",
            imageUrl: "https://example.com/organization-logo.png",
        });
        expect(Dto.fetchProjectPageResponse.safeParse(page).success).toBe(true);

        await db
            .update(projectContactTable)
            .set({
                imagePath: "https://example.com/contact-logo.png",
                isFullImagePath: true,
            })
            .where(eq(projectContactTable.projectId, 1));
        const updatedPage = await fetchProjectPage({
            db,
            baseImageServiceUrl: "https://images.example.com",
            currentDisplayLanguage: "en",
            requesterUserId: undefined,
            request: Dto.fetchProjectPageRequest.parse({
                projectSlug: "test-project",
            }),
        });
        expect(updatedPage.project.contact?.imageUrl).toBe(
            "https://example.com/contact-logo.png",
        );
    });

    it("requires a name or email for external affiliations that the admin contact contract cannot select", async () => {
        const [organization] = await db
            .insert(projectExternalOrganizationTable)
            .values({
                projectId: 1,
                displayName: "External contact organization",
                defaultLanguageCode: "en",
            })
            .returning({ id: projectExternalOrganizationTable.id });
        if (organization === undefined)
            throw new Error("Missing external organization fixture");
        await expect(
            db
                .insert(projectContactTable)
                .values({
                    projectId: 1,
                    externalOrganizationId: organization.id,
                    websiteUrl: "https://example.com/contact",
                })
                .returning(),
        ).rejects.toMatchObject({
            cause: {
                code: "23514",
                constraint_name: "project_contact_identity_or_email_check",
            },
        });
    });

    it.each([undefined, null, "", " \t\n\r ", "\u00a0\u2003\ufeff"])(
        "rejects a website-only database contact without a name or organization (%j)",
        async (name) => {
            await expect(
                db.insert(projectContactTable).values({
                    projectId: 1,
                    firstName: name,
                    lastName: name,
                    websiteUrl: "https://example.com/contact",
                }),
            ).rejects.toMatchObject({
                cause: {
                    code: "23514",
                    constraint_name: "project_contact_identity_or_email_check",
                },
            });
        },
    );

    it("allows removing the name while retaining email but rejects an unidentified website-only contact", async () => {
        await db.insert(projectContactTable).values({
            projectId: 1,
            firstName: "Alex",
            email: "alex@example.com",
        });
        await db
            .update(projectContactTable)
            .set({ firstName: null })
            .where(eq(projectContactTable.projectId, 1));
        const page = Dto.fetchProjectPageResponse.parse(
            await fetchProjectPage({
                db,
                baseImageServiceUrl: "https://images.example.com",
                currentDisplayLanguage: "en",
                requesterUserId: undefined,
                request: Dto.fetchProjectPageRequest.parse({
                    projectSlug: "test-project",
                }),
            }),
        );
        expect(page.project.contact).toMatchObject({
            firstName: undefined,
            lastName: undefined,
            affiliationName: undefined,
            email: "alex@example.com",
        });
        await expect(
            db
                .update(projectContactTable)
                .set({ email: null, websiteUrl: "https://example.com/contact" })
                .where(eq(projectContactTable.projectId, 1)),
        ).rejects.toMatchObject({
            cause: {
                code: "23514",
                constraint_name: "project_contact_identity_or_email_check",
            },
        });
    });

    it("still requires a contact channel in the database", async () => {
        await expect(
            db
                .insert(projectContactTable)
                .values({ projectId: 1, firstName: "Alex" }),
        ).rejects.toMatchObject({
            cause: {
                code: "23514",
                constraint_name: "project_contact_email_or_website_check",
            },
        });
    });

    it.each(["", " \t\n\r ", "\u00a0\u2003\ufeff"])(
        "rejects a blank database contact channel (%j)",
        async (channel) => {
            await expect(
                db.insert(projectContactTable).values({
                    projectId: 1,
                    firstName: "Alex",
                    email: channel,
                    websiteUrl: channel,
                }),
            ).rejects.toMatchObject({
                cause: {
                    code: "23514",
                    constraint_name: "project_contact_email_or_website_check",
                },
            });
        },
    );

    it("filters project activities and counts before pagination, including unlisted BWS", async () => {
        await addConversation({ slugId: "1" });
        for (const [slugId, rankingMode] of [
            ["2", "bws"],
            ["3", "pairwise"],
        ] as const) {
            const conversationId = await addConversation({
                slugId,
                isIndexed: rankingMode !== "bws",
            });
            const [config] = await db
                .insert(rankingConversationConfigTable)
                .values({ rankingMode })
                .returning();
            if (!config) throw new Error("Missing comparison config");
            await db
                .update(conversationTable)
                .set({
                    conversationType: "prioritizing",
                    prioritizationType: "comparisons",
                    polisConfigId: null,
                    rankingConfigId: config.id,
                })
                .where(eq(conversationTable.id, conversationId));
        }
        const request = {
            projectSlug: "test-project",
            activityLimit: 1,
            polisAndBwsOnly: true,
        };
        const common = {
            db,
            currentDisplayLanguage: "en",
            baseImageServiceUrl: "https://example.org",
            requesterUserId: undefined,
        } as const;
        const first = await fetchProjectPage({ ...common, request });
        expect(first.project.activityCount).toBe(2);
        expect(first.activities).toMatchObject([{ conversationType: "polis" }]);
        expect(first.nextActivityCursor).toBeDefined();
        const next = await fetchProjectPageActivities({
            ...common,
            request: { ...request, activityCursor: first.nextActivityCursor },
        });
        expect(next.activities).toMatchObject([
            { conversationType: "prioritizing", isIndexed: false },
        ]);
        expect(next.nextActivityCursor).toBeUndefined();
        const unfiltered = await fetchProjectPage({
            ...common,
            request: { projectSlug: request.projectSlug, activityLimit: 12 },
        });
        expect(unfiltered.project.activityCount).toBe(3);
    });

    it("uses published ranking counters rather than the old Polis-style snapshot", async () => {
        const configs = await db
            .insert(rankingConversationConfigTable)
            .values({
                rankingMode: "bws",
                itemCount: 2,
                totalItemCount: 2,
                participantCount: 3,
                totalParticipantCount: 10,
                voteCount: 12,
                totalVoteCount: 40,
                scoringInputRevision: 2,
                processedScoringInputRevision: 1,
            })
            .returning({ id: rankingConversationConfigTable.id });
        const config = configs.at(0);
        if (config === undefined) throw new Error("Missing ranking fixture");
        const conversationId = await addConversation({ slugId: "1" });
        await db
            .update(conversationTable)
            .set({
                conversationType: "prioritizing",
                prioritizationType: "comparisons",
                polisConfigId: null,
                rankingConfigId: config.id,
            })
            .where(eq(conversationTable.id, conversationId));
        await addSnapshot({
            conversationId,
            participantCount: 1,
            voteCount: 2,
        });
        const publishedCounts = {
            conversationId,
            itemCount: 2,
            totalItemCount: 2,
            participantCount: 3,
            totalParticipantCount: 10,
            voteCount: 12,
            totalVoteCount: 40,
        };
        await db.insert(rankingConversationStatsSnapshotTable).values({
            ...publishedCounts,
            isClosed: false,
            scoringInputRevision: 1,
        });

        await expect(
            fetchProjectAggregateCounts({ db, projectId: 1 }),
        ).resolves.toEqual({
            activityCount: 1,
            participationCount: 3,
            voteCount: 12,
        });

        const closeEpoch = randomUUID();
        const finalizedAt = new Date(Math.floor(Date.now() / 1_000) * 1_000);
        await db
            .update(conversationTable)
            .set({
                isClosed: true,
                voteBufferEpoch: closeEpoch,
                closingTargetRevision: 2,
                closedFinalizedAt: finalizedAt,
            })
            .where(eq(conversationTable.id, conversationId));
        const [closing] = await db
            .insert(rankingConversationStatsSnapshotTable)
            .values({
                ...publishedCounts,
                isClosed: true,
                scoringInputRevision: 2,
            })
            .returning({ id: rankingConversationStatsSnapshotTable.id });
        const [close] = await db
            .insert(conversationAnalysisCloseTable)
            .values({
                conversationId,
                closeEpoch,
                sourceRevision: 2,
                finalizedAt,
            })
            .returning({ id: conversationAnalysisCloseTable.id });
        await db.insert(comparisonAnalysisCloseTable).values({
            conversationId,
            closeId: close.id,
            originalStatsSnapshotId: closing.id,
            closingStatsSnapshotId: closing.id,
            liveStatsSnapshotId: closing.id,
            servedStatsSnapshotId: closing.id,
        });
        await db
            .update(rankingConversationConfigTable)
            .set({
                participantCount: 1,
                voteCount: 5,
                scoringInputRevision: 3,
                processedScoringInputRevision: 3,
            })
            .where(eq(rankingConversationConfigTable.id, config.id));
        await db.insert(rankingConversationStatsSnapshotTable).values({
            ...publishedCounts,
            participantCount: 1,
            voteCount: 5,
            isClosed: true,
            scoringInputRevision: 3,
        });
        const displayed = await fetchConversationDisplayCountsByConversationId({
            db,
            conversationIds: [conversationId],
        });
        expect(displayed.get(conversationId)).toMatchObject({
            rankingStatsSnapshotId: closing.id,
            participantCount: 3,
            voteCount: 12,
        });
    });

    it("uses the independent QV participant projection for conversation and project totals", async () => {
        const config = (
            await db.insert(qvConfigTable).values({ itemCount: 2 }).returning()
        ).at(0);
        if (config === undefined) throw new Error("Missing QV fixture");
        const conversationId = await addConversation({ slugId: "1" });
        await db
            .update(conversationTable)
            .set({
                conversationType: "prioritizing",
                prioritizationType: "qv",
                polisConfigId: null,
                creditVotingConfigId: config.id,
            })
            .where(eq(conversationTable.id, conversationId));
        await addSnapshot({
            conversationId,
            participantCount: 1,
            voteCount: 30,
        });
        await db
            .insert(qvLiveStatsTable)
            .values({ conversationId, participantCount: 8, revision: 4 });
        const counts = (
            await fetchConversationDisplayCountsByConversationId({
                db,
                conversationIds: [conversationId],
            })
        ).get(conversationId);
        expect(counts).toMatchObject({
            participantCount: 8,
            totalParticipantCount: 8,
            qvStatsRevision: 4,
            voteCount: 0,
            opinionCount: 2,
        });
        await expect(
            fetchProjectAggregateCounts({ db, projectId: 1 }),
        ).resolves.toEqual({
            activityCount: 1,
            participationCount: 8,
            voteCount: 0,
        });
    });
});
