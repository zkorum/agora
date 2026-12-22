import {
    eraseAccountVisits,
    visitIndex,
    visitKey,
    visitWriteToken,
} from "../src/shared-backend/participantVisits.js";
import { GlideClient } from "@valkey/valkey-glide";
import { randomUUID } from "node:crypto";
import {seedProjectSurvey} from "./fixtures/projectSurvey.js";
import { fetchProjectNavigation } from "../src/service/projectNavigation.js";
import { pushTestSchema } from "./pushTestSchema.js";
import { eq } from "drizzle-orm";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Pool } from "pg";
import postgres from "postgres";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import {
    accountVisits,
    listParticipantVisits,
    recordParticipantVisit,
    saveAccountVisit,
} from "../src/service/participantHistory.js";
import * as schema from "../src/shared-backend/schema.js";

let db: PostgresJsDatabase;
let sqlClient: postgres.Sql | undefined;
let postgresContainer: StartedTestContainer | undefined;

beforeAll(async () => {
    postgresContainer = await new GenericContainer("postgres:16-alpine")
        .withEnvironment({ POSTGRES_PASSWORD: "postgres" })
        .withExposedPorts(5432)
        .start();
    const connection = {
        host: postgresContainer.getHost(),
        port: postgresContainer.getMappedPort(5432),
        user: "postgres",
        password: "postgres",
        database: "postgres",
    };
    const pool = new Pool(connection);
    try {
        await pushTestSchema(drizzlePg({ client: pool }));
    } finally {
        await pool.end();
    }
    sqlClient = postgres(connection);
    db = drizzle({ client: sqlClient });
}, 120_000);

afterAll(async () => {
    await sqlClient?.end();
    await postgresContainer?.stop();
}, 120_000);

const it = test.extend<{ valkey: GlideClient }>({
    valkey: async ({}, use) => {
        const container = await new GenericContainer("valkey/valkey:8-alpine")
            .withExposedPorts(6379)
            .start();
        let client: GlideClient | undefined;
        try {
            client = await GlideClient.createClient({
                addresses: [
                    {
                        host: container.getHost(),
                        port: container.getMappedPort(6379),
                    },
                ],
            });
            await use(client);
        } finally {
            client?.close();
            await container.stop();
        }
    },
});

async function createVisitor() {
    const userId = randomUUID();
    await db.insert(schema.userTable).values({ id: userId, username: userId.slice(0, 20) });
    return userId;
}

it("erases recent account visits even when the index is incomplete and preserves other accounts", async ({
    valkey,
}) => {
    const userId = await createVisitor();
    const otherId = await createVisitor();
    const destination = { kind: "activity", conversationSlugId: "sample" } as const;
    for (const id of [userId, otherId]) {
        await recordParticipantVisit({ db, userId: id, valkey, destination });
    }
    await recordParticipantVisit({
        db,
        userId,
        valkey,
        destination: { kind: "project", projectId: 1, projectAddress: "riverside" },
    });
    const activity = visitKey({ userId, destination: "activity:sample" });
    const project = visitKey({ userId, destination: "project:1" });
    await valkey.zrem(visitIndex(userId), [activity]);
    expect(await valkey.ttl(activity)).toBeGreaterThan(15 * 86_400);
    const renewLease = async () => {};
    await eraseAccountVisits({ valkey, userId, renewLease });
    await eraseAccountVisits({ valkey, userId, renewLease });
    expect(await valkey.exists([visitIndex(userId), activity, project])).toBe(0);
    expect(await valkey.zcard(visitIndex(otherId))).toBe(1);
    expect(await listParticipantVisits({ db, valkey, userId: otherId })).toMatchObject({
        visits: [destination],
    });
});

