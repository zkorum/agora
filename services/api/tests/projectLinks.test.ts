import { randomUUID } from "node:crypto";
import { resolveReportTarget } from "../src/service/abuseReport/targets.js";
import {
    createProject,
    getProjectManagementSettings,
    saveProjectManagementSettings,
    updateProjectSlug,
} from "../src/service/administrator/project.js";
import { readFile } from "node:fs/promises";
import { pushTestSchema } from "./pushTestSchema.js";
import { eq } from "drizzle-orm";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Pool } from "pg";
import fastify from "fastify";
import {
    serializerCompiler,
    validatorCompiler,
} from "fastify-type-provider-zod";
import { createTestPostgres } from "./testPostgres.js";
import { seedOpinionGroupSpecs } from "./fixtures/analysisSnapshot.js";
import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it,
    onTestFinished,
    vi,
} from "vitest";
import { conversationPageRoutes } from "../src/controller/conversationPage.js";
import { projectManagementOverviewRoutes } from "../src/controller/projectManagementOverview.js";
import { createContentTranslationAvailabilityService } from "../src/service/contentTranslationAvailability.js";
import {
    changeProjectPublication,
    getProjectShareSettings,
    resolveConversationLink,
    resolveProjectLink,
} from "../src/service/projectLinks.js";
import * as schema from "../src/shared-backend/schema.js";
import { participantProjectPageRoutes } from "../src/controller/participantProjectPage.js";
import { premiumRoutes } from "../src/controller/premium.js";
import {
    fetchParticipantProject,
    fetchProjectPage,
} from "../src/service/projectPage.js";
import {
    listProjectManagement,
    readProjectManagementSearch,
} from "../src/service/projectManagement.js";
import { resolveHistory } from "../src/service/historyPresentation.js";
import {
    getOrCreateDefaultProjectForOrganization,
    lockConversationCreateTarget,
    resolveConversationCreateTarget,
} from "../src/service/projectAccess.js";
import {
    confirmSignupUsername,
    provisionSignup,
} from "../src/service/signup.js";
import { Dto } from "../src/shared/types/dto.js";
import { resolveManagementProject } from "../src/service/draftManagementAccess.js";
import { resolveManagementConversation } from "../src/service/managementLinks.js";

