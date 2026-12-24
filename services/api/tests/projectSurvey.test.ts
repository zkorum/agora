import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { withReplicas } from "drizzle-orm/pg-core";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { resolveManagementProject } from "../src/service/draftManagementAccess.js";
import { getSurveyParticipationStatus } from "../src/service/surveyParticipation.js";
import {
    geographicReportRows,
    readGeography,
} from "../src/service/survey/geography.js";
import { resolveGeographicAnswer } from "../src/service/survey/geographicAnswer.js";
import { loadSurveyQuestions } from "../src/service/survey/questions.js";
import { deriveSurveyQuestionFormItem } from "../src/service/survey/form.js";
import { resolveProjectSurveyQuestionBookmark } from "../src/service/managementLinks.js";
import {
    fetchProjectSurvey,
    saveProjectSurvey,
} from "../src/service/projectSurvey.js";
import {
    contentTranslationWorkTable,
    geographicAreaTable,
    geographicDatasetTable,
    surveyConfigTable,
    conversationContentTable,
    conversationTable,
    organizationMembershipTable,
    organizationTable,
    projectContentTable,
    projectOrganizationOwnershipTable,
    projectTable,
    projectTranslationTargetLanguageTable,
    realtimeEventOutboxTable,
    surveyQuestionContentTable,
    surveyQuestionTable,
    surveyResponseTable,
    userTable,
} from "../src/shared-backend/schema.js";
import { projectSurveySchema } from "../src/shared/projectSurvey.js";
import { Dto } from "../src/shared/types/dto.js";
import { zodSSEConversationSurveyUpdatedData } from "../src/shared/types/sse.js";
import { readDbFixtureSql } from "./dbFixture.js";
import { waitForBlockedQueries } from "./waitForBlockedQueries.js";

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
    await db.execute(sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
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
    if (!organization) throw new Error("Missing test organization");
    organizationId = organization.id;
    await db
        .insert(organizationMembershipTable)
        .values({ organizationId, userId, role: "admin" });
    await createProject({
        slug: projectSlug,
        dynamicTranslationEnabled: false,
    });
}, 120_000);

async function createProject({
    slug,
    dynamicTranslationEnabled,
}: {
    slug: string;
    dynamicTranslationEnabled: boolean;
}) {
    const [project] = await db
        .insert(projectTable)
        .values({
            slug,
            dynamicTranslationEnabled,
            title: "River",
            directoryVisibility: "unlisted",
        })
        .returning({ id: projectTable.id });
    if (!project) throw new Error("Missing test project");
    const [content] = await db
        .insert(projectContentTable)
        .values({ projectId: project.id, title: "River" })
        .returning({ id: projectContentTable.id });
    if (!content) throw new Error("Missing test project content");
    await db
        .update(projectTable)
        .set({ currentContentId: content.id })
        .where(eq(projectTable.id, project.id));
    await db
        .insert(projectOrganizationOwnershipTable)
        .values({ organizationId, projectId: project.id });
    return project.id;
}

afterAll(async () => {
    await client?.end({ timeout: 5 });
    await container?.stop();
}, 120_000);