it("expires each private visit independently, even when other visits are refreshed", async ({
    valkey,
}) => {
    const owner = { db, valkey, userId: await createVisitor() };
    const project = {
        kind: "project",
        projectId: 1,
        projectAddress: "riverside",
    } as const;
    const activity = {
        kind: "activity",
        conversationSlugId: "sample",
    } as const;
    await recordParticipantVisit({ ...owner, destination: project });
    // Inspect this isolated database before adding the second destination.
    // Shortening the first TTL makes the 30-day boundary testable today.
    const projectKey = visitKey({
        userId: owner.userId,
        destination: "project:1",
    });
    const ttl = await valkey.ttl(projectKey);
    expect(ttl).toBeGreaterThan(2_591_990);
    expect(ttl).toBeLessThanOrEqual(2_592_000);
    await valkey.expire(projectKey, 60);
    await Promise.all([
        recordParticipantVisit({ ...owner, destination: activity }),
        recordParticipantVisit({ ...owner, destination: activity }),
    ]);
    expect(await valkey.ttl(projectKey)).toBeLessThanOrEqual(60);
    expect((await listParticipantVisits(owner)).visits).toHaveLength(2);
    expect(
        (await listParticipantVisits({ db, valkey, userId: "another" })).visits,
    ).toEqual([]);
    await recordParticipantVisit({ ...owner, destination: project });
    expect(await valkey.ttl(projectKey)).toBeGreaterThan(2_591_990);
    await valkey.expire(projectKey, 0);
    expect((await listParticipantVisits(owner)).visits).toEqual([
        { ...activity, visitedAt: expect.any(Number) },
    ]);
}, 60_000);

it("pages beyond fifty destinations without eviction and keeps the cursor stable on refresh", async ({
    valkey,
}) => {
    const owner = { db, valkey, userId: await createVisitor() };
    const projects = Array.from({ length: 85 }, (_, i) => ({
        kind: "project" as const,
        projectId: i + 1,
        projectAddress: `item-${String(i)}`,
    }));
    for (const destination of projects)
        await recordParticipantVisit({ ...owner, destination });
    const first = await listParticipantVisits(owner);
    await recordParticipantVisit({
        ...owner,
        destination: {
            kind: "project",
            projectId: 85,
            projectAddress: "renamed",
        },
    });
    const second = await listParticipantVisits({
        ...owner,
        before: first.next,
    });
    const last = await listParticipantVisits({ ...owner, before: second.next });
    expect(
        [...first.visits, ...second.visits, ...last.visits].map(
            (v) => v.kind === "project" && v.projectAddress,
        ),
    ).toEqual(projects.map((p) => p.projectAddress).toReversed());
    expect(last.next).toBeUndefined();
    expect(await valkey.zcard(visitIndex(owner.userId))).toBe(85);
}, 60000);

async function createMappingVisit({
    valkey,
    slugId,
}: {
    valkey: GlideClient;
    slugId: string;
}) {
    const userId = randomUUID();
    await db
        .insert(schema.userTable)
        .values({ id: userId, username: `visitor_${slugId}` });
    const [parent] = await db
        .insert(schema.projectTable)
        .values({
            slug: `visits-${slugId}`,
            title: "Park",
            directoryVisibility: "unlisted",
        })
        .returning();
    if (!parent) throw new Error("Missing parent");
    const projectId = parent.id;
    const [overview] = await db
        .insert(schema.projectContentTable)
        .values({ projectId, title: parent.title })
        .returning();
    const [config] = await db
        .insert(schema.polisConversationConfigTable)
        .values({})
        .returning();
    if (!overview || !config)
        throw new Error("Missing overview or configuration");
    await db
        .update(schema.projectTable)
        .set({ currentContentId: overview.id })
        .where(eq(schema.projectTable.id, projectId));
    const [child] = await db
        .insert(schema.conversationTable)
        .values({ projectId, slugId, polisConfigId: config.id })
        .returning();
    if (!child) throw new Error("Missing activity");
    const [content] = await db
        .insert(schema.conversationContentTable)
        .values({ conversationId: child.id, title: "Park ideas" })
        .returning();
    if (!content) throw new Error("Missing activity content");
    await db
        .update(schema.conversationTable)
        .set({ currentContentId: content.id })
        .where(eq(schema.conversationTable.id, child.id));
    const owner = { db, userId, valkey };
    const read = async () =>
        (await accountVisits({ ...owner, request: { language: "en" } })).visits;
    await saveAccountVisit({
        ...owner,
        target: { kind: "activity", conversationSlugId: child.slugId },
    });
    return {
        read,
        owner,
        userId,
        projectId,
        parent,
        sourceVersion: overview.publicId,
        conversationId: child.id,
        polisConfigId: config.id,
        conversationContentId: content.id,
    };
}

