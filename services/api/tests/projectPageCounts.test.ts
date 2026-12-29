import { randomUUID } from "node:crypto";
import { Script } from "@valkey/valkey-glide";
import { eq, sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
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
    fetchProjectAggregateCounts,
    fetchProjectAttributions,
    fetchProjectPage,
    fetchProjectConversationPage,
    fetchProjectPageActivities,
    fetchConversationProjectContext,
    readProjectPracticePresentation,
} from "../src/service/projectPage.js";
import { requestParticipantTranslation } from "../src/service/participantTranslation.js";
import {
    requestContentTranslation,
    withReaderAdmission,
} from "../src/service/contentTranslation.js";
import { ENQUEUE_CONTENT_TRANSLATION_WORK_SCRIPT } from "../src/shared-backend/contentTranslationQueue.js";
import { projectTranslationRevision } from "../src/service/readingTranslation.js";
import {
    comparisonAnalysisCloseTable,
    contentTranslationWorkTable,
    conversationAnalysisCloseTable,
    conversationContentTable,
    conversationContentTranslationTable,
    conversationTable,
    conversationViewSnapshotTable,
    gatheringConfigTable,
    gatheringStatsTable,
    mediaAssetTable,
    organizationHandleTable,
    organizationLocalizationTable,
    organizationTable,
    projectOrganizationAttributionTable,
    projectOrganizationOwnershipTable,
    projectContactTable,
    projectExternalOrganizationLocalizationTable,
    projectExternalOrganizationTable,
    projectTable,
    projectContentTable,
    projectContentTranslationTable,
    projectPublicSlugTable,
    projectTranslationTargetLanguageTable,
    rankingConversationConfigTable,
    rankingConversationStatsSnapshotTable,
    qvConfigTable,
    qvLiveStatsTable,
} from "../src/shared-backend/schema.js";
import { Dto } from "../src/shared/types/dto.js";
import { fetchConversationDisplayCountsByConversationId } from "../src/service/conversationDisplayCounts.js";
import {
    createProjectRealtime,
    readProjectUpdates,
} from "../src/service/projectRealtime.js";
import { RealtimeSSEManager } from "../src/service/realtimeSSE.js";
import { isProjectIndexable } from "../src/service/conversationIndexing.js";
import { readDbFixtureSql } from "./dbFixture.js";
import { createTestPostgres } from "./testPostgres.js";
import { fetchPublicExplorePage } from "../src/service/exploreProjectPages.js";
import {
    organizationDirectory,
    organizationProfile,
} from "../src/service/organizationHandles.js";