it("resolves broader alternatives and only restores the participant's own geographic choice", async () => {
    const edition = "a".repeat(64);
    const original = "b".repeat(64);
    await db.insert(geographicDatasetTable).values([
        { edition: original, areaCount: 5, revision: 1 },
        { edition, areaCount: 6, revision: 2 },
    ]);
    await db.insert(geographicAreaTable).values([
        {
            edition,
            validFrom: 2,
            code: "BR",
            level: "country",
            name: "Brazil",
            localizedNames: { fr: "Brésil" },
            ancestors: [],
            search: "brazil\nbrasil\n巴西\nbresil\n",
        },
        {
            edition: original,
            validFrom: 1,
            code: "FR",
            level: "country",
            name: "France",
            ancestors: [],
            search: "france",
        },
        {
            edition: original,
            validFrom: 1,
            code: "SP",
            level: "subdivision",
            name: "São Paulo",
            localizedNames: { fr: "São Paulo, Brésil" },
            ancestors: ["BR"],
            search: "sao paulo",
        },
        {
            edition: original,
            validFrom: 1,
            code: "RJ",
            level: "subdivision",
            name: "Rio de Janeiro",
            ancestors: ["BR"],
            search: "rio de janeiro",
        },
        {
            edition: original,
            validFrom: 1,
            code: "CP",
            level: "municipality",
            name: "Campinas",
            ancestors: ["BR", "SP"],
            search: "campinas",
        },
        {
            edition: original,
            validFrom: 1,
            code: "29",
            level: "district",
            name: "Finistère",
            ancestors: ["FR"],
            search: "finistere",
        },
    ]);
    const countries = await readGeography({
        db,
        displayLanguage: "fr",
        input: {
            coverage: [],
            search: "巴西",
            answers: {
                edition,
                coverage: [],
                level: "country",
                resolved: [{ code: "BR", level: "country" }],
                outside: false,
            },
        },
    });
    expect(countries.areas).toMatchObject([{ code: "BR", name: "Brésil" }]);
    const local = await readGeography({
        db,
        input: { edition, coverage: ["BR", "FR"], level: "municipality" },
    });
    expect(local.configuration?.resolved).toEqual([
        { code: "BR", level: "subdivision" },
        { code: "FR", level: "district" },
    ]);
    expect(
        (
            await readGeography({
                db,
                input: { edition, coverage: ["SP"] },
            })
        ).levels,
    ).toEqual(["municipality"]);
    const { configuration } = await readGeography({
        db,
        input: { coverage: ["BR", "FR"], level: "district" },
    });
    expect(configuration?.resolved).toEqual([
        { code: "BR", level: "subdivision" },
        { code: "FR", level: "district" },
    ]);
    const slug = "geographic-survey";
    const projectId = await createProject({
        slug,
        dynamicTranslationEnabled: false,
    });
    const survey = projectSurveySchema.parse({
        questions: [
            {
                id: randomUUID(),
                prompt: "Where?",
                multiple: false,
                required: true,
                geography: configuration,
                options: [],
            },
        ],
    });
    await saveProjectSurvey({
        db,
        userId,
        request: { projectSlug: slug, projectId, expectedRevision: 0, survey },
    });
    const [surveyConfig] = await db
        .select()
        .from(surveyConfigTable)
        .where(eq(surveyConfigTable.projectId, projectId));
    const load = async () =>
        (await loadSurveyQuestions({ db, surveyConfig })).questions[0];
    const question = await load();
    const [activity] = await db
        .insert(conversationTable)
        .values({
            projectId,
            slugId: "georeprt",
            conversationType: "gathering",
            gatheringConfigId: 99,
        })
        .returning({ id: conversationTable.id });
    await expect(
        getSurveyParticipationStatus({
            db,
            conversationId: activity.id,
            participantId: outsider,
        }),
    ).resolves.toMatchObject({
        surveyGate: { status: "not_started", canParticipate: false },
    });
    const resolve = async (id: string) =>
        await db.transaction(
            async (tx) =>
                await resolveGeographicAnswer({
                    db: tx,
                    question,
                    project: true,
                    now: new Date(),
                    answer: { questionType: "choice", optionSlugIds: [id] },
                }),
        );
    await expect(resolve("geo:CP")).rejects.toMatchObject({ statusCode: 400 });
    await expect(resolve("geo:!")).rejects.toMatchObject({ statusCode: 400 });
    const answer = await resolve("geo:SP");
    await resolve("geo:29");
    const saved = await load();
    const report = async () =>
        geographicReportRows({
            db,
            conversationId: activity.id,
            displayLanguage: "fr",
            rows: [
                {
                    scope: "overall",
                    surveyScope: "project",
                    questionId: saved.slugId,
                    questionType: "choice",
                    question: "Where?",
                    optionId: answer.optionSlugIds[0],
                    option: "São Paulo",
                    clusterId: "",
                    clusterLabel: "",
                    count: 5,
                    isSuppressed: false,
                    isPublicAggregateSuppressionEnabled: true,
                },
            ],
        });
    expect(await report()).toMatchObject([
        {
            option: "São Paulo, Brésil",
            geographicPath: [
                { code: "BR", name: "Brésil" },
                { code: "SP", name: "São Paulo, Brésil" },
            ],
        },
    ]);
    expect(
        deriveSurveyQuestionFormItem({
            question: saved,
            storedAnswer: undefined,
        }).options,
    ).toEqual([]);
    expect(
        deriveSurveyQuestionFormItem({
            question: saved,
            storedAnswer: {
                ...answer,
                answerId: 1,
                answeredQuestionSemanticVersion: 1,
            },
        }).options,
    ).toEqual([
        { optionSlugId: "geo:SP", optionText: "São Paulo", displayOrder: 0 },
    ]);
    expect(
        (await fetchProjectSurvey({ db, userId, projectSlug: slug })).survey
            ?.questions[0].options,
    ).toEqual([]);
    await saveProjectSurvey({
        db,
        userId,
        request: {
            projectSlug: slug,
            projectId,
            expectedRevision: 1,
            survey: {
                questions: [
                    { ...survey.questions[0], prompt: "Where do you live?" },
                ],
            },
        },
    });
    expect(await resolve("geo:SP")).toEqual(answer);
    expect((await load()).currentSemanticVersion).toBe(1);
    if (!configuration) throw new Error("Missing geography configuration");
    const changeOutside = async (expectedRevision: number) =>
        await saveProjectSurvey({
            db,
            userId,
            request: {
                projectSlug: slug,
                projectId,
                expectedRevision,
                survey: {
                    questions: [
                        {
                            ...survey.questions[0],
                            geography: {
                                ...configuration,
                                outside: true,
                                outsideLabel:
                                    expectedRevision === 2
                                        ? "Elsewhere"
                                        : "Outside",
                            },
                        },
                    ],
                },
            },
        });
    await changeOutside(2);
    await expect(resolve("geo:SP")).rejects.toMatchObject({ statusCode: 409 });
    const updated = await load();
    expect(updated.options).toEqual([]);
    expect(await report()).toMatchObject([
        { geographicPath: [{ code: "BR" }, { code: "SP" }] },
    ]);
    await db.transaction(
        async (tx) =>
            await resolveGeographicAnswer({
                db: tx,
                question: updated,
                project: true,
                now: new Date(),
                answer: { questionType: "choice", optionSlugIds: ["geo:!"] },
            }),
    );
    await changeOutside(3);
    const renamed = await load();
    expect(renamed.currentSemanticVersion).toBe(updated.currentSemanticVersion);
    expect(renamed.options).toMatchObject([
        { geographicId: "geo:!", optionText: "Outside" },
    ]);
});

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
    const project = await resolveManagementProject({
        db,
        userId,
        projectId: initial.projectId,
    });
    if (!project) throw new Error("Missing authorized project");
    const pin = {
        db,
        userId,
        projectSlugId: project.projectSlugId,
        version: 1,
        questionReference: survey.questions[0].id,
    };
    const bookmark = await resolveProjectSurveyQuestionBookmark(pin);
    if (!bookmark) throw new Error("Missing question bookmark");
    expect(bookmark.questionSlugId).toMatch(/^[A-Za-z0-9_-]{8}$/);
    const canonicalPin = { ...pin, questionReference: bookmark.questionSlugId };
    expect(await resolveProjectSurveyQuestionBookmark(canonicalPin)).toEqual(
        bookmark,
    );
    expect(
        await resolveProjectSurveyQuestionBookmark({
            ...pin,
            userId: outsider,
        }),
    ).toBeUndefined();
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
                            textChangeIsSemantic: true,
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
    expect(
        await resolveProjectSurveyQuestionBookmark(canonicalPin),
    ).toBeUndefined();
    expect(
        await resolveProjectSurveyQuestionBookmark({
            ...canonicalPin,
            version: 2,
        }),
    ).toEqual({ ...bookmark, version: 2 });
    const removal = { ...request, survey: null, expectedRevision: 2 };
    expect(
        await saveProjectSurvey({ db, userId, request: removal }),
    ).toMatchObject({ revision: 3, survey: undefined });
    expect(
        await resolveProjectSurveyQuestionBookmark({
            ...canonicalPin,
            version: 2,
        }),
    ).toBeUndefined();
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