it("rejects a delayed visit and stale authorizations after account cleanup", async ({ valkey }) => {
    const slugId = "late0001";
    const { owner, userId, parent } = await createMappingVisit({ valkey, slugId });
    const activity = { kind: "activity", conversationSlugId: slugId } as const;
    const invoke = valkey.invokeScript.bind(valkey);
    vi.spyOn(valkey, "invokeScript").mockImplementationOnce(async (script, options) => {
        const now = new Date();
        await db.update(schema.userTable).set({
            isDeleted: true,
            deletedAt: now,
            deletionReason: "account_deletion",
            deletionRequestedAt: now,
        }).where(eq(schema.userTable.id, userId));
        await eraseAccountVisits({ valkey, userId, renewLease: async () => {} });
        expect(await valkey.exists([visitWriteToken(userId)])).toBe(0);
        return await invoke(script, options);
    });
    expect(await saveAccountVisit({ ...owner, target: activity })).toEqual({ confirmed: false });
    expect(await saveAccountVisit({ ...owner, target: activity })).toEqual({ confirmed: false });
    expect(await saveAccountVisit({
        ...owner,
        target: { kind: "project", projectAddress: `p_${parent.slugId}` },
    })).toEqual({ confirmed: false });
    expect(await valkey.exists([
        visitIndex(userId),
        visitKey({ userId, destination: `activity:${slugId}` }),
        visitKey({ userId, destination: `project:${String(parent.id)}` }),
    ])).toBe(0);
    const ttl = await valkey.ttl(visitWriteToken(userId));
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(30);
});

it("opens a card for its visitor until expiry and independently for an active contributor", async ({ valkey }) => {
    const slugId = "visited";
    const { userId, parent, sourceVersion, conversationId, polisConfigId } =
        await createMappingVisit({ valkey, slugId });
    const navigate = async (readerId: string) =>
        (await fetchProjectNavigation({
            db,
            readerId,
            valkey,
            request: {
                projectAddress: `p_${parent.slugId}`,
                expectedIdentity: sourceVersion,
                conversationSlugIds: [],
            },
        })).matches.map((row) => row.conversationSlugId);
    expect(await navigate(randomUUID())).toEqual([]);
    expect(await navigate(userId)).toEqual([slugId]);
    await valkey.expire(visitKey({ userId, destination: `activity:${slugId}` }), 0);
    expect(await navigate(userId)).toEqual([]);
    await db.insert(schema.opinionSubmissionTable).values({
        authorId: userId,
        conversationId,
        polisConfigId,
        slugId: "abcdefghijklmnopqrstu2",
        content: "Extend the walking trail",
    });
    expect(await navigate(userId)).toEqual([slugId]);
});

it("distinguishes a pending statement from rejection, seeds and moderation of published content", async ({
    valkey,
}) => {
    const {
        read,
        userId,
        conversationId,
        polisConfigId,
        conversationContentId,
    } = await createMappingVisit({ valkey, slugId: "park456" });
    const reviewer = randomUUID();
    await db
        .insert(schema.userTable)
        .values({ id: reviewer, username: "park_reviewer" });
    const author = { authorId: userId, conversationId };
    await db.insert(schema.opinionSubmissionTable).values({
        ...author,
        polisConfigId,
        slugId: "abcdefghijklmnopqrstuv",
        content: "Extend the river path",
    });
    expect(await read()).toMatchObject([{ participated: true }]);
    await db
        .update(schema.opinionSubmissionTable)
        .set({
            status: "rejected",
            reviewedByUserId: reviewer,
            resolvedAt: new Date(),
        })
        .where(eq(schema.opinionSubmissionTable.authorId, userId));
    expect(await read()).toMatchObject([{ participated: false }]);
    const [statement] = await db
        .insert(schema.opinionTable)
        .values({ ...author, slugId: "river456", isSeed: true })
        .returning();
    const [content] = await db
        .insert(schema.opinionContentTable)
        .values({
            conversationContentId,
            opinionId: statement.id,
            content: "Improve the river path",
        })
        .returning();
    const sameStatement = eq(schema.opinionTable.id, statement.id);
    await db
        .update(schema.opinionTable)
        .set({ currentContentId: content.id })
        .where(sameStatement);
    expect(await read()).toMatchObject([{ participated: false }]);
    await db
        .update(schema.opinionTable)
        .set({ isSeed: false })
        .where(sameStatement);
    await db.insert(schema.opinionModerationTable).values({
        opinionId: statement.id,
        authorId: reviewer,
        moderationAction: "hide",
        moderationReason: "off_topic",
    });
    expect(await read()).toMatchObject([{ participated: true }]);
    await db
        .update(schema.opinionModerationTable)
        .set({ moderationAction: "move" })
        .where(eq(schema.opinionModerationTable.opinionId, statement.id));
    expect(await read()).toMatchObject([{ participated: true }]);
    await db
        .update(schema.opinionTable)
        .set({ deletedAt: new Date(), currentContentId: null })
        .where(sameStatement);
    expect(await read()).toMatchObject([{ participated: false }]);
}, 60_000);

