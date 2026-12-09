import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { withReplicas } from "drizzle-orm/pg-core";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
    fetchProjectSurvey,
    saveProjectSurvey,
} from "../src/service/projectSurvey.js";
import {
    organizationMembershipTable,
    organizationTable,
    premiumFeatureEntitlementTable,
    projectContentTable,
    projectOrganizationOwnershipTable,
    projectTable,
    userTable,
} from "../src/shared-backend/schema.js";
import { projectSurveySchema } from "../src/shared/projectSurvey.js";
import { Dto } from "../src/shared/types/dto.js";
import { readDbFixtureSql } from "./dbFixture.js";

vi.mock("../src/app.js", () => ({
    config: {},
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

let container: StartedTestContainer | undefined;
let client: postgres.Sql | undefined;
let db: PostgresJsDatabase;
const userId = randomUUID();
const outsider = randomUUID();
const projectSlug = "river-survey";
let organizationId: number;

beforeAll(async () => {
    container = await new GenericContainer("postgres:16-alpine")
        .withEnvironment({ POSTGRES_PASSWORD: "postgres" })
        .withExposedPorts(5432)
        .start();
    client = postgres({
        host: container.getHost(),
        port: container.getMappedPort(5432),
        database: "postgres",
        username: "postgres",
        password: "postgres",
    });
    db = drizzle({ client });
    await db.execute(sql.raw(readDbFixtureSql("project-survey.sql")));
    await db.insert(userTable).values([
        { id: userId, username: "owner" },
        { id: outsider, username: "outsider" },
    ]);
    const [organization] = await db
        .insert(organizationTable)
        .values({
            slug: "river-org",
            displayName: "River",
            defaultLanguageCode: "en",
            directoryVisibility: "listed",
            isFullImagePath: false,
        })
        .returning({ id: organizationTable.id });
    const [project] = await db
        .insert(projectTable)
        .values({
            slug: projectSlug,
            title: "River",
            directoryVisibility: "unlisted",
        })
        .returning({ id: projectTable.id });
    if (!organization || !project)
        throw new Error("Missing test project or organization");
    const [content] = await db
        .insert(projectContentTable)
        .values({ projectId: project.id, title: "River" })
        .returning({ id: projectContentTable.id });
    if (!content) throw new Error("Missing test project content");
    await db
        .update(projectTable)
        .set({ currentContentId: content.id })
        .where(eq(projectTable.id, project.id));
    organizationId = organization.id;
    await db
        .insert(organizationMembershipTable)
        .values({ organizationId, userId, role: "admin" });
    await db
        .insert(projectOrganizationOwnershipTable)
        .values({ organizationId, projectId: project.id });
}, 120_000);

afterAll(async () => {
    await client?.end({ timeout: 5 });
    await container?.stop();
}, 120_000);

it("authorizes project edits, keeps exactly one winning revision, and records explicit removal", async () => {
    const initial = await fetchProjectSurvey({ db, userId, projectSlug });
    expect(initial.revision).toBe(0);
    expect(initial.survey).toBeUndefined();
    const survey = projectSurveySchema.parse({
        questions: [
            {
                id: randomUUID(),
                prompt: "Do you live here?",
                options: ["Yes", "No"].map((label) => ({
                    id: randomUUID(),
                    label,
                })),
                required: false,
                multiple: false,
            },
        ],
    });
    const request = {
        projectSlug,
        projectId: initial.projectId,
        expectedRevision: 0,
        survey,
    };
    await expect(
        fetchProjectSurvey({ db, userId: outsider, projectSlug }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
        saveProjectSurvey({ db, userId, request }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await db
        .insert(premiumFeatureEntitlementTable)
        .values({ organizationId, feature: "survey", startsAt: new Date(0) });
    await expect(
        saveProjectSurvey({ db, userId: outsider, request }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
        saveProjectSurvey({
            db,
            userId,
            request: { ...request, projectId: initial.projectId + 1 },
        }),
    ).rejects.toMatchObject({ statusCode: 409 });
    const simultaneous = await Promise.all([
        saveProjectSurvey({ db, userId, request }),
        saveProjectSurvey({ db, userId, request }),
    ]);
    expect(simultaneous.map(({ revision }) => revision)).toEqual([1, 1]);
    expect((await saveProjectSurvey({ db, userId, request })).revision).toBe(1);
    await expect(
        saveProjectSurvey({
            db,
            userId,
            request: {
                ...request,
                expectedRevision: 1,
                survey: {
                    questions: survey.questions.map((q) => ({
                        ...q,
                        isPublicAggregateSuppressionEnabled: false,
                    })),
                },
            },
        }),
    ).rejects.toMatchObject({ statusCode: 400 });
    const edits = await Promise.allSettled(
        ["Work", "Study"].map((prompt) =>
            saveProjectSurvey({
                db,
                userId,
                request: {
                    ...request,
                    expectedRevision: 1,
                    survey: {
                        questions: survey.questions.map((q) => ({
                            ...q,
                            prompt,
                            promptSemanticVersion: 2,
                        })),
                    },
                },
            }),
        ),
    );
    expect(
        edits.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(edits).toContainEqual({
        status: "rejected",
        reason: expect.objectContaining({ statusCode: 409 }),
    });
    const updated = await fetchProjectSurvey({ db, userId, projectSlug });
    expect(updated.revision).toBe(2);
    expect(updated.survey?.questions[0]?.semanticVersion).toBe(2);
    const removal = { ...request, survey: null, expectedRevision: 2 };
    expect(
        await saveProjectSurvey({ db, userId, request: removal }),
    ).toMatchObject({ revision: 3, survey: undefined });
    expect(
        (await saveProjectSurvey({ db, userId, request: removal })).revision,
    ).toBe(3);
    await expect(
        saveProjectSurvey({ db, userId, request }),
    ).rejects.toMatchObject({ statusCode: 409 });
    const retired = {
        ...request,
        expectedRevision: 3,
        survey: {
            questions: survey.questions.map((q) => ({
                ...q,
                id: q.id.toUpperCase(),
                isPublicAggregateSuppressionEnabled: false,
            })),
        },
    };
    await expect(
        saveProjectSurvey({
            db,
            userId,
            request: Dto.saveProjectSurveyRequest.parse(retired),
        }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(await fetchProjectSurvey({ db, userId, projectSlug })).toMatchObject(
        { revision: 3, survey: undefined },
    );
});

it("uses current project permissions even when a replica still shows the old membership", async () => {
    const manager = randomUUID();
    await db.insert(userTable).values({ id: manager, username: "manager" });
    await db
        .insert(organizationMembershipTable)
        .values({ organizationId, userId: manager, role: "admin" });
    await db.transaction(
        async (staleReader) => {
            const membership = () =>
                staleReader
                    .select({
                        deletedAt: organizationMembershipTable.deletedAt,
                    })
                    .from(organizationMembershipTable)
                    .where(eq(organizationMembershipTable.userId, manager));
            expect(await membership()).toEqual([{ deletedAt: null }]);
            const routed = withReplicas(db, [staleReader]);
            const state = await fetchProjectSurvey({
                db: routed,
                userId: manager,
                projectSlug,
            });
            await db
                .update(organizationMembershipTable)
                .set({ deletedAt: new Date() })
                .where(eq(organizationMembershipTable.userId, manager));
            expect(await membership()).toEqual([{ deletedAt: null }]);
            await expect(
                fetchProjectSurvey({
                    db: routed,
                    userId: manager,
                    projectSlug,
                }),
            ).rejects.toMatchObject({ statusCode: 403 });
            await expect(
                saveProjectSurvey({
                    db: routed,
                    userId: manager,
                    request: {
                        projectSlug,
                        projectId: state.projectId,
                        expectedRevision: state.revision,
                        survey: null,
                    },
                }),
            ).rejects.toMatchObject({ statusCode: 403 });
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
});

it("rejects unstorable survey text and case-only duplicate UUIDs at the request boundary", () => {
    const option = { id: "ae810000-0010-4233-ab00-a42000022210", label: "Yes" };
    const question = {
        id: randomUUID(),
        prompt: "Local 🌍?",
        multiple: false,
        required: false,
        options: [option, { id: randomUUID(), label: "No" }],
    };
    const request = { projectId: 1, projectSlug, expectedRevision: 0 };
    for (const invalid of [
        { ...question, prompt: "Local\u0000?" },
        {
            ...question,
            options: [option, { id: randomUUID(), label: "\uD800" }],
        },
        {
            ...question,
            options: [option, { id: option.id.toUpperCase(), label: "No" }],
        },
    ]) {
        expect(
            Dto.saveProjectSurveyRequest.safeParse({
                ...request,
                survey: { questions: [invalid] },
            }).success,
        ).toBe(false);
    }
    expect(
        Dto.saveProjectSurveyRequest.safeParse({
            ...request,
            survey: { questions: [question] },
        }).success,
    ).toBe(true);
});