vi.mock("../src/app.js", () => ({
    config: {},
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

process.env.TESTCONTAINERS_RYUK_DISABLED ??= "true";

describe("project published participation counts", () => {
    const pg = createTestPostgres();
    let client: postgres.Sql;
    let db: PostgresJsDatabase;

    beforeAll(async () => {
        ({ client } = await pg.start());
        db = drizzle({ client });
        // Mapping and prioritization reads must use the persisted display
        // counters, without vote, participant, or survey tables.
        await db.execute(sql.raw(readDbFixtureSql("project-page-counts.sql")));
    }, 120_000);

    afterAll(pg.stop, 120_000);

    beforeEach(async () => {
        await db.execute(sql`TRUNCATE media_asset, project_contact, project_external_organization, project_external_organization_localization, project_organization_attribution, project_organization_ownership,
            organization, organization_handle, organization_localization, project_public_slug,
            conversation, conversation_view_snapshot,
            ranking_conversation_config, ranking_conversation_stats_snapshot,
            comparison_analysis_close, conversation_analysis_close, project,
            project_content, project_content_translation,
            project_translation_target_language, conversation_content,
            conversation_content_translation,
            content_translation_work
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

    const settings = {
        displayLanguage: "en",
        baseImageServiceUrl: "https://images.example.org/",
        mediaOrigin: "https://api.example.org",
    } as const;

    async function searchProjects(query: string) {
        const page = await fetchPublicExplorePage({
            db,
            settings,
            request: { kind: "search", query },
        });
        return page.projects;
    }

    it("credits current owners only while there are no explicit credits", async () => {
        for (const slug of ["river", "hills", "trust"]) {
            const [org] = await db
                .insert(organizationTable)
                .values({
                    slug,
                    displayName: slug,
                    defaultLanguageCode: "en",
                    directoryVisibility: "unlisted",
                    isFullImagePath: false,
                })
                .returning({ id: organizationTable.id });
            await db.insert(organizationHandleTable).values({
                organizationId: org.id,
                handle: slug,
                isCurrent: true,
            });
        }
        await db.insert(projectPublicSlugTable).values({
            projectId: 1,
            slug: "public-project",
            isCurrent: true,
        });
        await db.insert(projectOrganizationOwnershipTable).values([
            { projectId: 1, organizationId: 1 },
            { projectId: 1, organizationId: 2 },
        ]);
        const profile = () =>
            organizationProfile({
                reader: { db, ...settings },
                organizationHandle: "river",
            });
        expect(await searchProjects("river")).toMatchObject([
            {
                credits: [
                    {
                        organizationHandle: "river",
                        organizationSlugId: expect.any(String),
                        role: "project_owner",
                    },
                    { organizationHandle: "hills", role: "project_owner" },
                ],
            },
        ]);
        expect(await profile()).toMatchObject({
            profile: { projectCount: 1 },
            projects: [{ publicSlug: "public-project" }],
        });
        await db.insert(projectOrganizationAttributionTable).values({
            projectId: 1,
            organizationId: 3,
            role: "sponsor",
        });
        expect(await searchProjects("river")).toEqual([]);
        expect(await profile()).toMatchObject({
            profile: { projectCount: 0 },
            projects: [],
        });
        expect(await searchProjects("trust")).toMatchObject([
            { credits: [{ organizationHandle: "trust", role: "sponsor" }] },
        ]);
        await db
            .update(projectOrganizationOwnershipTable)
            .set({ deletedAt: new Date() })
            .where(eq(projectOrganizationOwnershipTable.organizationId, 1));
        await db
            .update(projectOrganizationAttributionTable)
            .set({ deletedAt: new Date() })
            .where(eq(projectOrganizationAttributionTable.projectId, 1));
        expect(await searchProjects("hills")).toMatchObject([
            {
                credits: [
                    { organizationHandle: "hills", role: "project_owner" },
                ],
            },
        ]);
    });

    it("keeps a translated credit's website and omits unsafe external links", async () => {
        await db.insert(projectPublicSlugTable).values({
            projectId: 1,
            slug: "public-project",
            isCurrent: true,
        });
        const [partner, sponsor] = await db
            .insert(projectExternalOrganizationTable)
            .values([
                {
                    projectId: 1,
                    displayName: "Les amis",
                    defaultLanguageCode: "fr",
                    websiteUrl: "https://friends.example.org/",
                },
                {
                    projectId: 1,
                    displayName: "Foundation",
                    defaultLanguageCode: "en",
                    websiteUrl: "https://user:pass@example.org/",
                },
            ])
            .returning({ id: projectExternalOrganizationTable.id });
        await db.insert(projectExternalOrganizationLocalizationTable).values({
            externalOrganizationId: partner.id,
            languageCode: "en",
            displayName: "Friends",
            description: "",
        });
        await db.insert(projectOrganizationAttributionTable).values([
            {
                projectId: 1,
                externalOrganizationId: partner.id,
                role: "partner",
            },
            {
                projectId: 1,
                externalOrganizationId: sponsor.id,
                role: "sponsor",
            },
        ]);
        const [project] = await searchProjects("Friends");
        expect(project.credits).toEqual(
            expect.arrayContaining([
                {
                    role: "partner",
                    displayName: "Friends",
                    websiteUrl: "https://friends.example.org/",
                },
                { role: "sponsor", displayName: "Foundation" },
            ]),
        );
        await db
            .update(projectExternalOrganizationLocalizationTable)
            .set({ websiteUrl: "https://friends.example.org/en" })
            .where(
                eq(
                    projectExternalOrganizationLocalizationTable.externalOrganizationId,
                    partner.id,
                ),
            );
        const [localized] = await searchProjects("Friends");
        expect(localized.credits).toContainEqual({
            role: "partner",
            displayName: "Friends",
            websiteUrl: "https://friends.example.org/en",
        });
    });

    it("shows uploaded logos in activity previews without exposing credit links", async () => {
        const slugId = "t".repeat(22);
        const [logo] = await db
            .insert(mediaAssetTable)
            .values({
                slugId,
                projectId: 1,
                uploadedByUserId: randomUUID(),
                expiresAt: new Date(Date.now() + 60_000),
                readyAt: new Date(),
                attachedAt: new Date(),
            })
            .returning({ id: mediaAssetTable.id });
        const [partner] = await db
            .insert(projectExternalOrganizationTable)
            .values({
                projectId: 1,
                displayName: "Waterways Trust",
                defaultLanguageCode: "en",
                websiteUrl: "https://waterways.example.org/",
                logoMediaAssetId: logo.id,
            })
            .returning({ id: projectExternalOrganizationTable.id });
        await db.insert(projectExternalOrganizationLocalizationTable).values({
            externalOrganizationId: partner.id,
            languageCode: "fr",
            displayName: "Les amis",
            description: "",
        });
        await db.insert(projectOrganizationAttributionTable).values({
            projectId: 1,
            externalOrganizationId: partner.id,
            role: "partner",
        });
        const preview = await readProjectPracticePresentation({
            db,
            ...settings,
            displayLanguage: "fr",
            projectId: 1,
            includeAttributions: true,
        });
        expect(preview.attributions).toEqual([
            {
                displayName: "Les amis",
                role: "partner",
                initials: "LA",
                imageUrl: `${settings.mediaOrigin}/api/v1/media/images/${slugId}`,
            },
        ]);
    });

    it("does not link an Agora credit without a public handle to an outside website", async () => {
        const [council] = await db
            .insert(organizationTable)
            .values({
                slug: "legacy-council",
                displayName: "Council",
                defaultLanguageCode: "en",
                directoryVisibility: "unlisted",
                isFullImagePath: false,
                websiteUrl: "https://council.example.org/",
            })
            .returning({ id: organizationTable.id });
        await db.insert(projectOrganizationAttributionTable).values({
            projectId: 1,
            organizationId: council.id,
            role: "partner",
        });
        const [credit] = await fetchProjectAttributions({
            db,
            projectId: 1,
            baseImageServiceUrl: settings.baseImageServiceUrl,
            mediaOrigin: settings.mediaOrigin,
            presentation: "participant",
            effectiveLanguageCode: "en",
        });
        expect(credit.displayName).toBe("Council");
        expect(credit.organizationHandle).toBeUndefined();
        expect(credit.websiteUrl).toBeUndefined();
    });

    it("selects one credit translation and inherits the original website and logo", async () => {
        const [org] = await db
            .insert(organizationTable)
            .values({
                slug: "council",
                displayName: "Council",
                defaultLanguageCode: "de",
                directoryVisibility: "listed",
                websiteUrl: "https://example.org/default",
                imagePath: "logo.png",
                isFullImagePath: false,
            })
            .returning();
        await db
            .insert(projectOrganizationAttributionTable)
            .values({ projectId: 1, organizationId: org.id, role: "partner" });
        await db.insert(organizationLocalizationTable).values([
            {
                organizationId: org.id,
                languageCode: "zh-Hans",
                displayName: "组织",
                description: "说明",
                inheritDefaultLogo: true,
            },
            {
                organizationId: org.id,
                languageCode: "ru",
                displayName: "Организация",
                description: "Описание",
                websiteUrl: "https://example.org/ru",
                imagePath: "ru.png",
                isFullImagePath: false,
            },
        ]);
        const read = async (effectiveLanguageCode: "ru" | "zh-Hant" | "fr") =>
            await fetchProjectAttributions({
                db,
                projectId: 1,
                effectiveLanguageCode,
                baseImageServiceUrl: "https://images.example.org/",
                mediaOrigin: settings.mediaOrigin,
                presentation: "legacy",
            });
        expect(await read("zh-Hant")).toMatchObject([
            {
                displayName: "组织",
                description: "说明",
                websiteUrl: "https://example.org/default",
                imageUrl: "https://images.example.org/logo.png",
            },
        ]);
        expect(await read("ru")).toMatchObject([
            {
                displayName: "Организация",
                description: "Описание",
                websiteUrl: "https://example.org/ru",
                imageUrl: "https://images.example.org/ru.png",
            },
        ]);
        expect(await read("fr")).toMatchObject([{ displayName: "Council" }]);
    });

    it("counts a listed project once across multiple credits and only counts discoverable activities", async () => {
        await db.insert(organizationTable).values({
            slug: "legacy-council",
            displayName: "Council",
            defaultLanguageCode: "en",
            directoryVisibility: "unlisted",
            isFullImagePath: false,
        });
        await db.insert(organizationHandleTable).values({
            organizationId: 1,
            handle: "council",
            isCurrent: true,
        });
        await db.insert(projectPublicSlugTable).values([
            { projectId: 1, slug: "public-project", isCurrent: true },
            { projectId: 2, slug: "hidden-project", isCurrent: true },
        ]);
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
        const reader = { db, ...settings };
        const page = await organizationProfile({
            reader,
            organizationHandle: "council",
        });
        const cards = await searchProjects("council");
        expect(cards).toMatchObject([
            {
                publicSlug: "public-project",
                conversationCount: 1,
                credits: [
                    { organizationHandle: "council", role: "project_owner" },
                    { organizationHandle: "council", role: "partner" },
                ],
            },
        ]);
        expect(page).toMatchObject({
            found: true,
            profile: { projectCount: 1 },
            projects: cards,
        });
        expect(
            await organizationProfile({
                reader,
                organizationHandle: "council",
                query: "council",
            }),
        ).toMatchObject({ projects: [] });
        await db
            .update(organizationTable)
            .set({ deletedAt: new Date() })
            .where(eq(organizationTable.id, 1));
        expect(await searchProjects("council")).toEqual([]);
        expect((await organizationDirectory({ reader })).organizations).toEqual(
            [],
        );
    });

    it("continues a profile search from title to description matches without losing its credit scope", async () => {
        await db.insert(organizationTable).values({
            slug: "river-council",
            displayName: "River Council",
            defaultLanguageCode: "en",
            isFullImagePath: false,
            directoryVisibility: "listed",
        });
        await db.insert(organizationHandleTable).values({
            organizationId: 1,
            handle: "river-council",
            isCurrent: true,
        });
        const projects = await db
            .insert(projectTable)
            .values(
                Array.from({ length: 25 }, (_, i) => ({
                    slug: `bridge-${i}`,
                    title: i === 24 ? "River crossing" : `Bridge ${i}`,
                    directoryVisibility: "listed" as const,
                    createdAt: new Date("2026-10-01T00:00:00Z"),
                })),
            )
            .returning();
        const contents = await db
            .insert(projectContentTable)
            .values(
                projects.map(({ id, title }) => ({
                    projectId: id,
                    title,
                    body: "<p>Help design the bridge.</p>",
                    bodyPlainText: "Help design the bridge.",
                })),
            )
            .returning();
        for (const { id, projectId } of contents)
            await db
                .update(projectTable)
                .set({ currentContentId: id })
                .where(eq(projectTable.id, projectId));
        await db.insert(projectPublicSlugTable).values([
            ...projects.map(({ id, slug }) => ({
                projectId: id,
                slug,
                isCurrent: true,
            })),
            { projectId: 1, slug: "other-bridge", isCurrent: true },
        ]);
        await db
            .update(projectContentTable)
            .set({ title: "Uncredited bridge" })
            .where(eq(projectContentTable.projectId, 1));
        await db.insert(projectOrganizationOwnershipTable).values(
            projects.map(({ id }) => ({
                projectId: id,
                organizationId: 1,
            })),
        );
        const input = {
            reader: { db, ...settings },
            organizationHandle: "river-council",
            query: "bridge",
        };
        const first = await organizationProfile(input);
        if (!first.found || !first.next)
            throw new Error("Expected another page");
        expect(first.projects).toHaveLength(24);
        expect(first.projects.at(-1)?.publicSlug).toBe("bridge-0");
        expect(
            await organizationProfile({ ...input, after: first.next }),
        ).toMatchObject({
            profile: { projectCount: 25 },
            projects: [{ publicSlug: "bridge-24" }],
            next: undefined,
        });
        await expect(
            organizationProfile({
                ...input,
                query: "crossing",
                after: first.next,
            }),
        ).rejects.toMatchObject({ statusCode: 400 });
    });

    it("searches only the displayed project description, including an intentionally empty translation", async () => {
        await db.insert(projectPublicSlugTable).values({
            projectId: 1,
            slug: "public-project",
            isCurrent: true,
        });
        await db
            .update(projectContentTable)
            .set({
                body: "<p>Community garden</p>",
                bodyPlainText: "Community garden",
            })
            .where(eq(projectContentTable.id, 1));
        expect(await searchProjects("garden")).toMatchObject([
            { publicSlug: "public-project", description: "Community garden" },
        ]);
        await db.insert(projectContentTranslationTable).values({
            projectContentId: 1,
            displayLanguageCode: "en",
            sourceKind: "manual",
            translatedTitle: "Neighbourhood meeting",
        });
        expect(await searchProjects("neighbourhood")).toMatchObject([
            { publicSlug: "public-project", description: undefined },
        ]);
        expect(await searchProjects("garden")).toEqual([]);
    });

    it("discovers listed projects at their current custom or permanent address", async () => {
        await db.insert(projectPublicSlugTable).values([
            { projectId: 1, slug: "old-public-address", isCurrent: false },
            { projectId: 1, slug: "actual-public-address", isCurrent: true },
            { projectId: 2, slug: "only-a-former-address", isCurrent: false },
        ]);
        const [second] = await db
            .select({ slugId: projectTable.slugId })
            .from(projectTable)
            .where(eq(projectTable.id, 2));
        const permanent = { publicSlug: `p_${second.slugId}` };
        expect(await searchProjects("Test project")).toMatchObject([
            permanent,
            { publicSlug: "actual-public-address" },
        ]);
        await db
            .update(projectTable)
            .set({ directoryVisibility: "unlisted" })
            .where(eq(projectTable.id, 1));
        expect(await searchProjects("Test project")).toMatchObject([permanent]);
    });

    it("breaks participation ties by handle even when localized names sort differently", async () => {
        const handles = Array.from(
            { length: 25 },
            (_, i) => `group-${String(i).padStart(2, "0")}`,
        );
        await db.insert(organizationTable).values(
            handles.map<typeof organizationTable.$inferInsert>((_, i) => ({
                slug: `legacy-${i}`,
                displayName: "Zebra",
                defaultLanguageCode: "en",
                directoryVisibility: "listed",
                isFullImagePath: false,
            })),
        );
        await db.insert(organizationHandleTable).values(
            handles.map((handle, i) => ({
                organizationId: handles.length - i,
                handle,
                isCurrent: true,
            })),
        );
        await db.insert(organizationLocalizationTable).values({
            organizationId: 1,
            languageCode: "fr",
            displayName: "École",
            description: "École locale",
        });
        const reader = { db, ...settings, displayLanguage: "fr" as const };
        const first = await organizationDirectory({ reader });
        expect(
            first.organizations.map((org) => org.organizationHandle),
        ).toEqual(handles.slice(0, 24));
        const last = await organizationDirectory({ reader, after: first.next });
        expect(last.organizations).toMatchObject([
            { organizationHandle: "group-24", displayName: "École" },
        ]);
        expect(last.next).toBeUndefined();
    });

    it("ranks organizations across listed projects, counting each public credit once", async () => {
        const handles = ["alpha", "beta", "zebra"];
        await db.insert(organizationTable).values(
            handles.map<typeof organizationTable.$inferInsert>((slug) => ({
                slug,
                displayName: slug,
                defaultLanguageCode: "en",
                directoryVisibility: "listed",
                isFullImagePath: false,
            })),
        );
        await db.insert(organizationHandleTable).values(
            handles.map((handle, i) => ({
                organizationId: i + 1,
                handle,
                isCurrent: true,
            })),
        );
        await db.insert(projectPublicSlugTable).values([
            { projectId: 1, slug: "first", isCurrent: true },
            { projectId: 2, slug: "second", isCurrent: true },
        ]);
        await db.insert(projectOrganizationAttributionTable).values([
            { projectId: 1, organizationId: 1, role: "partner" },
            { projectId: 1, organizationId: 1, role: "sponsor" },
            { projectId: 1, organizationId: 3, role: "project_owner" },
        ]);
        await db.insert(projectOrganizationOwnershipTable).values([
            { projectId: 2, organizationId: 2 },
            { projectId: 2, organizationId: 3 },
        ]);
        for (const [slugId, projectId, participantCount, isIndexed] of [
            ["1", 1, 4, true],
            ["2", 1, 50, false],
            ["3", 2, 3, true],
            ["4", 2, 3, true],
        ] as const) {
            await addSnapshot({
                conversationId: await addConversation({
                    slugId,
                    projectId,
                    isIndexed,
                }),
                participantCount,
                voteCount: 100,
            });
        }
        const reader = { db, ...settings };
        const directory = async (after?: string) =>
            (await organizationDirectory({ reader, after })).organizations;
        expect(await directory()).toMatchObject([
            { organizationHandle: "zebra", projectCount: 2 },
            { organizationHandle: "beta", projectCount: 1 },
            { organizationHandle: "alpha", projectCount: 1 },
        ]);
        expect(await directory("beta")).toMatchObject([
            { organizationHandle: "alpha" },
        ]);
        await db
            .update(projectTable)
            .set({ directoryVisibility: "unlisted" })
            .where(eq(projectTable.id, 2));
        expect(await directory()).toMatchObject([
            { organizationHandle: "alpha", projectCount: 1 },
            { organizationHandle: "zebra", projectCount: 1 },
            { organizationHandle: "beta", projectCount: 0 },
        ]);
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

    async function addTranslatedActivity() {
        const [projectContent] = await db
            .update(projectContentTable)
            .set({
                title: "Кыргызча долбоор",
                subtitle: "Кыргызча сүрөттөмө",
                sourceLanguageCode: "ky",
            })
            .where(eq(projectContentTable.projectId, 1))
            .returning();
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
        const [content] = await db
            .update(conversationContentTable)
            .set({ title: "Кыргызча сунуш", sourceLanguageCode: "ky" })
            .where(eq(conversationContentTable.conversationId, conversationId))
            .returning({
                id: conversationContentTable.id,
                publicId: conversationContentTable.publicId,
            });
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
        return { conversationId, content, projectContent };
    }

    it("promotes pending work once and only wakes the worker after commit", async () => {
        const { conversationId, content } = await addTranslatedActivity();
        await db.insert(contentTranslationWorkTable).values({
            conversationId,
            conversationContentId: content.id,
            sourceKind: "conversation",
            displayLanguageCode: "ru",
            priorityRank: 1,
        });
        const beforeQueue = vi.fn();
        const enqueue = vi.fn(async (workId: number) => {
            const rows = await db
                .select({ priority: contentTranslationWorkTable.priorityRank })
                .from(contentTranslationWorkTable)
                .where(eq(contentTranslationWorkTable.id, workId));
            expect(rows).toEqual([{ priority: 0 }]);
        });
        const request = () =>
            requestParticipantTranslation({
                db,
                request: {
                    subject: { kind: "conversation", conversationSlugId: "1" },
                    sourceVersion: content.publicId,
                },
                userId: undefined,
                targetLanguageCode: "ru",
                beforeQueue,
                enqueue,
                log: { info: vi.fn() },
            });
        expect(await Promise.all([request(), request()])).toEqual([
            { status: "pending" },
            { status: "pending" },
        ]);
        expect(beforeQueue).not.toHaveBeenCalled();
        expect(enqueue).toHaveBeenCalledTimes(1);
    });

    it("keeps manual project translations and rejects in-place edits during admission", async () => {
        const { projectContent } = await addTranslatedActivity();
        await db.insert(projectPublicSlugTable).values({
            projectId: 1,
            slug: "public-project",
            isCurrent: true,
        });
        const enqueue = vi.fn();
        const beforeQueue = vi.fn(async () => {
            await db
                .update(projectContentTable)
                .set({ title: "Edited" })
                .where(eq(projectContentTable.id, projectContent.id));
        });
        const request = (targetLanguageCode: "en" | "ru") =>
            requestParticipantTranslation({
                db,
                request: {
                    subject: {
                        kind: "project",
                        projectAddress: "public-project",
                    },
                    sourceVersion: projectTranslationRevision(projectContent),
                },
                userId: undefined,
                targetLanguageCode,
                beforeQueue,
                enqueue,
                log: { info: vi.fn() },
            });
        expect(await request("en")).toEqual({ status: "available" });
        expect(beforeQueue).not.toHaveBeenCalled();
        await expect(request("ru")).rejects.toMatchObject({ statusCode: 409 });
        expect(beforeQueue).toHaveBeenCalledTimes(1);
        expect(enqueue).not.toHaveBeenCalled();
        expect(await db.select().from(contentTranslationWorkTable)).toEqual([]);
    });

    it("rejects a legacy project request before promoting work for edited text", async () => {
        const { projectContent } = await addTranslatedActivity();
        const queueScript = new Script(ENQUEUE_CONTENT_TRANSLATION_WORK_SCRIPT);
        try {
            await expect(
                withReaderAdmission({
                    admit: async () => {
                        await db
                            .update(projectContentTable)
                            .set({ title: "Edited during verification" })
                            .where(
                                eq(projectContentTable.id, projectContent.id),
                            );
                        await db.insert(contentTranslationWorkTable).values({
                            sourceKind: "project",
                            projectContentId: projectContent.id,
                            displayLanguageCode: "ru",
                            priorityRank: 1,
                        });
                    },
                    read: async (checks) =>
                        await requestContentTranslation({
                            db,
                            subject: {
                                kind: "project",
                                projectSlug: "test-project",
                                sourceVersion: projectContent.publicId,
                            },
                            requesterIsSiteModerator: false,
                            targetLanguageCode: "ru",
                            requestMode: "queue_if_missing",
                            valkey: undefined,
                            queueScript,
                            log: { info: vi.fn(), error: vi.fn() },
                            now: new Date(),
                            ...checks,
                        }),
                }),
            ).rejects.toMatchObject({ statusCode: 409 });
            expect(
                await db.select().from(contentTranslationWorkTable),
            ).toMatchObject([{ priorityRank: 1, status: "pending" }]);
        } finally {
            queueScript.release();
        }
    });

    describe("translation presentation", () => {
        it("returns originals without controls for unsupported French on every project entry point", async () => {
            await addTranslatedActivity();
            const common = {
                db,
                baseImageServiceUrl: "https://images.example.com",
                currentDisplayLanguage: "fr",
                requesterUserId: undefined,
            } satisfies Omit<Parameters<typeof fetchProjectPage>[0], "request">;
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
            await addTranslatedActivity();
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

        it("shows all three stored manual localizations while automatic translation is disabled", async () => {
            const { projectContent } = await addTranslatedActivity();
            await db
                .update(projectTable)
                .set({ dynamicTranslationEnabled: false })
                .where(eq(projectTable.id, 1));
            await db.insert(projectTranslationTargetLanguageTable).values({
                projectId: 1,
                languageCode: "fr",
            });
            await db.insert(projectContentTranslationTable).values([
                {
                    projectContentId: projectContent.id,
                    displayLanguageCode: "ru",
                    translatedTitle: "Проект",
                    sourceKind: "manual",
                },
                {
                    projectContentId: projectContent.id,
                    displayLanguageCode: "fr",
                    translatedTitle: "Projet",
                    sourceKind: "manual",
                },
            ]);
            for (const [currentDisplayLanguage, title] of [
                ["en", "English project localization"],
                ["ru", "Проект"],
                ["fr", "Projet"],
            ] as const) {
                const page = await fetchProjectPage({
                    db,
                    baseImageServiceUrl: "https://images.example.com",
                    currentDisplayLanguage,
                    requesterUserId: undefined,
                    request: Dto.fetchProjectPageRequest.parse({
                        projectSlug: "test-project",
                    }),
                });
                expect(page.project.displayContent).toMatchObject({
                    content: { title },
                    translationControl: null,
                });
                expect(page.activities[0]?.displayContent).toMatchObject({
                    content: { title: "Кыргызча сунуш" },
                    translationControl: null,
                });
            }
        });

        it("ignores cached translations when project translation is disabled", async () => {
            await addTranslatedActivity();
            await db
                .update(projectTable)
                .set({ dynamicTranslationEnabled: false })
                .where(eq(projectTable.id, 1));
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
    });

    it("coalesces a burst of activity events with project subscriptions", async () => {
        const conversationId = await addConversation({ slugId: "1" });
        await addSnapshot({
            conversationId,
            participantCount: 7,
            voteCount: 21,
        });
        const [{ sourceVersion }] = await db
            .select({ sourceVersion: projectContentTable.publicId })
            .from(projectContentTable)
            .where(eq(projectContentTable.projectId, 1));
        const streams = new RealtimeSSEManager();
        vi.spyOn(streams, "projectVersions").mockReturnValue([sourceVersion]);
        vi.spyOn(streams, "hasProjectConnections", "get").mockReturnValue(true);
        const send = vi.spyOn(streams, "broadcastToTopicSubscribers");
        const onError = vi.fn();
        const projects = createProjectRealtime({ db, streams, onError });
        try {
            streams.onProjectSubscribe?.(sourceVersion);
            projects.receive(
                Array.from({ length: 1000 }, () => ({
                    eventType: "conversation_analysis_updated",
                    payload: { conversationSlugId: "1" },
                })),
            );
            await vi.waitFor(
                () => {
                    expect(send).toHaveBeenCalledTimes(1);
                },
                { timeout: 4000 },
            );
            expect(onError).not.toHaveBeenCalled();
            expect(send).toHaveBeenCalledWith(
                expect.objectContaining({
                    topic: `project:${sourceVersion}`,
                    event: "project_stats_updated",
                    initialOnly: false,
                    data: expect.objectContaining({
                        participationCount: 7,
                        voteCount: 21,
                        cards: [
                            expect.objectContaining({ participantCount: 7 }),
                        ],
                    }),
                }),
            );
        } finally {
            await projects.shutdown();
            await streams.shutdown();
        }
    });

    it("publishes only public Gathering counts alongside Mapping totals", async () => {
        const mapping = await addConversation({ slugId: "1" });
        await addSnapshot({
            conversationId: mapping,
            participantCount: 3,
            voteCount: 12,
        });
        const gathering = await addConversation({ slugId: "2" });
        const [config] = await db
            .insert(gatheringConfigTable)
            .values({
                gatheringMode: "new",
                allowNewResponses: true,
                responseVisibility: "facilitators",
            })
            .returning();
        await db
            .update(conversationTable)
            .set({
                conversationType: "gathering",
                gatheringConfigId: config.id,
                polisConfigId: null,
            })
            .where(eq(conversationTable.id, gathering));
        await db
            .insert(gatheringStatsTable)
            .values({ conversationId: gathering, participantCount: 9 });
        const [{ sourceVersion }] = await db
            .select({ sourceVersion: projectContentTable.publicId })
            .from(projectContentTable)
            .where(eq(projectContentTable.projectId, 1));
        const read = () =>
            readProjectUpdates({
                db,
                subscribed: [sourceVersion],
                initial: new Set([sourceVersion]),
                changed: new Set(),
            });
        expect(await read()).toMatchObject([
            {
                initialOnly: true,
                participationCount: 3,
                voteCount: 12,
                cards: [],
            },
        ]);
        await db
            .update(gatheringConfigTable)
            .set({ responseVisibility: "everyone" })
            .where(eq(gatheringConfigTable.id, config.id));
        expect(await read()).toMatchObject([
            { participationCount: 12, voteCount: 12, conversationCount: 2 },
        ]);
    });

    it("keeps hidden activity changes silent and stops project updates when unlisted", async () => {
        const hidden = await addConversation({ slugId: "1", isIndexed: false });
        await addSnapshot({
            conversationId: hidden,
            participantCount: 7,
            voteCount: 21,
        });
        const [{ sourceVersion }] = await db
            .select({ sourceVersion: projectContentTable.publicId })
            .from(projectContentTable)
            .where(eq(projectContentTable.projectId, 1));
        const read = () =>
            readProjectUpdates({
                db,
                subscribed: [sourceVersion],
                initial: new Set(),
                changed: new Set(["1"]),
            });
        expect(await read()).toEqual([]);
        await db
            .update(conversationTable)
            .set({ isIndexed: true })
            .where(eq(conversationTable.id, hidden));
        expect(await read()).toMatchObject([
            {
                participationCount: 7,
                voteCount: 21,
                cards: [{ participantCount: 7 }],
            },
        ]);
        await db
            .update(projectTable)
            .set({ directoryVisibility: "unlisted" })
            .where(eq(projectTable.id, 1));
        expect(await read()).toEqual([]);
    });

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

    it("keeps direct links working without exposing activity summaries by unlisted project slug", async () => {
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
        expect(unlisted.activities).toEqual([]);
        await expect(
            fetchProjectPageActivities({
                ...common,
                request: Dto.fetchProjectPageActivitiesRequest.parse({
                    projectSlug: "test-project",
                }),
            }),
        ).resolves.toMatchObject({ activities: [] });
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
        expect(relisted.activities[1]).not.toHaveProperty("slugId");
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
        const [{ sourceVersion }] = await db
            .select({ sourceVersion: projectContentTable.publicId })
            .from(projectContentTable)
            .where(eq(projectContentTable.projectId, 1));
        expect(
            await readProjectUpdates({
                db,
                subscribed: [sourceVersion],
                initial: new Set(),
                changed: new Set(["57"]),
            }),
        ).toMatchObject([
            {
                conversationCount: 57,
                participationCount: page.project.participationCount,
                voteCount: page.project.voteCount,
                cards: [{ participantCount: 99 }],
            },
        ]);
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