it("does not record a cached public overview against a new address holder", async ({
    valkey,
}) => {
    const original = await createMappingVisit({ valkey, slugId: "oldpark" });
    const current = await createMappingVisit({ valkey, slugId: "newpark" });
    const projectAddress = "park-garden";
    await db.insert(schema.projectPublicSlugTable).values({
        projectId: current.projectId,
        slug: projectAddress,
        isCurrent: true,
    });
    await db
        .update(schema.projectTable)
        .set({ directoryVisibility: "listed" })
        .where(eq(schema.projectTable.id, current.projectId));
    const record = (projectIdentity: string) =>
        saveAccountVisit({
            ...original.owner,
            target: { kind: "project", projectAddress, projectIdentity },
        });
    await expect(record(original.sourceVersion)).resolves.toEqual({
        confirmed: false,
    });
    expect(await original.read()).toMatchObject([{ kind: "activity" }]);
    await expect(record(current.sourceVersion)).resolves.toEqual({
        confirmed: true,
    });
    expect(await original.read()).toMatchObject([
        { kind: "project", projectAddress },
        { kind: "activity" },
    ]);
}, 60_000);

it("keeps survey history scoped to project visits while activity links always include the parent", async ({
    valkey,
}) => {
    const { read, owner, userId, projectId, parent } = await createMappingVisit(
        { valkey, slugId: "park123" },
    );
    const questionId = randomUUID();
    const choice=randomUUID();
    const respond=await seedProjectSurvey({db,projectId,questions:[{id:questionId,options:[{id:choice,label:"A"},{id:randomUUID(),label:"B"}]}]});
    const previous=await respond({userId,questionId});
    const invitation = `p_${parent.slugId}`;
    const openOverview = async () =>
        await saveAccountVisit({
            ...owner,
            target: { kind: "project", projectAddress: invitation },
        });
    await openOverview();
    const opened = await read();
    expect(opened).toMatchObject([
        { kind: "project", participated: false },
        {
            kind: "activity",
            participated: false,
            projectAddress: invitation,
        },
    ]);
    await valkey.expire(
        visitKey({ userId, destination: `project:${String(projectId)}` }),
        0,
    );
    await respond({userId,questionId,choice,previous});
    expect(await read()).toMatchObject([
        { kind: "activity", participated: false, projectAddress: invitation },
    ]);
    await openOverview();
    expect(await read()).toMatchObject([
        { kind: "project", participated: true },
        { kind: "activity", participated: false, projectAddress: invitation },
    ]);
    await db.insert(schema.projectPublicSlugTable).values({
        projectId,
        slug: "park-public",
        isCurrent: true,
    });
    await db
        .update(schema.projectTable)
        .set({ directoryVisibility: "listed" })
        .where(eq(schema.projectTable.id, projectId));
    await saveAccountVisit({
        ...owner,
        target: { kind: "project", projectAddress: "park-public" },
    });
    expect(await read()).toMatchObject([
        { kind: "project", projectAddress: "park-public" },
        { kind: "activity", projectAddress: "park-public" },
    ]);
    await db
        .update(schema.projectTable)
        .set({ directoryVisibility: "unlisted" })
        .where(eq(schema.projectTable.id, projectId));
    expect(await read()).toMatchObject([
        { kind: "project", projectAddress: "park-public" },
        { kind: "activity", projectAddress: "park-public" },
    ]);
}, 60_000);