it("retires a first response committed while the editor waits for the project", async () => {
    const slug = "concurrent-survey";
    const projectId = await createProject({
        slug,
        dynamicTranslationEnabled: false,
    });
    const target = { projectId, projectSlug: slug };
    await saveProjectSurvey({
        db,
        userId,
        request: {
            ...target,
            expectedRevision: 0,
            survey: projectSurveySchema.parse({
                questions: [
                    {
                        id: randomUUID(),
                        prompt: "Where?",
                        required: false,
                        multiple: false,
                        options: ["Here", "Away"].map((label) => ({
                            id: randomUUID(),
                            label,
                        })),
                    },
                ],
            }),
        },
    });
    const { retirement } = await db.transaction(async (tx) => {
        await tx
            .select({ id: projectTable.id })
            .from(projectTable)
            .where(eq(projectTable.id, projectId))
            .for("key share");
        const retirement = saveProjectSurvey({
            db,
            userId,
            request: { ...target, expectedRevision: 1, survey: null },
        });
        await waitForBlockedQueries({ db, databaseName: "postgres" });
        await tx.insert(surveyResponseTable).values({
            projectId,
            participantId: outsider,
            completedAt: new Date(),
        });
        return { retirement };
    });
    await retirement;
    expect(
        await db
            .select({ completedAt: surveyResponseTable.completedAt })
            .from(surveyResponseTable)
            .where(eq(surveyResponseTable.projectId, projectId)),
    ).toEqual([{ completedAt: null }]);
});