vi.mock("../src/app.js", () => ({
    config: {},
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

describe("project and conversation links", () => {
    const pg = createTestPostgres("project_links");
    let db: PostgresJsDatabase;
    const userId = randomUUID();
    const outsiderId = randomUUID();
    const importedId = randomUUID();
    let ownerOrganizationId: number;
    let legacy: Awaited<ReturnType<typeof addProject>>;
    const unlistedSlug = `project-${randomUUID()}`;
    let unlistedLegacy: Awaited<ReturnType<typeof addProject>>;
    let internal: Awaited<ReturnType<typeof addProject>>;
    let privateOnly: Awaited<ReturnType<typeof addProject>>;
    let orderBackfill: Awaited<ReturnType<typeof addProject>>;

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
            { id: userId, username: "facilitator" },
            { id: outsiderId, username: "outstanding-visitor" },
            { id: importedId, username: "ext_AbC_1", isImported: true },
        ]);
        await db.insert(schema.userDisplayLanguageTable).values({
            userId,
            languageCode: "fr",
        });
        const [original] = await db
            .insert(schema.organizationTable)
            .values({
                slug: `user-${userId.replaceAll("-", "")}`,
                autoProvisionedForUserId: userId,
                displayName: "facilitator",
                defaultLanguageCode: "en",
                directoryVisibility: "unlisted",
                isFullImagePath: false,
            })
            .returning({ id: schema.organizationTable.id });
        await db.insert(schema.organizationLocalizationTable).values({
            organizationId: original.id,
            languageCode: "en",
            displayName: "facilitator",
            description: "",
        });
        await db.insert(schema.organizationMembershipTable).values({
            userId,
            organizationId: original.id,
            role: "admin",
        });
        const [organization] = await db
            .insert(schema.organizationTable)
            .values({
                slug: "council",
                displayName: "Council",
                defaultLanguageCode: "en",
                directoryVisibility: "listed",
                isFullImagePath: false,
            })
            .returning({ id: schema.organizationTable.id });
        ownerOrganizationId = organization.id;
        await db.insert(schema.organizationMembershipTable).values({
            userId,
            organizationId: ownerOrganizationId,
            role: "admin",
        });
        legacy = await addProject({
            slug: "legacy-listed",
            directoryVisibility: "listed",
        });
        unlistedLegacy = await addProject({ slug: unlistedSlug });
        internal = await addProject({
            slug: `org-${String(ownerOrganizationId)}-default`,
            title: "Council",
            autoProvisionedForOrganizationId: ownerOrganizationId,
        });
        const standalone = await addProject({
            slug: "old-standalone",
            title: "facilitator",
            autoProvisionedForOrganizationId: original.id,
            ownerId: original.id,
        });
        await db.insert(schema.projectContactTable).values({
            projectId: standalone.projectId,
            firstName: "Reply contact",
            email: "reply@example.com",
        });
        await addConversation({
            projectId: standalone.projectId,
            slugId: "prior_01",
            isIndexed: false,
        });
        await addConversation({
            projectId: standalone.projectId,
            slugId: "public01",
            title: "Public activity",
            isIndexed: true,
        });
        const [other] = await db
            .insert(schema.organizationTable)
            .values({
                slug: "other-personal",
                autoProvisionedForUserId: outsiderId,
                displayName: "Other",
                defaultLanguageCode: "de",
                directoryVisibility: "unlisted",
                isFullImagePath: false,
            })
            .returning({ id: schema.organizationTable.id });
        await db.insert(schema.organizationMembershipTable).values({
            userId: outsiderId,
            organizationId: other.id,
            role: "admin",
        });
        privateOnly = await addProject({
            slug: "other-standalone",
            title: "Other",
            autoProvisionedForOrganizationId: other.id,
            ownerId: other.id,
        });
        await addConversation({
            projectId: privateOnly.projectId,
            slugId: "prior_02",
        });
        orderBackfill = await addProject({
            slug: "order-before-migration",
            directoryVisibility: "listed",
        });
        const source = await addConversation({
            projectId: orderBackfill.projectId,
            slugId: "backfill",
            createdAt: new Date("2026-03-01T00:00:00Z"),
        });
        const followUp = await addConversation({
            projectId: orderBackfill.projectId,
            slugId: "followup",
            createdAt: new Date("2026-03-02T00:00:00Z"),
            isIndexed: true,
        });
        await addConversation({
            projectId: orderBackfill.projectId,
            slugId: "firstidx",
            createdAt: new Date("2026-03-03T00:00:00Z"),
            isIndexed: true,
        });
        const retired = await addConversation({
            projectId: orderBackfill.projectId,
            slugId: "retired1",
            createdAt: new Date("2026-03-04T00:00:00Z"),
            isIndexed: true,
        });
        await db.insert(schema.conversationLinkTable).values({
            targetConversationId: followUp.id,
            sourceConversationId: source.id,
            sourceTypeAtPublish: "polis",
            sourceTitleAtPublish: "Source",
        });
        await db.insert(schema.conversationDraftTable).values({
            projectId: orderBackfill.projectId,
            slugId: "before1",
            conversationType: "polis",
            createdByUserId: userId,
        });
        const [imported] = await db
            .insert(schema.organizationTable)
            .values({
                slug: `user-${importedId.replaceAll("-", "")}`,
                autoProvisionedForUserId: importedId,
                displayName: "ext_AbC_1",
                defaultLanguageCode: "en",
                directoryVisibility: "unlisted",
                isFullImagePath: false,
            })
            .returning({ id: schema.organizationTable.id });
        await db.insert(schema.organizationMembershipTable).values({
            userId: importedId,
            organizationId: imported.id,
            role: "admin",
        });
        await addProject({
            slug: `org-${String(imported.id)}-default`,
            title: "ext_AbC_1",
            autoProvisionedForOrganizationId: imported.id,
            ownerId: imported.id,
        });
        async function migrate(name: string) {
            const sql = await readFile(
                new URL(`../database/flyway/${name}.sql`, import.meta.url),
                "utf8",
            );
            await client.begin(async (tx) => {
                if (name === "V0125.6__retire_empty_imported_workspaces")
                    await tx`CREATE TEMP TABLE project_survey_revision (project_id integer) ON COMMIT DROP`;
                await tx.unsafe(sql);
            });
        }
        await migrate("V0100.1__record_conversation_project_assignments");
        await migrate("V0125.6__retire_empty_imported_workspaces");
        await migrate("V0126__allocate_organization_handles");
        await migrate("V0127__reconcile_project_addresses");
        await migrate("V0128__maintain_project_conversation_order");
        await migrate("V0141.0.1__separate_vue_project_routing");
        await db
            .update(schema.conversationTable)
            .set({ deletedAt: new Date(), currentContentId: null })
            .where(eq(schema.conversationTable.id, retired.id));
    }, 120_000);

    afterAll(pg.stop, 120_000);

    function testServer() {
        const server = fastify();
        server.setSerializerCompiler(serializerCompiler);
        server.setValidatorCompiler(validatorCompiler);
        onTestFinished(async () => {
            await server.close();
        });
        return server;
    }

    function participantApi() {
        const server = testServer();
        server.register(conversationPageRoutes, {
            prefix: "/api/v1/conversation",
            db,
            mediaOrigin: "https://api.example.test",
            baseImageServiceUrl: "https://images.example.test",
            auth: { getOptionalReaderId: () => Promise.resolve(undefined) },
        });
        server.register(participantProjectPageRoutes, {
            prefix: "/api/v1/project/participant/page",
            db,
            mediaOrigin: "https://api.example.test",
            baseImageServiceUrl: "https://images.example.test",
            auth: { getOptionalReaderId: async () => undefined },
        });
        return server;
    }

    async function addMember({
        username,
        role,
    }: {
        username: string;
        role: "manager" | "moderator";
    }) {
        const id = randomUUID();
        await db.insert(schema.userTable).values({ id, username });
        await db
            .insert(schema.organizationMembershipTable)
            .values({ userId: id, organizationId: ownerOrganizationId, role });
        return id;
    }

    async function addProject({
        slug,
        title = slug,
        directoryVisibility = "unlisted",
        autoProvisionedForOrganizationId,
        ownerId = ownerOrganizationId,
    }: {
        slug: string;
        title?: string;
        directoryVisibility?: "listed" | "unlisted";
        autoProvisionedForOrganizationId?: number;
        ownerId?: number;
    }) {
        const [project] = await db
            .insert(schema.projectTable)
            .values({
                slug,
                title,
                directoryVisibility,
                autoProvisionedForOrganizationId,
            })
            .returning({
                projectId: schema.projectTable.id,
                projectSlugId: schema.projectTable.slugId,
            });
        const [content] = await db
            .insert(schema.projectContentTable)
            .values({ projectId: project.projectId, title })
            .returning({ id: schema.projectContentTable.id });
        await db
            .update(schema.projectTable)
            .set({ currentContentId: content.id })
            .where(eq(schema.projectTable.id, project.projectId));
        await db.insert(schema.projectOrganizationOwnershipTable).values({
            projectId: project.projectId,
            organizationId: ownerId,
        });
        return { ...project, projectContentId: content.id };
    }

    async function addMethodConfig(
        method: "polis" | "gathering" | "bws" | "pairwise" | "qv",
    ): Promise<
        Pick<
            typeof schema.conversationTable.$inferInsert,
            | "conversationType"
            | "prioritizationType"
            | "polisConfigId"
            | "gatheringConfigId"
            | "rankingConfigId"
            | "creditVotingConfigId"
        >
    > {
        switch (method) {
            case "gathering": {
                const [config] = await db
                    .insert(schema.gatheringConfigTable)
                    .values({
                        gatheringMode: "new",
                        allowNewResponses: true,
                        responseVisibility: "everyone",
                    })
                    .returning();
                return {
                    conversationType: method,
                    gatheringConfigId: config.id,
                };
            }
            case "bws":
            case "pairwise": {
                const [config] = await db
                    .insert(schema.rankingConversationConfigTable)
                    .values({ rankingMode: method })
                    .returning();
                return {
                    conversationType: "prioritizing",
                    prioritizationType: "comparisons",
                    rankingConfigId: config.id,
                };
            }
            case "qv": {
                const [config] = await db
                    .insert(schema.qvConfigTable)
                    .values({})
                    .returning();
                return {
                    conversationType: "prioritizing",
                    prioritizationType: "qv",
                    creditVotingConfigId: config.id,
                };
            }
            case "polis": {
                const [config] = await db
                    .insert(schema.polisConversationConfigTable)
                    .values({})
                    .returning();
                return { conversationType: method, polisConfigId: config.id };
            }
        }
    }

    async function addConversation({
        projectId,
        slugId = "acTiv_1",
        method = "polis",
        isIndexed = false,
        createdAt,
        title = "Activity",
    }: {
        projectId: number;
        slugId?: string;
        method?: Parameters<typeof addMethodConfig>[0];
        isIndexed?: boolean;
        createdAt?: Date;
        title?: string;
    }) {
        const config = await addMethodConfig(method);
        const [conversation] = await db
            .insert(schema.conversationTable)
            .values({ projectId, slugId, ...config, isIndexed, createdAt })
            .returning({
                id: schema.conversationTable.id,
                slugId: schema.conversationTable.slugId,
            });
        const [content] = await db
            .insert(schema.conversationContentTable)
            .values({ conversationId: conversation.id, title })
            .returning({ id: schema.conversationContentTable.id });
        await db
            .update(schema.conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(schema.conversationTable.id, conversation.id));
        return { ...conversation, contentId: content.id };
    }

    it("keeps imported authors without publishing their legacy workspaces", async () => {
        const {
            userTable: user,
            organizationTable: org,
            projectTable: project,
            organizationHandleTable: handle,
            projectPublicSlugTable: address,
        } = schema;
        const rows = await db
            .select({
                userDeleted: user.isDeleted,
                orgDeleted: org.deletedAt,
                projectDeleted: project.deletedAt,
                handle: handle.handle,
                address: address.slug,
            })
            .from(user)
            .innerJoin(org, eq(org.autoProvisionedForUserId, user.id))
            .innerJoin(
                project,
                eq(project.autoProvisionedForOrganizationId, org.id),
            )
            .leftJoin(handle, eq(handle.organizationId, org.id))
            .leftJoin(address, eq(address.projectId, project.id))
            .where(eq(user.id, importedId));
        expect(rows).toEqual([
            {
                userDeleted: false,
                orgDeleted: expect.any(Date),
                projectDeleted: expect.any(Date),
                handle: null,
                address: null,
            },
        ]);
    });

    it("pages shared drafts and unlisted published activities only for current facilitators", async () => {
        const project = await addProject({
            slug: "managed-overview",
            title: "Shared project",
        });
        const collaboratorId = await addMember({
            username: "overview-manager",
            role: "manager",
        });
        const siteAdminId = randomUUID();
        await db.insert(schema.userTable).values({
            id: siteAdminId,
            username: "overview-site-admin",
            isSiteOrgAdmin: true,
        });
        const { id, slugId } = await addConversation({
            projectId: project.projectId,
            slugId: "act_test",
        });
        const createdAt = new Date("2026-01-01T10:00:00.000Z");
        await db
            .update(schema.conversationTable)
            .set({ isClosed: true, createdAt })
            .where(eq(schema.conversationTable.id, id));
        const savedDraftSlugId = "shared1";
        const draft = {
            projectId: project.projectId,
            conversationType: "polis" as const,
            createdByUserId: userId,
            createdAt,
        };
        await db.insert(schema.conversationDraftTable).values([
            {
                ...draft,
                slugId: savedDraftSlugId,
                content: { conversationTitle: "Saved draft" },
            },
            { ...draft, publishedAt: createdAt, publishedConversationId: id },
            { ...draft, deletedAt: createdAt },
        ]);
        const { overview } = managementApi(project.projectSlugId);
        for (const authorization of [outsiderId, siteAdminId]) {
            expect(
                (await overview({ limit: 1, authorization })).statusCode,
            ).toBe(404);
        }
        expect(
            (await overview({ projectSlugId: `p_${project.projectSlugId}` }))
                .statusCode,
        ).toBe(400);
        const response = await overview({ limit: 1 });
        expect(response.statusCode).toBe(200);
        expect(response.headers["cache-control"]).toBe("private, no-store");
        const first = Dto.getProjectManagementOverviewResponse.parse(
            response.json(),
        );
        expect(first).toMatchObject({
            title: "Shared project",
            draftCount: 1,
            publishedCount: 1,
            conversations: [
                {
                    status: "closed",
                    conversationSlugId: slugId,
                    pendingSubmissionCount: 0,
                    title: "Activity",
                    conversationType: "polis",
                },
            ],
            nextCursor: { position: 0 },
        });
        await db
            .update(schema.projectTable)
            .set({ slug: "managed-overview-renamed" })
            .where(eq(schema.projectTable.id, project.projectId));
        const shared = { limit: 1, authorization: collaboratorId };
        expect((await overview(shared)).json()).toEqual(first);
        const next = await overview({ ...shared, before: first.nextCursor });
        expect(next.json()).toEqual({
            directoryVisibility: "unlisted",
            title: "Shared project",
            draftCount: 1,
            publishedCount: 1,
            conversations: [
                {
                    status: "draft",
                    draftSlugId: savedDraftSlugId,
                    title: "Saved draft",
                    conversationType: "polis",
                },
            ],
        });
        await db
            .update(schema.organizationMembershipTable)
            .set({ deletedAt: new Date() })
            .where(
                eq(schema.organizationMembershipTable.userId, collaboratorId),
            );
        expect((await overview(shared)).statusCode).toBe(404);
        const empty = await overview({
            projectSlugId: internal.projectSlugId,
        });
        expect(empty.json()).toMatchObject({
            directoryVisibility: "listed",
            title: "Untitled project",
            draftCount: 0,
            publishedCount: 0,
            conversations: [],
        });
    });

    function managementApi(projectSlugId: string) {
        const server = testServer();
        server.register(projectManagementOverviewRoutes, {
            prefix: "/api/v1",
            db,
            auth: {
                requireAuthenticatedUserId: (request) =>
                    Promise.resolve(
                        request.headers.authorization ?? outsiderId,
                    ),
            },
            seedSuggestionsEnabled: false,
            getContentDisplayLanguagePreferences:
                createContentTranslationAvailabilityService(db)
                    .getContentDisplayLanguagePreferences,
        });
        const post = ({
            path,
            authorization = userId,
            payload,
        }: {
            path: string;
            authorization?: string;
            payload?: object;
        }) =>
            server.inject({
                method: "POST",
                url: `/api/v1/project/management/${path}`,
                headers: { authorization },
                payload: { projectSlugId, ...payload },
            });
        return {
            post,
            overview: ({
                authorization,
                ...payload
            }: Partial<
                ReturnType<typeof Dto.getProjectManagementOverviewRequest.parse>
            > & { authorization?: string }) =>
                post({ path: "overview", payload, authorization }),
            read: async (authorization = userId) => {
                const response = await post({
                    path: "conversation-order/read",
                    authorization,
                });
                expect(response.statusCode).toBe(200);
                return Dto.getProjectConversationOrderResponse.parse(
                    response.json(),
                );
            },
            save: ({
                authorization,
                ...payload
            }: Omit<
                ReturnType<
                    typeof Dto.saveProjectConversationOrderRequest.parse
                >,
                "projectSlugId"
            > & { authorization?: string }) =>
                post({
                    path: "conversation-order/save",
                    authorization,
                    payload,
                }),
        };
    }

    it("keeps the project contact while an activity alone has email updates enabled", async () => {
        const { projectId, projectSlugId } = await addProject({
            slug: "activity-contact",
        });
        const activity = await addConversation({
            projectId,
            slugId: "contact1",
        });
        await db.insert(schema.projectContactTable).values({
            projectId,
            email: "public@example.org",
        });
        await db
            .update(schema.conversationTable)
            .set({ conversationEmailUpdateEnabledOverride: true })
            .where(eq(schema.conversationTable.id, activity.id));
        const scope = { db, userId, projectSlugId };
        const before = await getProjectManagementSettings(scope);
        expect(before.emailUpdatesEnabled).toBe(false);
        expect(before.contactRemovalBlocked).toBe(true);
        await expect(
            saveProjectManagementSettings({
                db,
                userId,
                googleCloudCredentials: undefined,
                enqueueTranslationWork: async () => {},
                request: {
                    projectSlugId,
                    editToken: before.editToken,
                    contact: null,
                },
            }),
        ).rejects.toMatchObject({ statusCode: 400 });
        expect(await getProjectManagementSettings(scope)).toEqual(before);
    });

    it("keeps existing partial reach editable while protecting activities newly inheriting updates", async () => {
        const { projectSlugId, projectId } = await addProject({
            slug: "partial-reach",
        });
        await addConversation({ projectId, slugId: "partial1" });
        await db.insert(schema.projectContactTable).values({
            projectId,
            email: "public@example.org",
        });
        const scope = { db, userId, projectSlugId };
        const save = async (
            participationMode: "guest" | "email_verification",
        ) => {
            const { editToken, languageSettings } =
                await getProjectManagementSettings(scope);
            return await saveProjectManagementSettings({
                db,
                userId,
                googleCloudCredentials: undefined,
                enqueueTranslationWork: async () => {},
                request: {
                    projectSlugId,
                    editToken,
                    defaults: {
                        participationMode,
                        languageSettings,
                        emailUpdatesEnabled: true,
                        preModerationEnabled: true,
                    },
                },
            });
        };
        await expect(save("email_verification")).rejects.toMatchObject({
            statusCode: 409,
        });
        await db
            .update(schema.projectTable)
            .set({
                conversationEmailUpdateDefaultEnabled: true,
                participationMode: "guest",
            })
            .where(eq(schema.projectTable.id, projectId));
        expect(await save("guest")).toMatchObject({
            emailUpdatesEnabled: true,
            participationMode: "guest",
            preModerationEnabled: true,
        });
        expect(await save("email_verification")).toMatchObject({
            emailUpdatesEnabled: true,
            participationMode: "email_verification",
        });
    });

    it("changes the Email Updates default together with participation and contact", async () => {
        const { projectSlugId } = await addProject({ slug: "email-defaults" });
        const scope = { db, userId, projectSlugId };
        const before = await getProjectManagementSettings(scope);
        const save = (
            request: Parameters<
                typeof saveProjectManagementSettings
            >[0]["request"],
        ) =>
            saveProjectManagementSettings({
                db,
                userId,
                googleCloudCredentials: undefined,
                enqueueTranslationWork: async () => {},
                request,
            });
        const defaults = {
            emailUpdatesEnabled: true,
            languageSettings: before.languageSettings,
        };
        const enable = {
            projectSlugId,
            editToken: before.editToken,
            contact: { email: "public@example.org" },
        };
        await expect(
            save({
                ...enable,
                defaults: { ...defaults, participationMode: "guest" },
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        const enabled = await save({
            ...enable,
            defaults: { ...defaults, participationMode: "email_verification" },
        });
        expect(enabled.emailUpdatesEnabled).toBe(true);
        const disabled = await save({
            projectSlugId,
            editToken: enabled.editToken,
            contact: null,
            defaults: {
                ...defaults,
                emailUpdatesEnabled: false,
                participationMode: "guest",
            },
        });
        expect(disabled.emailUpdatesEnabled).toBe(false);
        expect(disabled.contact).toBeUndefined();
    });

    it("keeps legacy manual targets editable without allowing additions or deleting translations", async () => {
        const { projectId, projectSlugId, projectContentId } = await addProject({
            slug: "manual-project",
        });
        await db.insert(schema.projectTranslationTargetLanguageTable).values({
            projectId,
            languageCode: "fr",
        });
        const translation = schema.projectContentTranslationTable;
        await db.insert(translation).values({
            projectContentId,
            displayLanguageCode: "fr",
            sourceKind: "manual",
            translatedTitle: "Ville",
        });
        const scope = { db, userId, projectSlugId };
        const save = async (targetLanguageCodes: ("de" | "fr")[]) => {
            const { editToken } = await getProjectManagementSettings(scope);
            return await saveProjectManagementSettings({
                db,
                userId,
                googleCloudCredentials: undefined,
                enqueueTranslationWork: async () => {},
                request: {
                    projectSlugId,
                    editToken,
                    defaults: {
                        participationMode: "account_required",
                        languageSettings: {
                            dynamicTranslationEnabled: false,
                            targetLanguageCodes,
                        },
                    },
                },
            });
        };
        await expect(save(["fr", "de"])).rejects.toMatchObject({
            statusCode: 400,
        });
        const kept = await save(["fr"]);
        expect(kept.languageSettings.targetLanguageCodes).toEqual(["fr"]);
        const removed = await save([]);
        expect(removed.languageSettings.targetLanguageCodes).toEqual([]);
        await expect(save(["fr"])).rejects.toMatchObject({ statusCode: 400 });
        const stored = await db
            .select()
            .from(translation)
            .where(eq(translation.projectContentId, projectContentId));
        expect(stored).toMatchObject([{ translatedTitle: "Ville", deletedAt: null }]);
    });

    it("saves project details and defaults together and rolls both back on a survey conflict", async () => {
        const { projectId, projectSlugId } = await addProject({
            slug: "settings-batch",
        });
        const { contentId } = await addConversation({
            projectId,
            slugId: "settings",
        });
        const scope = { db, userId, projectSlugId };
        const before = await getProjectManagementSettings(scope);
        const save = (expectedRevision: number) =>
            saveProjectManagementSettings({
                db,
                userId,
                googleCloudCredentials: undefined,
                enqueueTranslationWork: async () => {},
                request: {
                    projectSlugId,
                    editToken: before.editToken,
                    defaults: {
                        participationMode: "account_required",
                        preModerationEnabled: true,
                        languageSettings: {
                            dynamicTranslationEnabled: true,
                            targetLanguageCodes: ["fr"],
                        },
                    },
                    content: {
                        projectTitle: "New title",
                        body: "<p>Project description</p>",
                    },
                    surveyEdit: { expectedRevision, survey: null },
                },
            });
        await expect(save(before.surveyRevision + 1)).rejects.toMatchObject({
            statusCode: 409,
        });
        expect(await getProjectManagementSettings(scope)).toEqual(before);
        const saved = await save(before.surveyRevision);
        expect(saved).toMatchObject({
            projectTitle: "New title",
            participationMode: "account_required",
            preModerationEnabled: true,
            languageSettings: { targetLanguageCodes: ["fr"] },
        });
        expect(await getProjectManagementSettings(scope)).toEqual(saved);
        const work = schema.contentTranslationWorkTable;
        const activityWork = await db
            .select({ language: work.displayLanguageCode })
            .from(work)
            .where(eq(work.conversationContentId, contentId));
        expect(activityWork).toContainEqual({ language: "fr" });
    });

    it("accepts only one concurrent mixed reorder and rejects a cursor from the old order", async () => {
        const { projectId, projectSlugId } = await addProject({
            slug: "concurrent-order",
        });
        const collaboratorId = await addMember({
            username: "order-manager",
            role: "manager",
        });
        const a = {
            kind: "published",
            conversationSlugId: "ordr0001",
        } as const;
        const b = {
            kind: "published",
            conversationSlugId: "ordr0002",
        } as const;
        const draft = {
            kind: "draft",
            draftSlugId: "order_1",
        } as const;
        for (const { conversationSlugId } of [a, b])
            await addConversation({ projectId, slugId: conversationSlugId });
        await db.insert(schema.conversationDraftTable).values({
            projectId,
            slugId: draft.draftSlugId,
            conversationType: "polis",
            createdByUserId: userId,
        });
        const api = managementApi(projectSlugId);
        const initial = await api.read();
        const firstPage = Dto.getProjectManagementOverviewResponse.parse(
            (await api.overview({ limit: 1 })).json(),
        );
        expect(firstPage.nextCursor).toEqual({
            revision: initial.revision,
            position: 0,
        });
        expect(
            (
                await api.overview({
                    before: {
                        revision: initial.revision,
                        position: 2 ** 31 - 1,
                    },
                })
            ).statusCode,
        ).toBe(400);
        const proposals = [
            [draft, a, b],
            [b, draft, a],
        ];
        const results = await Promise.all(
            proposals.map((activities, i) =>
                api.save({
                    authorization: i === 0 ? userId : collaboratorId,
                    expectedRevision: initial.revision,
                    activities,
                }),
            ),
        );
        expect(results.map(({ statusCode }) => statusCode).sort()).toEqual([
            200, 409,
        ]);
        const saved = await api.read(collaboratorId);
        expect(saved.revision).toBe(initial.revision + 1);
        expect(saved.conversations).toMatchObject(
            proposals[
                results.findIndex(({ statusCode }) => statusCode === 200)
            ],
        );
        expect(
            (
                await api.overview({
                    limit: 1,
                    before: firstPage.nextCursor,
                })
            ).statusCode,
        ).toBe(409);
    });

    it("initializes existing projects from participant order and protects repaired linked precedence", async () => {
        const positions = schema.projectConversationPositionTable;
        const rows = await db
            .select({
                slugId: schema.conversationTable.slugId,
                position: positions.position,
            })
            .from(positions)
            .innerJoin(
                schema.conversationTable,
                eq(schema.conversationTable.id, positions.conversationId),
            )
            .where(eq(positions.projectId, orderBackfill.projectId))
            .orderBy(positions.position);
        expect(rows).toEqual([
            { slugId: "firstidx", position: 0 },
            { slugId: "backfill", position: 1 },
            { slugId: "followup", position: 2 },
            { slugId: "retired1", position: null },
        ]);
        const [order] = await db
            .select()
            .from(schema.projectConversationOrderTable)
            .where(
                eq(
                    schema.projectConversationOrderTable.projectId,
                    orderBackfill.projectId,
                ),
            );
        expect(order.publishedRevision).toBe(1);
        expect(order.activityOrder).toEqual([
            "published:firstidx",
            "published:backfill",
            "published:followup",
            "draft:before1",
        ]);
        const api = managementApi(orderBackfill.projectSlugId);
        const initial = await api.read();
        const source = {
            kind: "published",
            conversationSlugId: "backfill",
        } as const;
        const followUp = {
            kind: "published",
            conversationSlugId: "followup",
        } as const;
        expect(initial.conversations[2]).toMatchObject({ ...followUp, source });
        const invalid = await api.save({
            expectedRevision: initial.revision,
            activities: [
                { kind: "published", conversationSlugId: "firstidx" },
                followUp,
                source,
                { kind: "draft", draftSlugId: "before1" },
            ],
        });
        expect(invalid.statusCode).toBe(400);
        expect(await api.read()).toEqual(initial);
    });

    it("keeps a planned source in its saved slot through publication and enforces both source kinds", async () => {
        const { projectId, projectSlugId } = await addProject({
            slug: "planned-order",
        });
        const api = managementApi(projectSlugId);
        const a = {
            kind: "published",
            conversationSlugId: "before01",
        } as const;
        const b = {
            kind: "published",
            conversationSlugId: "after001",
        } as const;
        const source = {
            kind: "draft",
            draftSlugId: "planSrc",
        } as const;
        const followUp = {
            kind: "draft",
            draftSlugId: "planDst",
        } as const;
        await addConversation({
            projectId,
            slugId: b.conversationSlugId,
            title: "Last",
        });
        await addConversation({
            projectId,
            slugId: a.conversationSlugId,
            title: "First",
        });
        await db.insert(schema.conversationDraftTable).values([
            {
                projectId,
                slugId: source.draftSlugId,
                conversationType: "gathering",
                createdByUserId: userId,
                content: { conversationTitle: "Private source" },
            },
            {
                projectId,
                slugId: followUp.draftSlugId,
                conversationType: "polis",
                createdByUserId: userId,
                content: {
                    conversationTitle: "Private follow-up",
                    sourceDraftSlugId: source.draftSlugId,
                },
            },
        ]);
        const initial = await api.read();
        expect(initial.conversations).toMatchObject([
            b,
            a,
            source,
            { ...followUp, source },
        ]);
        for (const activities of [
            [a, followUp, source, b],
            [a, source, source, b],
            [a, source, b],
            [
                a,
                source,
                followUp,
                { kind: "published" as const, conversationSlugId: "firstidx" },
            ],
        ]) {
            expect(
                (
                    await api.save({
                        expectedRevision: initial.revision,
                        activities,
                    })
                ).statusCode,
            ).toBe(400);
        }
        const saved = await api.save({
            expectedRevision: initial.revision,
            activities: [a, source, followUp, b],
        });
        expect(saved.statusCode).toBe(200);
        expect((await api.overview({ limit: 4 })).json()).toMatchObject({
            conversations: [
                { title: "First" },
                { title: "Private source" },
                { title: "Private follow-up" },
                { title: "Last" },
            ],
        });
        const published = await addConversation({
            projectId,
            slugId: "started1",
            method: "gathering",
            title: "Started",
        });
        await db
            .update(schema.conversationDraftTable)
            .set({
                publishedAt: new Date(),
                publishedConversationId: published.id,
                content: {},
            })
            .where(
                eq(schema.conversationDraftTable.slugId, source.draftSlugId),
            );
        const started = {
            kind: "published",
            conversationSlugId: published.slugId,
        } as const;
        const after = await api.read();
        const publishedSource = {
            ...started,
            publishedFromDraftSlugId: source.draftSlugId,
        };
        expect(after.conversations).toMatchObject([
            a,
            publishedSource,
            { ...followUp, source: publishedSource },
            b,
        ]);
        for (const activities of [
            [a, followUp, started, b],
            // Only the server can supply the publication history.
            [a, publishedSource, followUp, b],
        ]) {
            expect(
                (
                    await api.save({
                        expectedRevision: after.revision,
                        activities,
                    })
                ).statusCode,
            ).toBe(400);
        }
        const page = await fetchParticipantProject({
            db,
            request: { projectAddress: `p_${projectSlugId}` },
            currentDisplayLanguage: "en",
            baseImageServiceUrl: "https://images.example",
            mediaOrigin: "https://api.example",
        });
        expect(page.conversations.map(({ title }) => title)).toEqual([
            "First",
            "Started",
            "Last",
        ]);
        expect(JSON.stringify(page)).not.toContain(source.draftSlugId);

        const destination = await addProject({ slug: "transferred-source" });
        await db
            .update(schema.conversationTable)
            .set({ projectId: destination.projectId })
            .where(eq(schema.conversationTable.id, published.id));
        const transferred = managementApi(destination.projectSlugId);
        const moved = await transferred.read();
        expect(moved.conversations).toMatchObject([started]);
        expect(moved.conversations[0]).not.toHaveProperty(
            "publishedFromDraftSlugId",
        );
    });

    it("pages localized documents only while the invited project is listed", async () => {
        const { projectId, projectSlugId } = await addProject({
            slug: "analysis-reports",
            directoryVisibility: "listed",
        });
        const server = participantApi();
        const projectAddress = `p_${projectSlugId}`;
        async function overview() {
            const response = await server.inject({
                method: "POST",
                url: "/api/v1/project/participant/page/fetch",
                payload: { projectAddress },
            });
            return Dto.fetchParticipantProjectResponse.parse(response.json())
                .project;
        }
        const documents = await db
            .insert(schema.projectDocumentTable)
            .values(
                Array.from(
                    { length: 22 },
                    (): typeof schema.projectDocumentTable.$inferInsert => ({
                        projectId,
                        createdByUsername: "facilitator",
                        defaultLanguageCode: "en",
                        publishedAt: new Date(),
                    }),
                ),
            )
            .returning();
        await db.insert(schema.projectDocumentLocalizationTable).values(
            documents.flatMap<
                typeof schema.projectDocumentLocalizationTable.$inferInsert
            >(({ id }, index) => [
                {
                    projectDocumentId: id,
                    languageCode: "en",
                    name: "Report",
                    downloadFileName: "report.pdf",
                },
                {
                    projectDocumentId: id,
                    languageCode: "fr",
                    name: `Bilan ${index + 1}`,
                    downloadFileName: "bilan.pdf",
                },
            ]),
        );
        await db.insert(schema.projectDocumentFileTable).values(
            documents.map<typeof schema.projectDocumentFileTable.$inferInsert>(
                ({ id, publicId }, index) => ({
                    projectDocumentId: id,
                    audience: "participant",
                    status: index === 21 ? "pending" : "available",
                    objectKey: publicId,
                    originalFileName: "report.pdf",
                    contentType: "application/pdf",
                    byteSize: 125,
                }),
            ),
        );
        const summary = await overview();
        expect(summary.documentCount).toBe(21);
        const read = (
            options: {
                cursor?: string;
                search?: string;
                expectedIdentity?: string;
            } = {},
        ) =>
            server.inject({
                method: "POST",
                url: "/api/v1/project/participant/page/documents/fetch",
                headers: { "accept-language": "fr" },
                payload: {
                    projectAddress,
                    expectedIdentity: summary.sourceVersion,
                    ...options,
                },
            });
        const response = await read();
        expect(response.headers["cache-control"]).toBe("private, no-store");
        const first = Dto.fetchParticipantProjectDocumentsResponse.parse(
            response.json(),
        );
        expect(first.projectSlug).toBe("analysis-reports");
        expect(first.documents).toHaveLength(20);
        expect(first.documents[0]).toMatchObject({
            name: "Bilan 21",
            versions: { participant: { byteSize: 125 } },
        });
        for (const search of ["report", "%"]) {
            expect((await read({ search })).json()).toMatchObject({
                documents: [],
            });
        }
        expect((await read({ search: "bilan 21" })).json()).toMatchObject({
            documents: [first.documents[0]],
        });
        await db
            .update(schema.projectDocumentTable)
            .set({ deletedAt: new Date() })
            .where(eq(schema.projectDocumentTable.id, documents[1].id));
        const last = Dto.fetchParticipantProjectDocumentsResponse.parse(
            (await read({ cursor: first.nextCursor })).json(),
        );
        expect(last.documents.map((row) => row.name)).toEqual(["Bilan 1"]);
        expect(last.nextCursor).toBeUndefined();
        expect(
            (await read({ expectedIdentity: randomUUID() })).statusCode,
        ).toBe(409);
        await db
            .update(schema.projectTable)
            .set({ directoryVisibility: "unlisted" })
            .where(eq(schema.projectTable.id, projectId));
        expect((await overview()).documentCount).toBeUndefined();
        expect((await read()).statusCode).toBe(404);
    });

    it("repairs a new draft link to a later published source and fences the old save", async () => {
        const { projectId, projectSlugId } = await addProject({
            slug: "changed-source",
        });
        const api = managementApi(projectSlugId);
        const draft = {
            kind: "draft",
            draftSlugId: "change1",
        } as const;
        const source = {
            kind: "published",
            conversationSlugId: "gather01",
        } as const;
        await db.insert(schema.conversationDraftTable).values({
            projectId,
            slugId: draft.draftSlugId,
            conversationType: "polis",
            createdByUserId: userId,
        });
        await addConversation({
            projectId,
            slugId: source.conversationSlugId,
            method: "gathering",
        });
        const initial = await api.read();
        expect(initial.conversations).toMatchObject([draft, source]);
        await db
            .update(schema.conversationDraftTable)
            .set({
                content: {
                    linkedConversation: {
                        sourceType: "gathering",
                        sourceConversationSlugId: source.conversationSlugId,
                        closeSourceOnPublish: false,
                    },
                },
            })
            .where(eq(schema.conversationDraftTable.slugId, draft.draftSlugId));
        expect((await api.read()).conversations).toMatchObject([
            source,
            { ...draft, source },
        ]);
        const stale = await api.save({
            expectedRevision: initial.revision,
            activities: [source, draft],
        });
        expect(stale.statusCode).toBe(409);
    });

    it("links the current parent without disclosing unrelated activity addresses", async () => {
        const { projectId, projectSlugId, projectContentId } = await addProject(
            {
                slug: "unlisted-legacy-handle",
                title: "Projet de quartier",
            },
        );
        const {
            id,
            slugId: conversationSlugId,
            contentId,
        } = await addConversation({ projectId, slugId: "solo_01" });
        const sibling = await addConversation({ projectId, slugId: "sib_01" });
        const sameNameProject = await addProject({
            slug: "different-neighbourhood-project",
            title: "Projet de quartier",
        });
        await db
            .update(schema.projectContentTable)
            .set({
                sourceLanguageCode: "fr",
                bannerPath: `/p_${projectSlugId}/private.png`,
            })
            .where(eq(schema.projectContentTable.id, projectContentId));
        const server = participantApi();
        const read = () =>
            server.inject({
                method: "POST",
                url: "/api/v1/conversation/page/fetch",
                payload: { conversationSlugId },
            });
        const response = await read();
        expect(response.statusCode).toBe(200);
        expect(response.headers["cache-control"]).toBe("no-store");
        const page = Dto.fetchConversationPageResponse.parse(response.json());
        const { displayContent, ...metadata } = page;
        expect(metadata).toEqual({
            projectSlugId,
            followUpConversations: [],
            bannerImageUrl: `https://images.example.test/p_${projectSlugId}/private.png`,
            conversationSlugId,
            participantStatements: { supported: true, enabled: true },
            preModerationEnabled: false,
            presentation: {
                conversationType: "polis",
                votingPresentation: "list",
            },
            projectTitle: "Projet de quartier",
            bannerGradient: expect.any(String),
            isClosed: false,
        });
        expect(displayContent).toMatchObject({
            status: "available",
            content: { title: "Activity" },
        });
        for (const locator of ["unlisted-legacy-handle", sibling.slugId]) {
            expect(response.body).not.toContain(locator);
        }
        await db.insert(schema.projectTranslationTargetLanguageTable).values({
            projectId,
            languageCode: "en",
        });
        await db.insert(schema.projectContentTranslationTable).values({
            projectContentId,
            displayLanguageCode: "en",
            sourceKind: "manual",
            translatedTitle: "Neighbourhood project",
        });
        expect((await read()).json()).toEqual({
            ...page,
            projectTitle: "Neighbourhood project",
        });
        const invitation = `p_${projectSlugId}`;
        for (const slugId of ["a".repeat(22), "b".repeat(22)]) {
            const [image] = await db
                .insert(schema.mediaAssetTable)
                .values({
                    slugId,
                    projectId,
                    uploadedByUserId: userId,
                    expiresAt: new Date(Date.now() + 60_000),
                    readyAt: new Date(),
                    attachedAt: new Date(),
                })
                .returning({ id: schema.mediaAssetTable.id });
            await db
                .update(schema.projectContentTable)
                .set({ bannerMediaAssetId: image.id, bannerPath: null })
                .where(eq(schema.projectContentTable.id, projectContentId));
            const activity = await read();
            expect(activity.json()).toMatchObject({
                bannerImageUrl: `https://api.example.test/api/v1/media/images/${slugId}`,
            });
            expect(activity.json()).toMatchObject({ projectSlugId });
        }
        const projectTitle = "Translated neighbourhood project "
            .repeat(6)
            .trim();
        const activityTitle = "Translated neighbourhood activity "
            .repeat(6)
            .trim();
        await db
            .update(schema.projectTable)
            .set({ dynamicTranslationEnabled: true })
            .where(eq(schema.projectTable.id, projectId));
        await db
            .update(schema.projectContentTranslationTable)
            .set({
                sourceKind: "machine",
                sourceLanguageCode: "fr",
                translatedTitle: projectTitle,
            })
            .where(
                eq(
                    schema.projectContentTranslationTable.projectContentId,
                    projectContentId,
                ),
            );
        await db
            .update(schema.conversationContentTable)
            .set({ sourceLanguageCode: "fr" })
            .where(eq(schema.conversationContentTable.id, contentId));
        await db.insert(schema.conversationContentTranslationTable).values({
            conversationContentId: contentId,
            displayLanguageCode: "en",
            sourceLanguageCode: "fr",
            translatedTitle: activityTitle,
        });
        const localizedActivity = await read();
        expect(localizedActivity.statusCode).toBe(200);
        expect(localizedActivity.json()).toMatchObject({
            projectTitle,
            displayContent: { content: { title: activityTitle } },
        });
        for (const suffix of ["fetch", "conversations/fetch"]) {
            const localizedProject = await server.inject({
                method: "POST",
                url: `/api/v1/project/participant/page/${suffix}`,
                payload: { projectAddress: invitation },
            });
            expect(localizedProject.statusCode).toBe(200);
            expect(
                localizedProject.json<{ conversations: unknown[] }>()
                    .conversations,
            ).toContainEqual(expect.objectContaining({ title: activityTitle }));
        }
        await db
            .update(schema.conversationTable)
            .set({ projectId: sameNameProject.projectId })
            .where(eq(schema.conversationTable.id, id));
        await expect(
            changeProjectPublication({
                db,
                projectId: sameNameProject.projectId,
                userId,
                change: { kind: "publish", publicSlug: "listed-neighbourhood" },
            }),
        ).resolves.toMatchObject({ success: true });
        expect((await read()).json()).toMatchObject({
            publicProjectSlug: "listed-neighbourhood",
        });
        await expect(
            changeProjectPublication({
                db,
                projectId: sameNameProject.projectId,
                userId,
                change: { kind: "unpublish" },
            }),
        ).resolves.toMatchObject({ success: true });
        expect((await read()).json()).toMatchObject({
            publicProjectSlug: "listed-neighbourhood",
        });

        await db
            .update(schema.conversationTable)
            .set({ isClosed: true })
            .where(eq(schema.conversationTable.id, id));
        const closed = await read();
        expect(closed.statusCode).toBe(200);
        expect(closed.json()).toMatchObject({ isClosed: true });

        await db
            .update(schema.conversationTable)
            .set({ deletedAt: new Date(), currentContentId: null })
            .where(eq(schema.conversationTable.id, id));
        const deleted = await read();
        expect(deleted.statusCode).toBe(404);
    });

    it("opens a visited branch in both directions while keeping unrelated summaries separate", async () => {
        const { projectId, projectSlugId } = await addProject({
            slug: "branches",
        });
        const projectAddress = `p_${projectSlugId}`;
        const root = await addConversation({
            projectId,
            slugId: "root",
            method: "gathering",
        });
        const middle = await addConversation({ projectId, slugId: "middle" });
        const left = await addConversation({
            projectId,
            slugId: "left",
            method: "qv",
        });
        const right = await addConversation({
            projectId,
            slugId: "right",
            method: "pairwise",
        });
        const separate = await addConversation({
            projectId,
            slugId: "separate",
        });
        await db.insert(schema.conversationLinkTable).values([
            {
                sourceConversationId: root.id,
                targetConversationId: middle.id,
                sourceTypeAtPublish: "gathering",
                sourceTitleAtPublish: "Root",
            },
            ...[left, right].map(({ id }) => ({
                sourceConversationId: middle.id,
                targetConversationId: id,
                sourceTypeAtPublish: "polis" as const,
                sourceTitleAtPublish: "Middle",
            })),
        ]);
        const server = participantApi();
        const page = async () =>
            Dto.fetchParticipantProjectResponse.parse(
                (
                    await server.inject({
                        method: "POST",
                        url: "/api/v1/project/participant/page/fetch",
                        payload: { projectAddress },
                    })
                ).json(),
            );
        const { project, conversations } = await page();
        expect(conversations.every((row) => !row.conversationSlugId)).toBe(
            true,
        );
        const response = await server.inject({
            method: "POST",
            url: "/api/v1/project/participant/page/navigation",
            payload: {
                projectAddress,
                expectedIdentity: project.sourceVersion,
                conversationSlugIds: [left.slugId],
            },
        });
        expect(response.headers["cache-control"]).toBe("private, no-store");
        const { matches } = Dto.projectNavigationResponse.parse(
            response.json(),
        );
        expect(matches.map((row) => row.conversationSlugId).sort()).toEqual([
            "left",
            "middle",
            "right",
            "root",
        ]);
        const neighbors = Dto.fetchConversationPageResponse.parse(
            (
                await server.inject({
                    method: "POST",
                    url: "/api/v1/conversation/page/fetch",
                    payload: { conversationSlugId: middle.slugId },
                })
            ).json(),
        );
        expect(neighbors.linkedConversation?.conversationSlugId).toBe(
            root.slugId,
        );
        expect(
            neighbors.followUpConversations
                ?.map((row) => row.conversationSlugId)
                .sort(),
        ).toEqual(["left", "right"]);
        const activity = schema.conversationTable;
        const available = async () =>
            (await page()).conversations.flatMap(
                (row) => row.conversationSlugId ?? [],
            );
        await db
            .update(activity)
            .set({ isClosed: true })
            .where(eq(activity.id, separate.id));
        expect(await available()).toEqual(["separate"]);
        await db
            .update(activity)
            .set({ shareWhenClosed: false })
            .where(eq(activity.id, separate.id));
        expect(await available()).toEqual([]);
        await db
            .update(activity)
            .set({ shareWhenClosed: true, isClosed: false })
            .where(eq(activity.id, separate.id));
        expect(await available()).toEqual([]);
    });

    it("lists without a custom slug and releases a removed slug for reuse", async () => {
        const first = await addProject({ slug: "internal-first" });
        const second = await addProject({ slug: "internal-second" });
        const scope = { db, userId, projectId: first.projectId };
        const publicSlug = "optional-address";
        await expect(
            changeProjectPublication({ ...scope, change: { kind: "publish" } }),
        ).resolves.toEqual({
            success: true,
            directoryVisibility: "listed",
            publicSlug: undefined,
        });
        await expect(
            changeProjectPublication({
                ...scope,
                change: { kind: "rename", publicSlug },
            }),
        ).resolves.toMatchObject({ success: true, publicSlug });
        await expect(
            changeProjectPublication({
                ...scope,
                change: { kind: "remove", expectedPublicSlug: publicSlug },
            }),
        ).resolves.toEqual({
            success: true,
            directoryVisibility: "listed",
            publicSlug: undefined,
        });
        await expect(
            resolveProjectLink({ db, reference: publicSlug }),
        ).resolves.toBeUndefined();
        await expect(
            changeProjectPublication({
                ...scope,
                projectId: second.projectId,
                change: { kind: "rename", publicSlug },
            }),
        ).resolves.toMatchObject({
            success: true,
            directoryVisibility: "unlisted",
        });
        await expect(
            resolveProjectLink({ db, reference: `p_${first.projectSlugId}` }),
        ).resolves.toMatchObject({ projectId: first.projectId });
    });

    it("links published neighbors in both directions and omits retired sources", async () => {
        const { projectId } = await addProject({ slug: "linked-cards" });
        const source = await addConversation({
            projectId,
            slugId: "ideas",
            method: "gathering",
            title: "Current ideas",
            isIndexed: true,
        });
        const target = await addConversation({ projectId, slugId: "review" });
        await db.insert(schema.conversationLinkTable).values({
            targetConversationId: target.id,
            sourceConversationId: source.id,
            sourceTypeAtPublish: "gathering",
            sourceTitleAtPublish: "Old title",
        });
        const server = participantApi();
        const credit = async () => {
            const response = await server.inject({
                method: "POST",
                url: "/api/v1/conversation/page/fetch",
                payload: { conversationSlugId: target.slugId },
            });
            return Dto.fetchConversationPageResponse.parse(response.json())
                .linkedConversation;
        };
        const privateCredit = {
            conversationType: "gathering",
            conversationSlugId: "ideas",
            title: "Current ideas",
        };
        expect(await credit()).toEqual(privateCredit);
        const publicSlug = "linked-ideas";
        await changeProjectPublication({
            db,
            projectId,
            userId,
            change: { kind: "publish", publicSlug },
        });
        const branded = await server.inject({
            method: "POST",
            url: "/api/v1/conversation/page/branded",
            payload: { conversationSlugId: target.slugId, publicSlug },
        });
        const summary = { ...privateCredit, title: "Current ideas" };
        expect(branded.json()).toMatchObject({
            kind: "branded",
            conversation: {
                linkedConversation: { ...summary, conversationSlugId: "ideas" },
            },
        });
        const activity = schema.conversationTable;
        await db
            .update(activity)
            .set({ isIndexed: false })
            .where(eq(activity.id, source.id));
        expect(await credit()).toEqual(summary);
        await db
            .update(activity)
            .set({ deletedAt: new Date(), currentContentId: null })
            .where(eq(activity.id, source.id));
        expect(await credit()).toBeUndefined();
    });

    it("keeps permanent and custom addresses independent of listing", async () => {
        const { projectId, projectSlugId } = await addProject({
            slug: "legacy-riverside",
        });
        const scope = { db, projectId, userId };
        const invitation = `p_${projectSlugId}`;
        const { slugId: conversationSlugId } = await addConversation({
            projectId,
        });
        const publicSlug = "riverside";
        const server = participantApi();
        const invitationPage = async () => {
            const response = await server.inject({
                method: "POST",
                url: "/api/v1/project/participant/page/fetch",
                payload: { projectAddress: invitation },
            });
            return Dto.fetchParticipantProjectResponse.parse(response.json())
                .project;
        };

        await expect(getProjectShareSettings(scope)).resolves.toMatchObject({
            projectSlugId,
            directoryVisibility: "unlisted",
        });
        await expect(
            getProjectShareSettings({ db, projectId, userId: outsiderId }),
        ).resolves.toBeUndefined();
        await expect(
            changeProjectPublication({
                ...scope,
                userId: outsiderId,
                change: { kind: "publish", publicSlug },
            }),
        ).resolves.toEqual({ success: false, reason: "forbidden" });
        await expect(
            changeProjectPublication({
                ...scope,
                change: { kind: "publish", publicSlug: invitation },
            }),
        ).resolves.toEqual({ success: false, reason: "invalid_slug" });
        await expect(
            resolveProjectLink({ db, reference: invitation }),
        ).resolves.toEqual({ kind: "invitation", projectId });
        await expect(
            resolveConversationLink({ db, conversationSlugId }),
        ).resolves.toMatchObject({
            kind: "standalone",
            conversation: { conversationSlugId, publicSlug: null },
        });

        const publish = () =>
            changeProjectPublication({
                ...scope,
                change: { kind: "publish", publicSlug },
            });
        await expect(publish()).resolves.toMatchObject({ success: true });
        await expect(publish()).resolves.toMatchObject({ success: true });
        expect((await invitationPage()).publicSlug).toBe(publicSlug);
        await expect(
            resolveProjectLink({ db, reference: publicSlug }),
        ).resolves.toEqual({ kind: "public", projectId, publicSlug });
        await expect(
            resolveConversationLink({ db, conversationSlugId, publicSlug }),
        ).resolves.toMatchObject({
            kind: "branded",
            conversation: { conversationSlugId, publicSlug },
        });
        await expect(
            resolveConversationLink({ db, conversationSlugId }),
        ).resolves.toMatchObject({
            kind: "standalone",
            conversation: { conversationSlugId, publicSlug },
        });

        await changeProjectPublication({
            ...scope,
            change: { kind: "unpublish" },
        });
        expect((await invitationPage()).publicSlug).toBe(publicSlug);
        await expect(
            resolveProjectLink({ db, reference: publicSlug }),
        ).resolves.toMatchObject({ projectId });
        await expect(
            resolveConversationLink({ db, conversationSlugId, publicSlug }),
        ).resolves.toMatchObject({
            kind: "branded",
            conversation: { conversationSlugId },
        });
        await expect(
            resolveConversationLink({
                db,
                conversationSlugId,
                publicSlug: "legacy-listed",
            }),
        ).resolves.toBeUndefined();
        await expect(
            resolveConversationLink({ db, conversationSlugId }),
        ).resolves.toMatchObject({
            kind: "standalone",
            conversation: { conversationSlugId, publicSlug },
        });
        await expect(
            resolveProjectLink({ db, reference: invitation }),
        ).resolves.toEqual({ kind: "invitation", projectId, publicSlug });

        await expect(
            changeProjectPublication({
                ...scope,
                change: { kind: "publish", publicSlug: "stale-address" },
            }),
        ).resolves.toEqual({ success: false, reason: "slug_changed" });
        await expect(
            changeProjectPublication({
                ...scope,
                change: { kind: "publish" },
            }),
        ).resolves.toEqual({
            success: true,
            directoryVisibility: "listed",
            publicSlug,
        });
        await db
            .update(schema.projectTable)
            .set({ deletedAt: new Date() })
            .where(eq(schema.projectTable.id, projectId));
        await expect(
            resolveProjectLink({ db, reference: invitation }),
        ).resolves.toBeUndefined();
        await expect(
            resolveConversationLink({ db, conversationSlugId }),
        ).resolves.toBeUndefined();
    });

    it("shows moderators only published siblings in saved order and denies management", async () => {
        const { projectId, projectSlugId } = await addProject({
            slug: "moderation-project",
        });
        const { id, slugId: conversationSlugId } = await addConversation({
            projectId,
            slugId: "manage_a",
        });
        await db
            .update(schema.conversationTable)
            .set({ isClosed: true })
            .where(eq(schema.conversationTable.id, id));
        const draftSlugId = "priv_01";
        await db.insert(schema.conversationDraftTable).values({
            projectId,
            slugId: draftSlugId,
            createdByUserId: userId,
            conversationType: "polis",
            content: { conversationTitle: "Secret draft" },
        });
        await addConversation({ projectId, slugId: "manage_b" });
        expect(
            await resolveProjectLink({
                db,
                reference: `p_${projectSlugId}`,
            }),
        ).toEqual({ kind: "invitation", projectId });
        const moderator = await addMember({
            username: "moderation-member",
            role: "moderator",
        });
        expect(
            await resolveManagementProject({
                db,
                userId: moderator,
                projectSlugId,
            }),
        ).toBeUndefined();
        const api = managementApi(projectSlugId);
        const activities = [
            { kind: "published", conversationSlugId: "manage_b" },
            { kind: "draft", draftSlugId },
            { kind: "published", conversationSlugId },
        ] satisfies Parameters<typeof api.save>[0]["activities"];
        expect(
            (
                await api.save({
                    expectedRevision: (await api.read()).revision,
                    activities,
                })
            ).statusCode,
        ).toBe(200);
        const navigate = (authorization: string) =>
            api.post({ path: "navigation", authorization });
        expect((await navigate(outsiderId)).statusCode).toBe(404);
        expect((await navigate(userId)).json()).toMatchObject({
            access: "managing",
            conversations: [
                { conversationSlugId: "manage_b" },
                { draftSlugId, title: "Secret draft" },
                { conversationSlugId },
            ],
        });
        const searchable = async (viewer: string) => {
            const result = await readProjectManagementSearch({
                db,
                userId: viewer,
                displayLanguage: "en",
            });
            return Dto.projectManagementSearchResponse
                .parse(result)
                .conversations.filter(
                    (row) => row.projectSlugId === projectSlugId,
                );
        };
        expect(await searchable(outsiderId)).toEqual([]);
        expect(await searchable(userId)).toContainEqual({
            projectSlugId,
            draftSlugId,
            title: "Secret draft",
            status: "draft",
        });
        const visible = await searchable(moderator);
        expect(visible).toHaveLength(2);
        expect(visible).toContainEqual({
            projectSlugId,
            conversationSlugId,
            title: "Activity",
            status: "published",
        });
        expect(visible.every((row) => row.status === "published")).toBe(true);
        const restricted = await navigate(moderator);
        expect(restricted.headers["cache-control"]).toBe("private, no-store");
        expect(restricted.json()).toMatchObject({
            directoryVisibility: "unlisted",
            access: "moderating",
            title: "moderation-project",
            conversations: [
                {
                    conversationSlugId: "manage_b",
                    title: "Activity",
                    conversationType: "polis",
                    status: "open",
                },
                {
                    conversationSlugId,
                    title: "Activity",
                    conversationType: "polis",
                    status: "closed",
                },
            ],
        });
        const listed = async (viewer: string) => {
            const result = await listProjectManagement({
                db,
                userId: viewer,
                displayLanguage: "en",
                mediaOrigin: "https://api.example.test",
                baseImageServiceUrl: "https://images.example.test",
            });
            return result.projects.find(
                (project) => project.projectSlugId === projectSlugId,
            );
        };
        const page = await participantApi().inject({
            method: "POST",
            url: "/api/v1/project/participant/page/fetch",
            payload: { projectAddress: `p_${projectSlugId}` },
        });
        const { sourceVersion } = Dto.fetchParticipantProjectResponse.parse(
            page.json(),
        ).project;
        expect(await listed(userId)).toMatchObject({
            access: "managing",
            sourceVersion,
            conversationCount: 3,
            managementOrganizationSlugIds: [expect.any(String)],
        });
        expect(await listed(moderator)).toMatchObject({
            access: "moderating",
            sourceVersion,
            conversationCount: 2,
            managementOrganizationSlugIds: [],
            moderationOrganizationSlugIds: [expect.any(String)],
        });
        const owner = { db, userId, projectSlugId };
        const settings = await getProjectManagementSettings(owner);
        await expect(
            getProjectManagementSettings({ ...owner, userId: moderator }),
        ).rejects.toMatchObject({ statusCode: 404 });
        await expect(
            saveProjectManagementSettings({
                db,
                userId: moderator,
                googleCloudCredentials: undefined,
                enqueueTranslationWork: async () => {},
                request: {
                    projectSlugId,
                    editToken: settings.editToken,
                    contact: { email: "changed@example.org" },
                },
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
        expect(await getProjectManagementSettings(owner)).toEqual(settings);
        for (const path of [
            "overview",
            "conversation-order/read",
            "share/read",
        ]) {
            expect(
                (await api.post({ path, authorization: moderator })).statusCode,
            ).toBe(404);
        }
        expect(
            (
                await api.save({
                    authorization: moderator,
                    expectedRevision: (await api.read()).revision,
                    activities,
                })
            ).statusCode,
        ).toBe(404);
        const scope = { db, userId: moderator, conversationSlugId };
        expect(
            await resolveManagementConversation({
                ...scope,
                section: "moderation",
            }),
        ).toEqual({ method: "polis", projectSlugId });
        expect(
            await resolveManagementConversation({ ...scope, section: "setup" }),
        ).toBeUndefined();
        expect(
            await resolveManagementConversation({
                ...scope,
                section: "analysis",
            }),
        ).toBeUndefined();
        await db
            .update(schema.organizationMembershipTable)
            .set({ deletedAt: new Date() })
            .where(eq(schema.organizationMembershipTable.userId, moderator));
        expect((await navigate(moderator)).statusCode).toBe(404);
        expect(await listed(moderator)).toBeUndefined();
        expect(await searchable(moderator)).toEqual([]);
    });

    function vueStandaloneTarget(userId: string) {
        return resolveConversationCreateTarget({
            db,
            userId,
            postAsOrganizationSlug: undefined,
            autoProvisionedDefaultLanguage: "en",
        });
    }

    it("checks Vue composer access without creating a public project", async () => {
        const authorId = randomUUID();
        await db.insert(schema.userTable).values({
            id: authorId,
            username: "new_author",
        });
        const server = testServer();
        server.register(premiumRoutes, {
            prefix: "/api/v1",
            db,
            auth: { requireAuthenticatedUserId: async () => authorId },
            requireSiteOrgAdmin: async () => {
                throw new Error("Unexpected admin route");
            },
        });
        const check = (postAsOrganization?: string) =>
            server.inject({
                method: "POST",
                url: "/api/v1/premium-feature/access/check",
                payload: { feature: "dynamic_translation", postAsOrganization },
            });
        expect((await check("council")).statusCode).toBe(403);
        expect((await check()).json()).toEqual({ hasAccess: true });
        const managed = () =>
            listProjectManagement({
                db,
                userId: authorId,
                displayLanguage: "en",
                baseImageServiceUrl: "https://images.example.test",
                mediaOrigin: "https://api.example.test",
            });
        expect((await managed()).projects).toEqual([]);
        await vueStandaloneTarget(authorId);
        expect((await managed()).projects).toMatchObject([
            { title: "Untitled project", directoryVisibility: "unlisted" },
        ]);
    });

    it("reuses a private-only personal project without listing it or creating an empty sibling", async () => {
        const { projects } = await listProjectManagement({
            db,
            userId: outsiderId,
            displayLanguage: "en",
            mediaOrigin: "https://api.example.test",
            baseImageServiceUrl: "https://images.example.test",
        });
        expect(projects).toMatchObject([
            {
                projectSlugId: privateOnly.projectSlugId,
                title: "Nicht gelistete Aktivitäten",
                directoryVisibility: "unlisted",
                conversationCount: 1,
            },
        ]);
        await expect(
            resolveProjectLink({ db, reference: "other-standalone" }),
        ).resolves.toMatchObject({ projectId: privateOnly.projectId });
    });

    it("keeps private summaries off both listed pages and preserves the direct link and contact", async () => {
        const workspace = await vueStandaloneTarget(userId);
        const settings = await getProjectShareSettings({
            db,
            userId,
            projectId: workspace.projectId,
        });
        if (!settings?.publicSlug) throw new Error("Missing public address");
        expect(settings.directoryVisibility).toBe("listed");
        expect(settings.publicSlug).toBe("old-standalone");
        const response = await participantApi().inject({
            method: "POST",
            url: "/api/v1/project/participant/page/fetch",
            payload: { projectAddress: settings.publicSlug },
        });
        expect(response.statusCode).toBe(200);
        const page = Dto.fetchParticipantProjectResponse.parse(response.json());
        expect(page.project).toMatchObject({
            title: "Activités référencées",
            attributions: [
                {
                    role: "project_owner",
                    displayName: "facilitator's organization",
                    organizationHandle: "facilitator",
                },
            ],
            contact: { firstName: "Reply contact", email: "reply@example.com" },
        });
        expect(page.conversations).toMatchObject([
            { title: "Public activity", conversationSlugId: "public01" },
        ]);
        const vuePage = await fetchProjectPage({
            db,
            request: Dto.fetchProjectPageRequest.parse({
                projectSlug: settings.publicSlug,
            }),
            currentDisplayLanguage: "en",
            baseImageServiceUrl: "https://images.example",
            mediaOrigin: "https://api.example",
            requesterUserId: undefined,
        });
        expect(vuePage.project.contact).toMatchObject({
            firstName: "Reply contact",
            email: "reply@example.com",
        });
        expect(vuePage.activities).toMatchObject([{ slugId: "public01" }]);
        const [activity] = await db
            .select({
                id: schema.conversationTable.id,
                projectId: schema.conversationTable.projectId,
                isIndexed: schema.conversationTable.isIndexed,
            })
            .from(schema.conversationTable)
            .where(eq(schema.conversationTable.slugId, "prior_01"));
        expect(activity.isIndexed).toBe(false);
        expect(activity.projectId).not.toBe(workspace.projectId);
        const assignment = schema.conversationProjectAssignmentTable;
        const assignments = await db
            .select({ projectId: assignment.projectId })
            .from(assignment)
            .where(eq(assignment.conversationId, activity.id));
        expect(new Set(assignments.map((row) => row.projectId))).toEqual(
            new Set([workspace.projectId, activity.projectId]),
        );
        const unlisted = await getProjectShareSettings({
            db,
            userId,
            projectId: activity.projectId,
        });
        if (!unlisted?.publicSlug) throw new Error("Missing reserved address");
        expect(unlisted.directoryVisibility).toBe("unlisted");
        await expect(
            resolveProjectLink({ db, reference: unlisted.publicSlug }),
        ).resolves.toMatchObject({ projectId: activity.projectId });
        const invited = await participantApi().inject({
            method: "POST",
            url: "/api/v1/project/participant/page/fetch",
            payload: { projectAddress: `p_${unlisted.projectSlugId}` },
        });
        const privatePage = Dto.fetchParticipantProjectResponse.parse(
            invited.json(),
        );
        expect(privatePage.project).toMatchObject({
            title: "Activités non référencées",
            contact: { firstName: "Reply contact", email: "reply@example.com" },
        });
        expect(privatePage.conversations).toMatchObject([
            { title: "Activity", isIndexed: false },
        ]);
        expect(privatePage.conversations[0]).not.toHaveProperty(
            "conversationSlugId",
        );
        await expect(
            resolveConversationLink({ db, conversationSlugId: "prior_01" }),
        ).resolves.toMatchObject({ kind: "standalone" });
        expect(
            await db
                .select({
                    name: schema.organizationLocalizationTable.displayName,
                })
                .from(schema.organizationLocalizationTable)
                .where(
                    eq(
                        schema.organizationLocalizationTable.organizationId,
                        workspace.organizationId,
                    ),
                ),
        ).toEqual([{ name: "facilitator's organization" }]);
    });

    it("preserves chosen addresses and lists empty Vue collections without leaking internal keys", async () => {
        await expect(
            getProjectShareSettings({
                db,
                userId,
                projectId: unlistedLegacy.projectId,
            }),
        ).resolves.toMatchObject({
            publicSlug: unlistedSlug,
            directoryVisibility: "unlisted",
            projectSlugId: unlistedLegacy.projectSlugId,
        });
        await expect(
            resolveProjectLink({ db, reference: unlistedSlug }),
        ).resolves.toMatchObject({ projectId: unlistedLegacy.projectId });
        const { slugId: conversationSlugId } = await addConversation({
            projectId: internal.projectId,
            slugId: "stand_01",
        });
        await expect(
            resolveProjectLink({ db, reference: "legacy-listed" }),
        ).resolves.toMatchObject({ projectId: legacy.projectId });
        const settings = await getProjectShareSettings({
            db,
            userId,
            projectId: internal.projectId,
        });
        if (!settings?.publicSlug) throw new Error("Missing public address");
        const { publicSlug } = settings;
        expect(publicSlug).toMatch(/^project-[0-9a-f-]{36}$/);
        await expect(
            resolveProjectLink({ db, reference: publicSlug }),
        ).resolves.toMatchObject({ projectId: internal.projectId });
        await expect(
            resolveProjectLink({
                db,
                reference: `p_${internal.projectSlugId}`,
            }),
        ).resolves.toMatchObject({ projectId: internal.projectId });
        await expect(
            resolveConversationLink({ db, conversationSlugId }),
        ).resolves.toMatchObject({ conversation: { publicSlug } });
        await expect(
            changeProjectPublication({
                db,
                projectId: internal.projectId,
                userId,
                change: { kind: "unpublish" },
            }),
        ).resolves.toMatchObject({
            success: true,
            directoryVisibility: "unlisted",
        });
        await expect(
            resolveProjectLink({ db, reference: publicSlug }),
        ).resolves.toMatchObject({ projectId: internal.projectId });
        await expect(
            resolveConversationLink({ db, conversationSlugId }),
        ).resolves.toMatchObject({
            kind: "standalone",
            conversation: { conversationSlugId, publicSlug },
        });
        await expect(
            resolveConversationLink({
                db,
                conversationSlugId,
                publicSlug: `org-${String(ownerOrganizationId)}-default`,
            }),
        ).resolves.toBeUndefined();
    });

    it("reprovisions one personal shortcut after deletion without reviving the old workspace", async () => {
        const id = randomUUID();
        await db
            .insert(schema.userTable)
            .values({ id, username: "returning_author" });
        const original = await vueStandaloneTarget(id);
        const deletedAt = new Date();
        await db
            .update(schema.organizationTable)
            .set({ deletedAt })
            .where(eq(schema.organizationTable.id, original.organizationId));
        const [first, second] = await Promise.all([
            vueStandaloneTarget(id),
            vueStandaloneTarget(id),
        ]);
        expect(first).toEqual(second);
        expect(first.organizationId).not.toBe(original.organizationId);
        expect(first.projectId).not.toBe(original.projectId);
        const [old] = await db
            .select()
            .from(schema.organizationTable)
            .where(eq(schema.organizationTable.id, original.organizationId));
        expect(old.deletedAt).not.toBeNull();
    });

    it("keeps signup and Vue on one workspace and releases only the shortcut on transfer", async () => {
        const account = { userId: randomUUID(), attemptId: randomUUID() };
        await db.insert(schema.userTable).values({
            id: account.userId,
            username: "generated_one",
        });
        await db.transaction(async (tx) => {
            await provisionSignup({
                tx,
                ...account,
                currentDisplayLanguage: "fr",
            });
        });
        const outcome = await confirmSignupUsername({
            db,
            ...account,
            // The username is available, but an organization owns this handle.
            username: "council",
        });
        const target = await vueStandaloneTarget(account.userId);
        const { projects } = await listProjectManagement({
            db,
            userId: account.userId,
            displayLanguage: "en",
            baseImageServiceUrl: "https://images.example.test",
            mediaOrigin: "https://api.example.test",
        });
        expect(projects).toMatchObject([
            {
                title: "Projet sans titre",
                managingOrganizationNames: ["Organisation de council"],
                directoryVisibility: "unlisted",
            },
        ]);
        const content = schema.projectContentTable;
        expect(
            await db
                .select({
                    title: content.title,
                    language: content.sourceLanguageCode,
                })
                .from(content)
                .where(eq(content.projectId, target.projectId)),
        ).toEqual([{ title: "Projet sans titre", language: "fr" }]);
        expect(outcome).toMatchObject({
            projectSlugId: projects[0].projectSlugId,
        });
        expect(
            await db
                .select({
                    organizationId:
                        schema.organizationHandleTable.organizationId,
                })
                .from(schema.organizationHandleTable)
                .where(eq(schema.organizationHandleTable.handle, "council-2")),
        ).toEqual([{ organizationId: target.organizationId }]);
        await db.insert(schema.projectOrganizationOwnershipTable).values({
            projectId: target.projectId,
            organizationId: ownerOrganizationId,
        });
        await db
            .update(schema.projectOrganizationOwnershipTable)
            .set({ deletedAt: new Date() })
            .where(
                eq(
                    schema.projectOrganizationOwnershipTable.organizationId,
                    target.organizationId,
                ),
            );
        await expect(
            db.transaction((tx) =>
                lockConversationCreateTarget({
                    db: tx,
                    userId: account.userId,
                    target,
                    viaVueShortcut: true,
                }),
            ),
        ).resolves.toBe(false);
        const replacement = await getOrCreateDefaultProjectForOrganization({
            db,
            organizationId: target.organizationId,
        });
        expect(replacement.projectId).not.toBe(target.projectId);
        await expect(
            resolveProjectLink({ db, reference: replacement.projectSlug }),
        ).resolves.toBeUndefined();
        await changeProjectPublication({
            db,
            projectId: replacement.projectId,
            userId: account.userId,
            change: { kind: "unpublish" },
        });
        expect((await vueStandaloneTarget(account.userId)).projectId).toBe(
            replacement.projectId,
        );
        await expect(
            resolveProjectLink({ db, reference: replacement.projectSlug }),
        ).resolves.toBeUndefined();
        await expect(
            getProjectShareSettings({
                db,
                userId,
                projectId: target.projectId,
            }),
        ).resolves.toMatchObject({ directoryVisibility: "unlisted" });
    });

    it("keeps an unlisted address until a rename from either application", async () => {
        const create = (projectSlug: string) =>
            createProject({
                db,
                userId,
                googleCloudCredentials: undefined,
                data: Dto.createProjectRequest.parse({
                    projectTitle: "Town Hall",
                    projectSlug,
                    directoryVisibility: "unlisted",
                    ownerOrganizationSlugs: ["council"],
                }),
            });
        await expect(create("town-hall")).resolves.toMatchObject({
            success: true,
        });
        await expect(create("town-hall")).resolves.toMatchObject({
            success: false,
            reason: "project_slug_already_exists",
        });
        const [project] = await db
            .select()
            .from(schema.projectTable)
            .where(eq(schema.projectTable.slug, "town-hall"));
        await expect(
            changeProjectPublication({
                db,
                userId,
                projectId: project.id,
                change: {
                    kind: "rename",
                    expectedPublicSlug: "town-hall",
                    publicSlug: "council-hall",
                },
            }),
        ).resolves.toMatchObject({
            success: true,
            directoryVisibility: "unlisted",
        });
        await expect(create("town-hall")).resolves.toMatchObject({
            success: true,
        });
        await expect(
            updateProjectSlug({
                db,
                userId,
                currentProjectSlug: "council-hall",
                newProjectSlug: "town-square",
            }),
        ).resolves.toEqual({ success: true });
        await expect(
            getProjectShareSettings({ db, userId, projectId: project.id }),
        ).resolves.toMatchObject({
            publicSlug: "town-square",
            projectSlugId: project.slugId,
            directoryVisibility: "unlisted",
        });
        await expect(create("council-hall")).resolves.toMatchObject({
            success: true,
        });
    });

    it("gives concurrent slug claims one winner and releases the address on rename", async () => {
        const first = await addProject({ slug: "first" });
        const second = await addProject({ slug: "second" });
        const publicSlug = "shared-name";
        const results = await Promise.all(
            [first, second].map(({ projectId }) =>
                changeProjectPublication({
                    db,
                    projectId,
                    userId,
                    change: { kind: "publish", publicSlug },
                }),
            ),
        );
        expect(results).toContainEqual({
            success: true,
            directoryVisibility: "listed",
            publicSlug,
        });
        expect(results).toContainEqual({
            success: false,
            reason: "slug_taken",
        });
        const winner = results[0].success ? first : second;
        const other = results[0].success ? second : first;
        const { slugId: conversationSlugId } = await addConversation({
            projectId: winner.projectId,
            slugId: "rename01",
        });
        const rename = () =>
            changeProjectPublication({
                db,
                projectId: winner.projectId,
                userId,
                change: {
                    kind: "rename",
                    publicSlug: "new-name",
                    expectedPublicSlug: publicSlug,
                },
            });
        for (let attempt = 0; attempt < 2; attempt++) {
            await expect(rename()).resolves.toMatchObject({
                success: true,
                publicSlug: "new-name",
            });
        }
        await expect(
            resolveProjectLink({ db, reference: publicSlug }),
        ).resolves.toBeUndefined();
        await expect(
            changeProjectPublication({
                db,
                projectId: other.projectId,
                userId,
                change: { kind: "publish", publicSlug },
            }),
        ).resolves.toMatchObject({ success: true });
        await expect(
            resolveProjectLink({ db, reference: publicSlug }),
        ).resolves.toMatchObject({ projectId: other.projectId });
        await expect(
            resolveProjectLink({ db, reference: `p_${winner.projectSlugId}` }),
        ).resolves.toMatchObject({ projectId: winner.projectId });
        await expect(
            resolveConversationLink({ db, publicSlug, conversationSlugId }),
        ).resolves.toBeUndefined();
        await db
            .update(schema.projectTable)
            .set({ deletedAt: new Date() })
            .where(eq(schema.projectTable.id, other.projectId));
        await expect(
            changeProjectPublication({
                db,
                projectId: winner.projectId,
                userId,
                change: {
                    kind: "rename",
                    expectedPublicSlug: "new-name",
                    publicSlug,
                },
            }),
        ).resolves.toEqual({ success: false, reason: "slug_taken" });
        await expect(
            resolveProjectLink({ db, reference: "new-name" }),
        ).resolves.toMatchObject({ projectId: winner.projectId });
    });

    it("keeps guest history and follow-up reads bound to the original project after address reuse", async () => {
        const original = await addProject({
            slug: "first-park",
            title: "Parks",
        });
        const replacement = await addProject({
            slug: "first-road",
            title: "Roads",
        });
        const projectAddress = "town-updates";
        const publish = async (projectId: number) =>
            await changeProjectPublication({
                db,
                userId,
                projectId,
                change: { kind: "publish", publicSlug: projectAddress },
            });
        await publish(original.projectId);
        const server = participantApi();
        const page = await server.inject({
            method: "POST",
            url: "/api/v1/project/participant/page/fetch",
            payload: { projectAddress },
        });
        const projectIdentity = Dto.fetchParticipantProjectResponse.parse(
            page.json(),
        ).project.sourceVersion;
        const read = () =>
            resolveHistory({
                db,
                userId: undefined,
                language: "en",
                destinations: [
                    {
                        kind: "project",
                        projectAddress,
                        projectIdentity,
                        visitedAt: Date.now(),
                    },
                ],
            });
        await changeProjectPublication({
            db,
            userId,
            projectId: original.projectId,
            change: {
                kind: "rename",
                publicSlug: "parks-updates",
                expectedPublicSlug: projectAddress,
            },
        });
        await expect(publish(replacement.projectId)).resolves.toMatchObject({
            success: true,
        });
        await expect(read()).resolves.toMatchObject([
            { title: "Parks", projectAddress: "parks-updates" },
        ]);
        const next = await server.inject({
            method: "POST",
            url: "/api/v1/project/participant/page/conversations/fetch",
            payload: { projectAddress, expectedIdentity: projectIdentity },
        });
        expect(next.statusCode).toBe(409);
        await changeProjectPublication({
            db,
            userId,
            projectId: original.projectId,
            change: { kind: "unpublish" },
        });
        await expect(read()).resolves.toMatchObject([
            { projectAddress: "parks-updates" },
        ]);
    });

    it("serves localized participant pages by invitation and public address without exposing private data", async () => {
        const { projectId, projectSlugId, projectContentId } = await addProject(
            {
                slug: "internal-garden-slug",
                title: "Garden notebook",
            },
        );
        const publicSlug = "garden-notes";
        const invitation = `p_${projectSlugId}`;
        await db
            .update(schema.projectContentTable)
            .set({ bannerPath: "/default.png", sourceLanguageCode: "en" })
            .where(eq(schema.projectContentTable.id, projectContentId));
        await db.insert(schema.projectContentBannerLocalizationTable).values({
            projectContentId,
            languageCode: "fr",
            bannerPath: "/fr.png",
        });
        await db.insert(schema.projectContentTranslationTable).values({
            projectContentId,
            displayLanguageCode: "fr",
            sourceKind: "manual",
            translatedTitle: "Carnet du jardin",
        });
        const methods = [
            "polis",
            "gathering",
            "bws",
            "pairwise",
            "qv",
        ] as const;
        const [spec] = await seedOpinionGroupSpecs({ db, keys: ["garden"] });
        for (let index = 0; index < 13; index++) {
            const activity = await addConversation({
                projectId,
                slugId: `garden${String(index)}`,
                method: methods[index] ?? "polis",
                createdAt: new Date("2026-03-03T09:00:00Z"),
                isIndexed: index === 0,
                title:
                    index === 0
                        ? "Plant a wildflower meadow"
                        : `Activity ${String(index)}`,
            });
            // Include a published count beyond the first page of cards.
            if (index === 0 || index === 12) {
                await db.insert(schema.conversationViewSnapshotTable).values({
                    conversationId: activity.id,
                    opinionGroupSpecId: spec.id,
                    viewReason: "analysis_completed",
                    activatedAt: new Date(),
                    isClosed: false,
                    opinionCount: 4,
                    participantCount: 3,
                    voteCount: 8,
                    totalOpinionCount: 4,
                    totalParticipantCount: 3,
                    totalVoteCount: 8,
                    moderatedOpinionCount: 0,
                    hiddenOpinionCount: 0,
                });
            }
        }
        const server = participantApi();
        const page = ({
            projectAddress,
            language = "fr",
        }: {
            projectAddress: string;
            language?: "fr" | "en";
        }) =>
            server.inject({
                method: "POST",
                url: "/api/v1/project/participant/page/fetch",
                headers: { "accept-language": language },
                payload: { projectAddress },
            });
        const conversations = (
            payload: ReturnType<
                typeof Dto.fetchParticipantProjectConversationsRequest.parse
            >,
        ) =>
            server.inject({
                method: "POST",
                url: "/api/v1/project/participant/page/conversations/fetch",
                payload,
            });

        // Artwork can be localized before text translation is configured.
        const byInvitation = { projectAddress: invitation };
        expect((await page(byInvitation)).json()).toMatchObject({
            project: {
                title: "Garden notebook",
                bannerImageUrl: "https://images.example.test/fr.png",
            },
        });
        await db
            .insert(schema.projectTranslationTargetLanguageTable)
            .values({ projectId, languageCode: "fr" });
        const invited = await page(byInvitation);
        expect(invited.statusCode).toBe(200);
        expect(invited.headers["cache-control"]).toContain("no-store");
        const first = Dto.fetchParticipantProjectResponse.parse(invited.json());
        expect(first.project).toMatchObject({
            title: "Carnet du jardin",
            conversationCount: 13,
            participationCount: 6,
            voteCount: 16,
        });
        expect(invited.body).not.toContain(invitation);
        expect(invited.body).not.toContain("conversationSlugId");
        expect(invited.body).not.toContain("conversationId");
        expect(invited.body).not.toContain('"stats"');
        expect(first.conversations).toHaveLength(12);
        expect(first.conversations.at(-1)?.title).toBe("Activity 11");
        if (!first.nextCursor) throw new Error("Missing continuation");
        const draft = {
            kind: "draft",
            draftSlugId: "gard_01",
        } as const;
        await db.insert(schema.conversationDraftTable).values({
            projectId,
            slugId: draft.draftSlugId,
            conversationType: "polis",
            createdByUserId: userId,
            content: { conversationTitle: "Secret planting plans" },
        });
        const api = managementApi(projectSlugId);
        const initial = await api.read();
        const moved = await api.save({
            expectedRevision: initial.revision,
            activities: [
                draft,
                ...Array.from({ length: 13 }, (_, index) => ({
                    kind: "published" as const,
                    conversationSlugId: `garden${String(index)}`,
                })),
            ],
        });
        expect(moved.statusCode).toBe(200);
        expect((await api.read()).conversations[0]).toMatchObject(draft);
        // A private move must not leak via participant counts, positions or revisions.
        expect((await page(byInvitation)).json()).toEqual(invited.json());
        const [boundary] = await db
            .select({ id: schema.conversationTable.id })
            .from(schema.conversationTable)
            .where(eq(schema.conversationTable.slugId, "garden11"));
        const [edited] = await db
            .insert(schema.conversationContentTable)
            .values({
                conversationId: boundary.id,
                title: "Updated activity 11",
            })
            .returning();
        await db
            .update(schema.conversationTable)
            .set({ currentContentId: edited.id })
            .where(eq(schema.conversationTable.id, boundary.id));
        const continued = await conversations({
            ...byInvitation,
            cursor: first.nextCursor,
        });
        const second = Dto.fetchParticipantProjectConversationsResponse.parse(
            continued.json(),
        );
        expect(second.conversations).toMatchObject([
            { title: "Activity 12", isIndexed: false },
        ]);
        expect(second.nextCursor).toBeUndefined();
        expect(
            new Set(
                [...first.conversations, ...second.conversations].map(
                    (row) => row.method,
                ),
            ),
        ).toEqual(new Set(methods));
        const search = await conversations({
            ...byInvitation,
            search: "WILDFLOWER",
        });
        expect(search.json()).toMatchObject({
            conversations: [
                { title: "Plant a wildflower meadow", isIndexed: false },
            ],
        });
        expect(
            (await page({ ...byInvitation, language: "en" })).json(),
        ).toMatchObject({
            project: {
                title: "Garden notebook",
                bannerImageUrl: "https://images.example.test/default.png",
            },
        });
        expect(
            (await page({ projectAddress: "internal-garden-slug" })).statusCode,
        ).toBe(404);
        await changeProjectPublication({
            db,
            projectId,
            userId,
            change: { kind: "publish", publicSlug },
        });
        const listed = await page({ projectAddress: publicSlug });
        expect(
            Dto.fetchParticipantProjectResponse.parse(listed.json())
                .conversations[0],
        ).toMatchObject({
            isIndexed: true,
            conversationSlugId: "garden0",
            stats: { participantCount: 3, opinionCount: 4 },
        });
        const branded = await server.inject({
            method: "POST",
            url: "/api/v1/conversation/page/branded",
            headers: { "accept-language": "fr" },
            payload: { conversationSlugId: "garden0", publicSlug },
        });
        expect(branded.json()).toMatchObject({
            kind: "branded",
            conversation: {
                bannerImageUrl: "https://images.example.test/fr.png",
            },
        });
        const [localizedBanner] = await db
            .insert(schema.mediaAssetTable)
            .values({
                slugId: "L".repeat(22),
                projectId,
                importedFromLegacy: true,
                expiresAt: new Date(Date.now() + 60_000),
                readyAt: new Date(),
                attachedAt: new Date(),
            })
            .returning({ id: schema.mediaAssetTable.id });
        await db
            .update(schema.projectContentBannerLocalizationTable)
            .set({ bannerMediaAssetId: localizedBanner.id })
            .where(
                eq(
                    schema.projectContentBannerLocalizationTable
                        .projectContentId,
                    projectContentId,
                ),
            );
        const report = await db.transaction(async (tx) =>
            resolveReportTarget({
                tx,
                userId,
                target: {
                    kind: "project",
                    field: "banner",
                    projectAddress: publicSlug,
                },
                presentation: {
                    displayLanguage: "fr",
                    baseImageServiceUrl: "https://images.example.test",
                    mediaOrigin: "https://api.example.test",
                },
            }),
        );
        expect(report.mediaAssetId).toBe(localizedBanner.id);
        await db
            .update(schema.projectContentBannerLocalizationTable)
            .set({
                bannerMediaAssetId: null,
                bannerPath: "https://[invalid",
                bannerIsFullPath: true,
            })
            .where(
                eq(
                    schema.projectContentBannerLocalizationTable
                        .projectContentId,
                    projectContentId,
                ),
            );
        const activity = await server.inject({
            method: "POST",
            url: "/api/v1/conversation/page/fetch",
            headers: { "accept-language": "fr" },
            payload: { conversationSlugId: "garden0" },
        });
        expect(activity.json()).toMatchObject({
            bannerImageUrl: "https://images.example.test/default.png",
        });
        await changeProjectPublication({
            db,
            projectId,
            userId,
            change: { kind: "unpublish" },
        });
        expect((await page({ projectAddress: publicSlug })).statusCode).toBe(
            200,
        );
        expect(
            (
                await conversations({
                    projectAddress: publicSlug,
                    cursor: first.nextCursor,
                })
            ).statusCode,
        ).toBe(200);
        expect((await page(byInvitation)).statusCode).toBe(200);
    });
});
