import { eq } from "drizzle-orm";
import { withReplicas } from "drizzle-orm/pg-core";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { OpinionPageCursor } from "../src/shared/types/dto.js";

import {
    analysisSnapshotTable,
    conversationContentTable,
    conversationTable,
    conversationViewSnapshotTable,
    opinionContentTable,
    opinionModerationTable,
    opinionTable,
    polisConversationConfigTable,
    projectContentTable,
    projectTable,
    userTable,
    voteContentTable,
    voteTable,
} from "../src/shared-backend/schema.js";
import {
    countUnansweredOpinions,
    fetchOpinionTargetsBySlugIdList,
    fetchOpinionsByPostSlugId,
} from "../src/service/comment.js";
import { readDbFixtureSql } from "./dbFixture.js";
import {
    readMappingBallot,
    readMappingPage,
    readMappingTurn,
    readMappingVotes,
} from "../src/service/mappingParticipation.js";
import { createTestPostgres } from "./testPostgres.js";

process.env.TESTCONTAINERS_RYUK_DISABLED ??= "true";

const readerId = "00000000-0000-4000-8000-000000000001";
const authorId = "00000000-0000-4000-8000-000000000002";
const otherAuthorId = "00000000-0000-4000-8000-000000000003";
const conversationSlugId = "page1234";