it("removes visits to deleted projects and activities without erasing a concurrent refresh", async ({
    valkey,
}) => {
    const owner = { db, valkey, userId: await createVisitor() };
    const deletedAt = new Date();
    const projects = await db
        .insert(schema.projectTable)
        .values([
            {
                slug: "deleted-project",
                title: "Deleted",
                directoryVisibility: "listed",
            },
            {
                slug: "unlisted-project",
                title: "Unlisted",
                directoryVisibility: "unlisted",
            },
            {
                slug: "unlisted-project",
                title: "Former holder of the same slug",
                directoryVisibility: "unlisted",
                deletedAt,
            },
        ])
        .returning();
    const [parent, unlisted, former] = projects;
    if (!parent || !unlisted || !former)
        throw new Error("Missing test projects");
    const deletedProject = {
        kind: "project",
        projectId: parent.id,
        projectAddress: parent.slug,
    } as const;
    const unlistedProject = {
        kind: "project",
        projectId: unlisted.id,
        projectAddress: `p_${unlisted.slugId}`,
    } as const;
    const child = {
        kind: "activity",
        conversationSlugId: "child123",
    } as const;
    const deletedActivity = {
        kind: "activity",
        conversationSlugId: "gone1234",
    } as const;
    const [childConfig, deletedConfig] = await db
        .insert(schema.polisConversationConfigTable)
        .values([{}, {}])
        .returning();
    if (childConfig === undefined || deletedConfig === undefined)
        throw new Error("Missing test activity configurations");
    const [childRow] = await db
        .insert(schema.conversationTable)
        .values([
            {
                projectId: parent.id,
                slugId: child.conversationSlugId,
                polisConfigId: childConfig.id,
            },
            {
                projectId: unlisted.id,
                slugId: deletedActivity.conversationSlugId,
                polisConfigId: deletedConfig.id,
                deletedAt,
            },
        ])
        .returning();
    if (childRow === undefined) throw new Error("Missing test activity");
    const [content] = await db
        .insert(schema.conversationContentTable)
        .values({ conversationId: childRow.id, title: "Still has content" })
        .returning();
    if (content === undefined) throw new Error("Missing activity content");
    await db
        .update(schema.conversationTable)
        .set({ currentContentId: content.id })
        .where(eq(schema.conversationTable.id, childRow.id));
    // Simulate a deleted parent with a child row the deletion did not touch.
    await db
        .update(schema.projectTable)
        .set({ deletedAt })
        .where(eq(schema.projectTable.id, parent.id));
    for (const destination of [
        deletedProject,
        {
            kind: "project" as const,
            projectId: former.id,
            projectAddress: `p_${former.slugId}`,
        },
        child,
        deletedActivity,
        unlistedProject,
    ]) {
        await recordParticipantVisit({ ...owner, destination });
    }

    const historyKey = visitKey({
        userId: owner.userId,
        destination: `project:${String(parent.id)}`,
    });
    const beforeCheck = await valkey.get(historyKey);
    const databaseError = new Error("PostgreSQL unavailable");
    const select = vi.spyOn(db, "select").mockImplementationOnce(() => {
        throw databaseError;
    });
    try {
        await expect(listParticipantVisits(owner)).rejects.toBe(databaseError);
        expect(await valkey.get(historyKey)).toBe(beforeCheck);
    } finally {
        select.mockRestore();
    }

    const nextVisit = { ...deletedProject, visitedAt: Date.now() + 1000 };
    const invokeScript = valkey.invokeScript.bind(valkey);
    const cleanup = vi.spyOn(valkey, "invokeScript");
    cleanup.mockRejectedValueOnce(new Error("Valkey cleanup unavailable"));
    const visibleVisits = [
        { ...unlistedProject, visitedAt: expect.any(Number) },
    ];
    expect((await listParticipantVisits(owner)).visits).toEqual(visibleVisits);
    expect(await valkey.get(historyKey)).toBe(beforeCheck);

    cleanup.mockImplementationOnce(async (script, options) => {
        // The value changed after History read it.
        await valkey.set(historyKey, JSON.stringify(nextVisit));
        return await invokeScript(script, options);
    });
    expect((await listParticipantVisits(owner)).visits).toEqual(visibleVisits);
    expect(await valkey.get(historyKey)).toBe(JSON.stringify(nextVisit));
    expect(
        await valkey.get(
            visitKey({
                userId: owner.userId,
                destination: `project:${String(former.id)}`,
            }),
        ),
    ).toBeNull();
    expect(
        await valkey.get(
            visitKey({
                userId: owner.userId,
                destination: "activity:child123",
            }),
        ),
    ).toBeNull();
    expect(
        await valkey.get(
            visitKey({
                userId: owner.userId,
                destination: "activity:gone1234",
            }),
        ),
    ).toBeNull();
}, 60_000);