it("rejects reusing a retired option identity without publishing a revision", async () => {
    const slug = "option-identity";
    const projectId = await createProject({
        slug,
        dynamicTranslationEnabled: false,
    });
    const id = randomUUID();
    const options = ["Yes", "No", "Other"].map((label) => ({
        id: randomUUID(),
        label,
    }));
    const publish = (expectedRevision: number) =>
        saveProjectSurvey({
            db,
            userId,
            request: {
                projectSlug: slug,
                projectId,
                expectedRevision,
                survey: projectSurveySchema.parse({
                    questions: [
                        {
                            id,
                            prompt: "Which?",
                            required: false,
                            multiple: false,
                            options:
                                expectedRevision === 1
                                    ? options.slice(0, 2)
                                    : options,
                        },
                    ],
                }),
            },
        });
    await publish(0);
    await publish(1);
    await expect(publish(2)).rejects.toMatchObject({ statusCode: 400 });
    expect(
        (await fetchProjectSurvey({ db, userId, projectSlug: slug })).revision,
    ).toBe(2);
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

it("prepares each shared question once per eligible language and wording revision", async () => {
    const slug = "shared-languages";
    const projectId = await createProject({
        slug,
        dynamicTranslationEnabled: true,
    });
    await db.insert(projectTranslationTargetLanguageTable).values([
        { projectId, languageCode: "es" },
        { projectId, languageCode: "fr" },
    ]);
    for (const index of [0, 1]) {
        const [activity] = await db
            .insert(conversationTable)
            .values({
                projectId,
                slugId: `lang${index}`,
                conversationType: "gathering",
                gatheringConfigId: index + 1,
            })
            .returning();
        if (!activity) throw new Error("Missing test activity");
        const conversationId = activity.id;
        const [content] = await db
            .insert(conversationContentTable)
            .values({
                conversationId,
                title: "Ideas",
                sourceLanguageCode: "en",
            })
            .returning();
        if (!content) throw new Error("Missing test activity content");
        await db
            .update(conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(conversationTable.id, conversationId));
    }

    const id = randomUUID();
    const options = ["One", "Two"].map((label) => ({
        id: randomUUID(),
        label,
    }));
    const wake = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    async function save(expectedRevision: number) {
        const survey = projectSurveySchema.parse({
            questions: [
                {
                    id,
                    prompt: expectedRevision === 0 ? "Which?" : "Which one?",
                    required: false,
                    multiple: false,
                    options,
                },
            ],
        });
        await saveProjectSurvey({
            db,
            userId,
            enqueueTranslationWork: wake,
            request: { projectSlug: slug, projectId, expectedRevision, survey },
        });
    }
    await save(0);
    await save(0);
    await save(1);
    const changes = await db
        .select({ payload: realtimeEventOutboxTable.payload })
        .from(realtimeEventOutboxTable)
        .where(
            eq(
                realtimeEventOutboxTable.eventType,
                "conversation_survey_updated",
            ),
        );
    expect(
        changes
            .map(({ payload }) =>
                zodSSEConversationSurveyUpdatedData.parse(payload),
            )
            .filter((event) => event.configChanged)
            .map((event) => event.conversationSlugId)
            .sort(),
    ).toEqual(["lang0", "lang0", "lang1", "lang1"]);
    const work = contentTranslationWorkTable;
    const rows = await db
        .select({
            prompt: surveyQuestionContentTable.questionText,
            language: work.displayLanguageCode,
            conversationId: work.conversationId,
        })
        .from(work)
        .innerJoin(
            surveyQuestionContentTable,
            eq(surveyQuestionContentTable.id, work.surveyQuestionContentId),
        )
        .innerJoin(
            surveyQuestionTable,
            eq(
                surveyQuestionTable.id,
                surveyQuestionContentTable.surveyQuestionId,
            ),
        )
        .where(eq(surveyQuestionTable.projectQuestionId, id))
        .orderBy(work.surveyQuestionContentId, work.displayLanguageCode);
    expect(rows).toEqual(
        ["Which?", "Which one?"].flatMap((prompt) =>
            ["en", "es", "fr"].map((language) => ({
                prompt,
                language,
                conversationId: null,
            })),
        ),
    );
    expect(wake).toHaveBeenCalledTimes(2);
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