describe("opinion paging and unanswered progress", () => {
    const pg = createTestPostgres();
    let sqlClient: postgres.Sql;
    let db: PostgresJsDatabase;
    let opinionIds: Record<string, number>;

    beforeAll(async () => {
        ({ client: sqlClient } = await pg.start({ max: 4 }));
        db = drizzle({ client: sqlClient });
        await sqlClient.unsafe(readDbFixtureSql("opinion-paging.sql"));
    }, 120_000);

    afterAll(pg.stop, 120_000);

    beforeEach(async () => {
        await sqlClient.unsafe(`
            TRUNCATE TABLE "analysis_snapshot", "vote_content", "vote", "opinion_moderation",
                "opinion_content", "opinion", "conversation_view_snapshot",
                "conversation_content", "conversation", "polis_conversation_config", "user",
                "project_content", "project"
            RESTART IDENTITY;
        `);
        await db.insert(userTable).values([
            { id: readerId, username: "reader" },
            { id: authorId, username: "author" },
            { id: otherAuthorId, username: "other-author" },
        ]);
        const configs = await db
            .insert(polisConversationConfigTable)
            .values({})
            .returning({ id: polisConversationConfigTable.id });
        const config = configs.at(0);
        if (config === undefined) throw new Error("Missing Polis config");
        const [project] = await db
            .insert(projectTable)
            .values({
                slug: "paging-project",
                title: "Paging project",
                directoryVisibility: "listed",
            })
            .returning();
        const [projectContent] = await db
            .insert(projectContentTable)
            .values({ projectId: project.id, title: project.title })
            .returning({ id: projectContentTable.id });
        await db
            .update(projectTable)
            .set({ currentContentId: projectContent.id })
            .where(eq(projectTable.id, project.id));
        const conversations = await db
            .insert(conversationTable)
            .values({
                slugId: conversationSlugId,
                projectId: project.id,
                polisConfigId: config.id,
            })
            .returning({ id: conversationTable.id });
        const conversation = conversations.at(0);
        if (conversation === undefined) throw new Error("Missing conversation");
        const contents = await db
            .insert(conversationContentTable)
            .values({
                conversationId: conversation.id,
                title: "Paging test",
            })
            .returning({ id: conversationContentTable.id });
        const conversationContent = contents.at(0);
        if (conversationContent === undefined)
            throw new Error("Missing conversation content");
        await db
            .update(conversationTable)
            .set({ currentContentId: conversationContent.id });

        opinionIds = {};
        for (const [index, slugId] of [
            "opinion1",
            "opinion2",
            "opinion3",
        ].entries()) {
            const rows = await db
                .insert(opinionTable)
                .values({
                    slugId,
                    authorId: index === 0 ? otherAuthorId : authorId,
                    conversationId: conversation.id,
                    createdAt: new Date(`2026-01-0${index + 1}T00:00:00Z`),
                })
                .returning({ id: opinionTable.id });
            const opinion = rows.at(0);
            if (opinion === undefined) throw new Error("Missing opinion");
            opinionIds[slugId] = opinion.id;
            const textRows = await db
                .insert(opinionContentTable)
                .values({
                    opinionId: opinion.id,
                    conversationContentId: conversationContent.id,
                    content: `Statement ${index + 1}`,
                    sourceLanguageCode: "en",
                })
                .returning({ id: opinionContentTable.id });
            const text = textRows.at(0);
            if (text === undefined) throw new Error("Missing opinion content");
            await db
                .update(opinionTable)
                .set({ currentContentId: text.id })
                .where(eq(opinionTable.id, opinion.id));
        }
        await db.insert(conversationViewSnapshotTable).values({
            conversationId: conversation.id,
            opinionGroupSpecId: 1,
            viewReason: "conversation_lifecycle_updated",
            isClosed: false,
            opinionCount: 3,
            voteCount: 0,
            participantCount: 0,
            totalOpinionCount: 3,
            totalVoteCount: 0,
            totalParticipantCount: 0,
            moderatedOpinionCount: 0,
            hiddenOpinionCount: 0,
            activatedAt: new Date(),
        });
    });

    it("paginates by creation time without losing items after the first page", async () => {
        const first = await fetchPage({ db, cursor: null, limit: 2 });
        expect([...first.items.keys()]).toEqual(["opinion3", "opinion2"]);
        const cursor = first.cursorsByOpinionSlugId.get("opinion2");
        if (cursor === undefined) throw new Error("Missing page cursor");
        const second = await fetchPage({ db, cursor, limit: 2 });
        expect([...second.items.keys()]).toEqual(["opinion1"]);
    });

    it("distinguishes empty public tallies from withheld counts", async () => {
        const first = async () =>
            (await fetchPage({ db, cursor: null, limit: 1 })).items.get(
                "opinion3",
            );
        const empty = { numAgrees: 0, numDisagrees: 0, numPasses: 0 };
        expect(await first()).toMatchObject({
            ...empty,
            voteCountsVisible: true,
        });
        await db
            .update(conversationTable)
            .set({ communityResultsVisibility: "while_closed" })
            .where(eq(conversationTable.slugId, conversationSlugId));
        expect(await first()).toMatchObject({
            ...empty,
            voteCountsVisible: false,
        });
    });

    it("paginates only the viewer's statements without requiring a vote", async () => {
        const first = await fetchPage({
            db,
            cursor: null,
            limit: 1,
            filter: "my_statements",
            viewerId: authorId,
        });
        expect([...first.items.keys()]).toEqual(["opinion3"]);
        const cursor = first.cursorsByOpinionSlugId.get("opinion3");
        if (cursor === undefined) throw new Error("Missing page cursor");
        const second = await fetchPage({
            db,
            cursor,
            limit: 2,
            filter: "my_statements",
            viewerId: authorId,
        });
        expect([...second.items.keys()]).toEqual(["opinion2"]);
        const otherViewer = await fetchPage({
            db,
            cursor: null,
            limit: 3,
            filter: "my_statements",
        });
        expect([...otherViewer.items.keys()]).toEqual([]);
    });

    it("keeps moved statements visible in My statements but excludes hidden and deleted statements", async () => {
        await db.insert(opinionModerationTable).values([
            {
                opinionId: opinionIds.opinion2,
                moderationAction: "move",
                moderationReason: "spam",
            },
            {
                opinionId: opinionIds.opinion3,
                moderationAction: "hide",
                moderationReason: "spam",
            },
        ]);
        const page = await fetchPage({
            db,
            cursor: null,
            limit: 3,
            filter: "my_statements",
            viewerId: authorId,
        });
        expect([...page.items.keys()]).toEqual(["opinion2"]);
        await db
            .update(opinionTable)
            .set({ currentContentId: null })
            .where(eq(opinionTable.id, opinionIds.opinion2));
        const afterDeletion = await fetchPage({
            db,
            cursor: null,
            limit: 3,
            filter: "my_statements",
            viewerId: authorId,
        });
        expect([...afterDeletion.items.keys()]).toEqual([]);
    });

    it("checks the current moderator role when reading hidden statements", async () => {
        await db.insert(opinionModerationTable).values({
            opinionId: opinionIds.opinion3,
            moderationAction: "hide",
            moderationReason: "spam",
        });
        const read = () =>
            fetchPage({
                db,
                cursor: null,
                limit: 3,
                filter: "hidden",
                viewerId: readerId,
            });
        expect((await read()).items.size).toBe(0);
        await db
            .update(userTable)
            .set({ isSiteModerator: true })
            .where(eq(userTable.id, readerId));
        expect([...(await read()).items.keys()]).toEqual(["opinion3"]);
        await db
            .update(userTable)
            .set({ isDeleted: true })
            .where(eq(userTable.id, readerId));
        expect((await read()).items.size).toBe(0);
    });

    it("requires authentication for My statements", async () => {
        await expect(
            fetchOpinionsByPostSlugId({
                db,
                postSlugId: conversationSlugId,
                filterTarget: "my_statements",
                limit: 3,
                excludedOpinionSlugIds: [],
                cursor: null,
                displayContentPreferences: {
                    displayLanguage: "en",
                    targetLanguage: "en",
                    spokenLanguages: ["en"],
                    translationAllowed: false,
                    viewerUserId: undefined,
                },
            }),
        ).rejects.toMatchObject({ statusCode: 401 });
    });

    it("returns server-owned authorship and conversation facts without exposing author IDs", async () => {
        const targets = await fetchOpinionTargetsBySlugIdList({
            db,
            audience: "participant",
            opinionSlugIdList: ["opinion1", "opinion2"],
            displayContentViewerPreferences: {
                viewerUserId: authorId,
                displayLanguage: "en",
                spokenLanguages: ["en"],
            },
        });
        expect(
            targets.map((target) => ({
                slugId: target.opinion.opinionSlugId,
                isOwn: target.isOwn,
                conversationSlugId: target.conversationSlugId,
            })),
        ).toEqual([
            { slugId: "opinion2", isOwn: true, conversationSlugId },
            { slugId: "opinion1", isOwn: false, conversationSlugId },
        ]);
        for (const target of targets) {
            expect(target).not.toHaveProperty("authorId");
            expect(target.opinion).not.toHaveProperty("authorId");
        }
        const anonymous = await fetchOpinionTargetsBySlugIdList({
            db,
            audience: "participant",
            opinionSlugIdList: ["opinion2"],
            displayContentViewerPreferences: {
                viewerUserId: undefined,
                displayLanguage: "en",
                spokenLanguages: ["en"],
            },
        });
        expect(anonymous.at(0)?.isOwn).toBe(false);
    });

    it("does not return hidden or deleted statement targets even to their author", async () => {
        await db.insert(opinionModerationTable).values({
            opinionId: opinionIds.opinion2,
            moderationAction: "hide",
            moderationReason: "spam",
        });
        await db
            .update(opinionTable)
            .set({ currentContentId: null })
            .where(eq(opinionTable.id, opinionIds.opinion3));
        const targets = await fetchOpinionTargetsBySlugIdList({
            db,
            audience: "participant",
            opinionSlugIdList: ["opinion2", "opinion3", "missing"],
            displayContentViewerPreferences: {
                viewerUserId: authorId,
                displayLanguage: "en",
                spokenLanguages: ["en"],
            },
        });
        expect(targets).toEqual([]);
    });

    it("distinguishes an empty ballot from lost access to a project", async () => {
        const request = { conversationSlugId, opinionSlugIds: ["opinion1"] };
        const viewer = { db, userId: readerId };
        const totals = () => readMappingBallot({ ...viewer, ...request });
        const confirmation = () => readMappingVotes({ ...viewer, request });
        expect(await totals()).toEqual({
            totalCount: 3,
            votedCount: 0,
            votes: [],
        });
        expect(await confirmation()).toEqual([]);
        await db.update(projectContentTable).set({ deletedAt: new Date() });
        await expect(totals()).rejects.toMatchObject({ statusCode: 404 });
        await expect(confirmation()).rejects.toMatchObject({ statusCode: 404 });
        expect(
            await fetchOpinionTargetsBySlugIdList({
                db,
                audience: "participant",
                opinionSlugIdList: request.opinionSlugIds,
                displayContentViewerPreferences: {
                    viewerUserId: readerId,
                    displayLanguage: "en",
                    spokenLanguages: ["en"],
                },
            }),
        ).toEqual([]);
    });

    it("uses stable ID tie-breaking when My statements share a creation timestamp", async () => {
        await db
            .update(opinionTable)
            .set({ createdAt: new Date("2026-01-01T00:00:00Z") });
        const first = await fetchPage({
            db,
            cursor: null,
            limit: 1,
            filter: "my_statements",
            viewerId: authorId,
        });
        expect([...first.items.keys()]).toEqual(["opinion3"]);
        const cursor = first.cursorsByOpinionSlugId.get("opinion3");
        if (cursor === undefined) throw new Error("Missing page cursor");
        const second = await fetchPage({
            db,
            cursor,
            limit: 1,
            filter: "my_statements",
            viewerId: authorId,
        });
        expect([...second.items.keys()]).toEqual(["opinion2"]);
    });

    it("includes a statement created after a participant reached the end", async () => {
        const initial = await remaining({
            db,
            excludedOpinionSlugIds: ["opinion1", "opinion2", "opinion3"],
        });
        expect(initial).toBe(0);
        const conversationRows = await db
            .select({
                id: conversationTable.id,
                contentId: conversationTable.currentContentId,
            })
            .from(conversationTable)
            .where(eq(conversationTable.slugId, conversationSlugId));
        const conversation = conversationRows.at(0);
        if (conversation === undefined || conversation.contentId === null) {
            throw new Error("Missing conversation content");
        }
        const newOpinions = await db
            .insert(opinionTable)
            .values({
                slugId: "opinion4",
                authorId,
                conversationId: conversation.id,
            })
            .returning({ id: opinionTable.id });
        const opinion = newOpinions.at(0);
        if (opinion === undefined) throw new Error("Missing new opinion");
        const contents = await db
            .insert(opinionContentTable)
            .values({
                opinionId: opinion.id,
                conversationContentId: conversation.contentId,
                content: "Newly submitted statement",
                sourceLanguageCode: "en",
            })
            .returning({ id: opinionContentTable.id });
        const content = contents.at(0);
        if (content === undefined)
            throw new Error("Missing new opinion content");
        await db
            .update(opinionTable)
            .set({ currentContentId: content.id })
            .where(eq(opinionTable.id, opinion.id));

        expect(
            await remaining({
                db,
                excludedOpinionSlugIds: ["opinion1", "opinion2", "opinion3"],
            }),
        ).toBe(1);
    });

    it("keeps a Discover cursor stable when its statement is voted on between pages", async () => {
        const cursor = {
            kind: "discover",
            opinionSlugId: "opinion3",
            opinionId: opinionIds.opinion3,
            createdAt: new Date("2026-01-03T00:00:00Z"),
            wasVoted: false,
            routingPriority: null,
            routingSnapshotId: null,
        } satisfies OpinionPageCursor;
        const voteRows = await db
            .insert(voteTable)
            .values({
                authorId: readerId,
                opinionId: opinionIds.opinion3,
            })
            .returning({ id: voteTable.id });
        const vote = voteRows.at(0);
        if (vote === undefined) throw new Error("Missing vote");
        const contentRows = await db
            .insert(voteContentTable)
            .values({
                voteId: vote.id,
                opinionContentId: 3,
                vote: "agree",
            })
            .returning({ id: voteContentTable.id });
        const content = contentRows.at(0);
        if (content === undefined) throw new Error("Missing vote content");
        await db
            .update(voteTable)
            .set({ currentContentId: content.id })
            .where(eq(voteTable.id, vote.id));

        const next = await fetchOpinionsByPostSlugId({
            db,
            postSlugId: conversationSlugId,
            personalizationUserId: readerId,
            filterTarget: "discover",
            limit: 3,
            excludedOpinionSlugIds: [],
            cursor,
            displayContentPreferences: {
                displayLanguage: "en",
                targetLanguage: "en",
                spokenLanguages: ["en"],
                translationAllowed: false,
                viewerUserId: readerId,
            },
        });
        expect([...next.items.keys()]).toEqual(["opinion2", "opinion1"]);
    });

    it("rejects a Discover cursor referencing an unrelated analysis snapshot", async () => {
        const otherConfig = await db
            .insert(polisConversationConfigTable)
            .values({})
            .returning({ id: polisConversationConfigTable.id });
        const config = otherConfig.at(0);
        if (config === undefined) throw new Error("Missing other Polis config");
        const otherConversations = await db
            .insert(conversationTable)
            .values({
                slugId: "other123",
                projectId: 1,
                polisConfigId: config.id,
            })
            .returning({ id: conversationTable.id });
        const otherConversation = otherConversations.at(0);
        if (otherConversation === undefined)
            throw new Error("Missing other conversation");
        const snapshots = await db
            .insert(analysisSnapshotTable)
            .values({
                conversationId: otherConversation.id,
                inputSnapshotId: 1,
                dataGeneration: 0,
                computedAt: new Date(),
            })
            .returning({ id: analysisSnapshotTable.id });
        const snapshot = snapshots.at(0);
        if (snapshot === undefined)
            throw new Error("Missing analysis snapshot");
        await expect(
            fetchOpinionsByPostSlugId({
                db,
                postSlugId: conversationSlugId,
                personalizationUserId: readerId,
                filterTarget: "discover",
                limit: 1,
                excludedOpinionSlugIds: [],
                cursor: {
                    kind: "discover",
                    opinionSlugId: "opinion3",
                    opinionId: opinionIds.opinion3,
                    createdAt: new Date("2026-01-03T00:00:00Z"),
                    wasVoted: false,
                    routingPriority: null,
                    routingSnapshotId: snapshot.id,
                },
                displayContentPreferences: {
                    displayLanguage: "en",
                    targetLanguage: "en",
                    spokenLanguages: ["en"],
                    translationAllowed: false,
                    viewerUserId: readerId,
                },
            }),
        ).rejects.toMatchObject({ statusCode: 400 });
    });

    it("counts unanswered opinions with local exclusions and ignores cancelled votes", async () => {
        expect(await remaining({ db, excludedOpinionSlugIds: [] })).toBe(3);
        const activeVote = await db
            .insert(voteTable)
            .values({
                authorId: readerId,
                opinionId: opinionIds.opinion2,
            })
            .returning({ id: voteTable.id });
        const vote = activeVote.at(0);
        if (vote === undefined) throw new Error("Missing vote");
        const voteContent = await db
            .insert(voteContentTable)
            .values({
                voteId: vote.id,
                opinionContentId: 2,
                vote: "pass",
            })
            .returning({ id: voteContentTable.id });
        const content = voteContent.at(0);
        if (content === undefined) throw new Error("Missing vote content");
        await db
            .update(voteTable)
            .set({ currentContentId: content.id })
            .where(eq(voteTable.id, vote.id));
        await db.insert(voteTable).values({
            authorId: readerId,
            opinionId: opinionIds.opinion3,
            currentContentId: null,
        });
        expect(await remaining({ db, excludedOpinionSlugIds: [] })).toBe(2);
        const ballot = (opinionSlugIds = ["opinion2"]) =>
            readMappingBallot({
                db,
                conversationSlugId,
                userId: readerId,
                opinionSlugIds,
            });
        expect(await ballot([])).toEqual({
            totalCount: 3,
            votedCount: 1,
            votes: [],
        });
        expect(await ballot(["opinion1"])).toEqual({
            totalCount: 3,
            votedCount: 1,
            votes: [],
        });
        const original = await ballot();
        expect(original).toMatchObject({
            totalCount: 3,
            votedCount: 1,
            votes: [{ opinionSlugId: "opinion2", votingAction: "pass" }],
        });
        expect(
            await readMappingBallot({
                db,
                conversationSlugId,
                userId: undefined,
                opinionSlugIds: ["opinion2"],
            }),
        ).toEqual({ totalCount: 3, votedCount: 0, votes: [] });
        const page = async ({
            viewerUserId,
            filter = "new",
        }: {
            viewerUserId: string | undefined;
            filter?: "new" | "my_votes" | "discover";
        }) => {
            const result = await readMappingPage({
                db,
                userId: viewerUserId,
                request: { conversationSlugId, filter, cursor: null },
                limit: 2,
                resolveDisplayContentPreferences: async () => ({
                    displayLanguage: "en",
                    targetLanguage: "en",
                    spokenLanguages: ["en"],
                    translationAllowed: false,
                }),
            });
            return [...result.items.values()].map((item) => item.viewerVote);
        };
        expect(await page({ viewerUserId: readerId })).toEqual([
            undefined,
            "pass",
        ]);
        expect(
            await page({ viewerUserId: readerId, filter: "my_votes" }),
        ).toEqual(["pass"]);
        expect(await page({ viewerUserId: authorId })).toEqual([
            undefined,
            undefined,
        ]);
        expect(await page({ viewerUserId: undefined })).toEqual([
            undefined,
            undefined,
        ]);
        const turn = () =>
            readMappingTurn({
                db,
                userId: readerId,
                request: {
                    conversationSlugId,
                    order: "new",
                    excludedOpinionSlugIds: ["opinion3", "opinion1"],
                },
                resolveDisplayContentPreferences: async () => ({
                    displayLanguage: "en",
                    targetLanguage: "en",
                    spokenLanguages: ["en"],
                    translationAllowed: false,
                }),
            });
        expect(await turn()).toEqual({ status: "caught_up" });
        expect(
            await countUnansweredOpinions({
                db,
                conversationSlugId,
                personalizationUserId: undefined,
                excludedOpinionSlugIds: [],
            }),
        ).toBe(3);
        expect(
            await remaining({ db, excludedOpinionSlugIds: ["opinion3"] }),
        ).toBe(1);
        const next = await fetchOpinionsByPostSlugId({
            db,
            postSlugId: conversationSlugId,
            personalizationUserId: readerId,
            filterTarget: "unanswered_new",
            limit: 1,
            excludedOpinionSlugIds: [],
            cursor: null,
            displayContentPreferences: {
                displayLanguage: "en",
                targetLanguage: "en",
                spokenLanguages: ["en"],
                translationAllowed: false,
                viewerUserId: readerId,
            },
        });
        expect([...next.items.keys()]).toEqual(["opinion3"]);
        await db.insert(opinionModerationTable).values({
            opinionId: opinionIds.opinion3,
            moderationAction: "hide",
            moderationReason: "spam",
        });
        expect(await remaining({ db, excludedOpinionSlugIds: [] })).toBe(1);
        expect(await ballot()).toMatchObject({
            totalCount: 2,
            votes: [{ opinionSlugId: "opinion2" }],
        });
        const targetVote = async (reader: PostgresJsDatabase) => {
            const [target] = await fetchOpinionTargetsBySlugIdList({
                db: reader,
                audience: "participant",
                opinionSlugIdList: ["opinion2"],
                displayContentViewerPreferences: {
                    viewerUserId: readerId,
                    displayLanguage: "en",
                    spokenLanguages: ["en"],
                },
            });
            return target.opinion.viewerVote;
        };
        await db.transaction(
            async (staleReader) => {
                expect(await targetVote(staleReader)).toBe("pass");
                await db
                    .update(voteTable)
                    .set({ currentContentId: null })
                    .where(eq(voteTable.id, vote.id));
                expect(
                    await targetVote(withReplicas(db, [staleReader])),
                ).toBeUndefined();
                expect(await targetVote(staleReader)).toBe("pass");
            },
            { isolationLevel: "repeatable read", accessMode: "read only" },
        );
        expect(await ballot()).toEqual({
            totalCount: 2,
            votedCount: 0,
            votes: [],
        });
        await db
            .update(voteTable)
            .set({ currentContentId: content.id })
            .where(eq(voteTable.id, vote.id));
        const [revision] = await db
            .insert(opinionContentTable)
            .values({
                opinionId: opinionIds.opinion2,
                conversationContentId: 1,
                content: "Revised wording",
                sourceLanguageCode: "en",
            })
            .returning({ id: opinionContentTable.id });
        await db
            .update(opinionTable)
            .set({ currentContentId: revision.id })
            .where(eq(opinionTable.id, opinionIds.opinion2));
        expect(await ballot()).toEqual({
            totalCount: 2,
            votedCount: 0,
            votes: [],
        });
        expect(
            await page({ viewerUserId: readerId, filter: "my_votes" }),
        ).toEqual([]);
        expect(
            await readMappingVotes({
                db,
                userId: readerId,
                request: { conversationSlugId, opinionSlugIds: ["opinion2"] },
            }),
        ).toEqual(original.votes);
        expect(
            await page({ viewerUserId: readerId, filter: "discover" }),
        ).toEqual([undefined, undefined]);
        expect(await turn()).toMatchObject({
            status: "ready",
            opinion: { opinionSlugId: "opinion2" },
        });
    });
});

function remaining({
    db,
    excludedOpinionSlugIds,
}: {
    db: PostgresJsDatabase;
    excludedOpinionSlugIds: string[];
}) {
    return countUnansweredOpinions({
        db,
        conversationSlugId,
        personalizationUserId: readerId,
        excludedOpinionSlugIds,
    });
}

function fetchPage({
    db,
    cursor,
    limit,
    filter = "new",
    viewerId = readerId,
}: {
    db: PostgresJsDatabase;
    cursor: OpinionPageCursor | null;
    limit: number;
    filter?: "new" | "my_statements" | "hidden";
    viewerId?: string;
}) {
    return fetchOpinionsByPostSlugId({
        db,
        postSlugId: conversationSlugId,
        personalizationUserId: viewerId,
        filterTarget: filter,
        limit,
        excludedOpinionSlugIds: [],
        cursor,
        displayContentPreferences: {
            displayLanguage: "en",
            targetLanguage: "en",
            spokenLanguages: ["en"],
            translationAllowed: false,
            viewerUserId: viewerId,
        },
    });
}
