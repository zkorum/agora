import { readFileSync } from "node:fs";
import { eq, inArray, sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { createTestPostgres } from "./testPostgres.js";
import { createVoteBufferMock } from "./fixtures/voteBuffer.js";
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

vi.mock("@/app.js", () => ({
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/service/contentTranslation.js", () => ({
    createEagerContentTranslationWorkForKnownConversation: vi.fn(() =>
        Promise.resolve([]),
    ),
    fetchCurrentSurveyQuestionSources: () => Promise.resolve([]),
    fetchSeedOpinionSources: () => Promise.resolve([]),
}));

import { Dto } from "../src/shared/types/dto.js";
import {
    conversationContentTable,
    conversationEmailUpdateConversationTable,
    conversationEmailUpdateTable,
    conversationEmailUpdateDeliveryTable,
    conversationModerationTable,
    conversationProjectAssignmentTable,
    conversationTable,
    organizationMembershipTable,
    organizationTable,
    polisConversationConfigTable,
    projectContentTable,
    projectOrganizationOwnershipTable,
    projectTable,
    projectTranslationTargetLanguageTable,
    realtimeEventOutboxTable,
    userTable,
    projectContactTable,
} from "../src/shared-backend/schema.js";
import { getConversationProjectOptions } from "../src/service/conversationProject.js";
import { fetchSurveyForm } from "../src/service/survey.js";
import { projectSurveySchema } from "../src/shared/projectSurvey.js";
import { publishProjectQuestions } from "../src/service/survey/definition.js";
import { randomUUID } from "node:crypto";
import { createContentTranslationAvailabilityService } from "../src/service/contentTranslationAvailability.js";
import { createComparisonGitHubAccess } from "../src/service/comparisonGitHubAccess.js";
import { createConversationWriteService } from "../src/service/conversationWrite.js";
import { RealtimeSSEManager } from "../src/service/realtimeSSE.js";
import {
    getConversationCreateProjectOptions,
    getOrCreatePersonalOrganization,
    getOrCreateInitialWorkspace,
    resolveConversationCreateTargetResult,
} from "../src/service/projectAccess.js";
import {
    getConversationForEdit,
    updateConversation,
} from "../src/service/postEdit.js";
import { getEffectiveConversationParticipationMode } from "../src/service/conversationParticipationMode.js";
import { createEagerContentTranslationWorkForKnownConversation } from "../src/service/contentTranslation.js";
import { readDbFixtureSql } from "./dbFixture.js";

const userId = "00000000-0000-4000-8000-000000000001";

describe("conversation project editing", () => {
    const pg = createTestPostgres();
    let db: PostgresJsDatabase;
    let conversationId: number;
    let sourceProjectId: number;
    let destinationProjectId: number;
    const enqueueTranslationWork =
        vi.fn<(workIds: number[]) => Promise<void>>();

    function update(data: ReturnType<typeof request>) {
        return updateConversation({
            db,
            userId,
            data,
            voteBuffer: createVoteBufferMock(),
        });
    }

    function save(data: ReturnType<typeof request>) {
        const service = createConversationWriteService({
            db,
            googleCloudCredentials: undefined,
            valkeyRef: { current: undefined },
            realtimeSSEManager: new RealtimeSSEManager(),
            voteBuffer: createVoteBufferMock(),
            assertComparisonGitHubAllowed: () => undefined,
            enqueueTranslationWork,
        });
        return service.update({ userId, request: data, displayLanguage: "en" });
    }

    function migration(name: string) {
        return readFileSync(
            new URL(`../database/flyway/${name}.sql`, import.meta.url),
            "utf8",
        );
    }

    beforeAll(async () => {
        const { client } = await pg.start({
            max: 8,
            onnotice: () => undefined,
        });
        db = drizzle({ client });
        await db.execute(
            sql.raw(readDbFixtureSql("conversation-project-edit.sql")),
        );
        await db.execute(sql.raw(migration("V0100__strange_wildside")));
        await db.execute(
            sql.raw(
                migration("V0100.1__record_conversation_project_assignments"),
            ),
        );
        const scopeConstraint = migration("V0101__special_lady_deathstrike")
            .split("--> statement-breakpoint")
            .find((statement) =>
                statement.includes(
                    'ADD CONSTRAINT "email_update_scope_conversation_project_fk"',
                ),
            );
        if (scopeConstraint === undefined)
            throw new Error("Missing generated assignment foreign key");
        await db.execute(sql.raw(scopeConstraint));
    }, 120_000);

    afterAll(pg.stop, 120_000);

    async function addConversation({
        slugId,
        projectId,
    }: {
        slugId: string;
        projectId: number;
    }) {
        const [config] = await db
            .insert(polisConversationConfigTable)
            .values({})
            .returning();
        const [conversation] = await db
            .insert(conversationTable)
            .values({ slugId, projectId, polisConfigId: config.id })
            .returning({ id: conversationTable.id });
        const [content] = await db
            .insert(conversationContentTable)
            .values({ conversationId: conversation.id, title: "Conversation" })
            .returning({ id: conversationContentTable.id });
        await db
            .update(conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(conversationTable.id, conversation.id));
        return conversation.id;
    }

    async function addOrganization({
        slug,
        autoProvisionedForUserId,
        role,
    }: {
        slug: string;
        autoProvisionedForUserId?: string;
        role?: "admin" | "moderator";
    }) {
        const [organization] = await db
            .insert(organizationTable)
            .values({
                slug,
                displayName: slug,
                autoProvisionedForUserId,
                directoryVisibility: autoProvisionedForUserId
                    ? "unlisted"
                    : "listed",
                defaultLanguageCode: "en",
                isFullImagePath: false,
            })
            .returning({ id: organizationTable.id });
        if (role)
            await db
                .insert(organizationMembershipTable)
                .values({ organizationId: organization.id, userId, role });
        return organization.id;
    }

    beforeEach(async () => {
        enqueueTranslationWork.mockReset();
        vi.mocked(
            createEagerContentTranslationWorkForKnownConversation,
        ).mockClear();
        await db.execute(
            sql`TRUNCATE conversation_project_assignment, conversation_email_update_conversation, conversation_email_update_delivery, conversation_email_update, conversation_content, conversation_moderation, conversation, polis_conversation_config, project_content, project_contact, survey_config, project_translation_target_language, project_organization_ownership, project_public_slug, project, organization_membership, organization_localization, organization, "user", realtime_event_outbox_topic, realtime_event_outbox RESTART IDENTITY CASCADE`,
        );
        await db
            .insert(userTable)
            .values({ id: userId, username: "facilitator" });
        const organizationId = await addOrganization({
            slug: "owner",
            role: "admin",
        });
        const [source, destination] = await db
            .insert(projectTable)
            .values([
                {
                    slug: "source",
                    title: "Source",
                    directoryVisibility: "listed",
                },
                {
                    slug: "destination",
                    title: "Destination",
                    directoryVisibility: "listed",
                },
            ])
            .returning({ id: projectTable.id, title: projectTable.title });
        sourceProjectId = source.id;
        destinationProjectId = destination.id;
        await db.insert(projectOrganizationOwnershipTable).values([
            { organizationId, projectId: source.id },
            { organizationId, projectId: destination.id },
        ]);
        for (const project of [source, destination]) {
            const [content] = await db
                .insert(projectContentTable)
                .values({ projectId: project.id, title: project.title })
                .returning({ id: projectContentTable.id });
            await db
                .update(projectTable)
                .set({ currentContentId: content.id })
                .where(eq(projectTable.id, project.id));
        }
        conversationId = await addConversation({
            slugId: "conv1234",
            projectId: source.id,
        });
    });

    function request() {
        return Dto.updateConversationRequest.parse({
            conversationSlugId: "conv1234",
            conversationTitle: "Conversation",
            isIndexed: true,
            participationMode: "account_required",
            conversationTypeConfig: {
                conversationType: "polis",
                votingPresentation: "list",
            },
            projectChange: {
                expectedProjectSlug: "source",
                target: { kind: "project", projectSlug: "destination" },
            },
        });
    }

    function noProject(organizationSlug?: string) {
        const data = request();
        data.projectChange = {
            expectedProjectSlug: "source",
            target: { kind: "no_project", organizationSlug },
        };
        return data;
    }

    it("previews the Vue default without creating a personal workspace or changing older responses", async () => {
        const personal = { db, userId, postAsOrganizationSlug: undefined };
        await expect(
            getConversationCreateProjectOptions({
                ...personal,
                includeProjectVisibility: true,
            }),
        ).resolves.toMatchObject({
            success: true,
            newProject: {
                title: "Listed activities",
                directoryVisibility: "listed",
            },
        });
        expect(await db.select().from(organizationTable)).toHaveLength(1);
        await db
            .update(projectTable)
            .set({
                autoProvisionedForOrganizationId: 1,
                legacyVueDefaultForOrganizationId: 1,
            })
            .where(eq(projectTable.id, sourceProjectId));
        const owner = { db, userId, postAsOrganizationSlug: "owner" };
        const legacy = await getConversationCreateProjectOptions(owner);
        if (!legacy.success) throw new Error(legacy.reason);
        expect(legacy).not.toHaveProperty("newProject");
        expect(legacy.projectList[0]).not.toHaveProperty("directoryVisibility");
        const options = await getConversationCreateProjectOptions({
            ...owner,
            includeProjectVisibility: true,
        });
        if (!options.success) throw new Error(options.reason);
        expect(options.suggestedProjectSlug).toBeUndefined();
        expect(options.newProject).toBeUndefined();
        expect(options.projectList).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    projectSlug: "source",
                    directoryVisibility: "listed",
                }),
                expect.objectContaining({
                    projectSlug: "destination",
                    directoryVisibility: "listed",
                }),
            ]),
        );
    });

    it("keeps a personal signup project unlisted and creates one listed destination only on submission", async () => {
        const workspace = await db.transaction((tx) =>
            getOrCreateInitialWorkspace({
                tx,
                userId,
                displayLanguage: "fr",
            }),
        );
        const personal = { db, userId, postAsOrganizationSlug: undefined };
        const options = () =>
            getConversationCreateProjectOptions({
                ...personal,
                includeProjectVisibility: true,
                displayLanguage: "fr",
            });
        const before = await options();
        if (!before.success) throw new Error(before.reason);
        expect(before.newProject).toEqual({
            title: "Activités référencées",
            directoryVisibility: "listed",
        });
        expect(before.projectList).toMatchObject([
            { directoryVisibility: "unlisted" },
        ]);
        const submit = () =>
            resolveConversationCreateTargetResult({
                ...personal,
                autoProvisionedDefaultLanguage: "fr",
                createListedPersonalProject: true,
            });
        const results = await Promise.all([submit(), submit()]);
        expect(results.filter((result) => result.success)).toHaveLength(1);
        const after = await options();
        if (!after.success) throw new Error(after.reason);
        expect(after.newProject).toBeUndefined();
        expect(after.projectList).toHaveLength(2);
        expect(after.suggestedProjectSlug).toBeTruthy();
        expect(after.projectList).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    projectSlug: after.suggestedProjectSlug,
                    directoryVisibility: "listed",
                }),
                expect.objectContaining({
                    projectSlug: before.projectList[0].projectSlug,
                    directoryVisibility: "unlisted",
                }),
            ]),
        );
        await expect(
            resolveConversationCreateTargetResult({
                ...personal,
                autoProvisionedDefaultLanguage: "fr",
                projectSlug: before.projectList[0].projectSlug,
            }),
        ).resolves.toMatchObject({ success: true, target: workspace });
    });

    it("suggests the sole eligible unlisted organization project without offering public provisioning", async () => {
        await db
            .update(projectTable)
            .set({ deletedAt: new Date() })
            .where(eq(projectTable.id, sourceProjectId));
        await db
            .update(projectTable)
            .set({ directoryVisibility: "unlisted" })
            .where(eq(projectTable.id, destinationProjectId));
        const options = await getConversationCreateProjectOptions({
            db,
            userId,
            postAsOrganizationSlug: "owner",
            includeProjectVisibility: true,
        });
        if (!options.success) throw new Error(options.reason);
        expect(options.newProject).toBeUndefined();
        expect(options).toMatchObject({
            suggestedProjectSlug: "destination",
            projectList: [
                { projectSlug: "destination", directoryVisibility: "unlisted" },
            ],
        });
    });

    it.each([true, false])(
        "round-trips indexing intent %s when editing under an unlisted project",
        async (isIndexed) => {
            await db
                .update(projectTable)
                .set({
                    directoryVisibility: "unlisted",
                    autoProvisionedForOrganizationId: 1,
                })
                .where(eq(projectTable.id, sourceProjectId));
            await db
                .update(conversationTable)
                .set({ isIndexed })
                .where(eq(conversationTable.id, conversationId));

            const edit = await getConversationForEdit({
                db,
                userId,
                includeProjectVisibility: true,
                conversationSlugId: "conv1234",
            });
            if (!edit.success) throw new Error("Conversation is not editable");
            expect(edit.currentProjectVisibility).toBe("unlisted");
            expect(edit.isIndexed).toBe(isIndexed);
            expect(edit.projectTarget).toEqual({
                kind: "project",
                projectSlug: "source",
            });
            expect(edit.projectOptions).toContainEqual(
                expect.objectContaining({
                    target: edit.projectTarget,
                    title: "Source",
                    directoryVisibility: "unlisted",
                }),
            );
            const data = Dto.updateConversationRequest.parse({
                ...request(),
                projectChange: undefined,
                participationMode: "email_verification",
                isIndexed: edit.isIndexed,
            });
            await expect(update(data)).resolves.toMatchObject({
                success: true,
            });
            await expect(
                getConversationForEdit({
                    db,
                    userId,
                    conversationSlugId: "conv1234",
                }),
            ).resolves.toMatchObject({
                participationMode: "email_verification",
                isIndexed,
            });
        },
    );

    it.each([
        {
            name: "preserves inheritance for unrelated legacy edits",
            currentSource: "project_inherited",
            requestedMode: "email_verification",
            requestedSource: undefined,
            move: false,
            expectedSource: "project_inherited",
            expectedStoredMode: "guest",
            expectedMode: "email_verification",
        },
        {
            name: "creates an override when a legacy client changes the mode",
            currentSource: "project_inherited",
            requestedMode: "account_required",
            requestedSource: undefined,
            move: false,
            expectedSource: "conversation_override",
            expectedStoredMode: "account_required",
            expectedMode: "account_required",
        },
        {
            name: "allows explicit detachment when the effective value is unchanged",
            currentSource: "project_inherited",
            requestedMode: "email_verification",
            requestedSource: "conversation_override",
            move: false,
            expectedSource: "conversation_override",
            expectedStoredMode: "email_verification",
            expectedMode: "email_verification",
        },
        {
            name: "allows explicit restoration of inheritance",
            currentSource: "conversation_override",
            requestedMode: "guest",
            requestedSource: "project_inherited",
            move: false,
            expectedSource: "project_inherited",
            expectedStoredMode: "guest",
            expectedMode: "email_verification",
        },
        {
            name: "follows the destination project when moving an inherited conversation",
            currentSource: "project_inherited",
            requestedMode: "email_verification",
            requestedSource: undefined,
            move: true,
            expectedSource: "project_inherited",
            expectedStoredMode: "guest",
            expectedMode: "strong_verification",
        },
        {
            name: "preserves an explicit override when moving projects",
            currentSource: "conversation_override",
            requestedMode: "guest",
            requestedSource: undefined,
            move: true,
            expectedSource: "conversation_override",
            expectedStoredMode: "guest",
            expectedMode: "guest",
        },
    ] as const)("$name", async (scenario) => {
        await db
            .update(projectTable)
            .set({ participationMode: "email_verification" })
            .where(eq(projectTable.id, sourceProjectId));
        await db
            .update(projectTable)
            .set({ participationMode: "strong_verification" })
            .where(eq(projectTable.id, destinationProjectId));
        await db
            .update(conversationTable)
            .set({
                participationMode: "guest",
                participationModeSettingsSource: scenario.currentSource,
            })
            .where(eq(conversationTable.id, conversationId));
        const baseRequest = request();
        const data = Dto.updateConversationRequest.parse({
            ...baseRequest,
            isIndexed: false,
            participationMode: scenario.requestedMode,
            participationModeSettingsSource: scenario.requestedSource,
            projectChange: scenario.move
                ? baseRequest.projectChange
                : undefined,
        });
        expect(await update(data)).toMatchObject({
            success: true,
        });
        expect(
            await db
                .select({
                    source: conversationTable.participationModeSettingsSource,
                    storedMode: conversationTable.participationMode,
                    mode: getEffectiveConversationParticipationMode(
                        projectTable.participationMode,
                    ),
                })
                .from(conversationTable)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, conversationTable.projectId),
                )
                .where(eq(conversationTable.id, conversationId)),
        ).toEqual([
            {
                source: scenario.expectedSource,
                storedMode: scenario.expectedStoredMode,
                mode: scenario.expectedMode,
            },
        ]);
        expect(
            await db
                .select({
                    payload: realtimeEventOutboxTable.payload,
                })
                .from(realtimeEventOutboxTable)
                .where(
                    eq(
                        realtimeEventOutboxTable.eventType,
                        "conversation_settings_updated",
                    ),
                ),
        ).toMatchObject([
            {
                payload: {
                    settings: { participationMode: scenario.expectedMode },
                },
            },
        ]);
    });

    it("moves an inherited activity using current settings, not the editor's opening snapshot", async () => {
        const data = request();
        data.editIntent = {
            title: false,
            body: false,
            participationMode: false,
        };
        await db
            .update(projectTable)
            .set({
                participationMode: "strong_verification",
                dynamicTranslationEnabled: true,
            })
            .where(eq(projectTable.id, destinationProjectId));
        await db
            .insert(projectTranslationTargetLanguageTable)
            .values({ projectId: destinationProjectId, languageCode: "fr" });
        await db.update(conversationTable).set({
            participationModeSettingsSource: "project_inherited",
        });
        await db.update(conversationContentTable).set({
            title: "Newer title",
            body: "<p>Newer description</p>",
            bodyPlainText: "Newer description",
        });

        expect(await update(data)).toMatchObject({
            success: true,
        });
        expect(
            await getConversationForEdit({
                db,
                userId,
                conversationSlugId: data.conversationSlugId,
            }),
        ).toMatchObject({
            currentProjectSlug: "destination",
            conversationTitle: "Newer title",
            conversationBody: "<p>Newer description</p>",
            participationModeSettingsSource: "project_inherited",
            participationMode: "strong_verification",
        });
        expect(
            vi.mocked(createEagerContentTranslationWorkForKnownConversation)
                .mock.lastCall?.[0].targetLanguagePolicy,
        ).toMatchObject({
            dynamicTranslationEnabled: true,
            effectiveTargetLanguageCodes: ["en", "fr"],
        });
    });

    it("preserves newer activity overrides on an unrelated full-form save", async () => {
        const data = request();
        data.projectChange = undefined;
        data.isIndexed = false;
        data.editIntent = {
            title: false,
            body: false,
            participationMode: false,
        };
        await db.update(conversationTable).set({
            participationMode: "email_verification",
        });
        expect(await update(data)).toMatchObject({
            success: true,
        });
        expect(
            await getConversationForEdit({
                db,
                userId,
                conversationSlugId: data.conversationSlugId,
            }),
        ).toMatchObject({
            currentProjectSlug: "source",
            isIndexed: false,
            participationMode: "email_verification",
            participationModeSettingsSource: "conversation_override",
        });
        expect(
            await db.select().from(conversationProjectAssignmentTable),
        ).toHaveLength(1);
    });

    it("refreshes the form and Mapping analysis when moving between project surveys", async () => {
        const survey = () =>
            projectSurveySchema.parse({
                questions: [
                    {
                        id: randomUUID(),
                        prompt: "Which option?",
                        required: true,
                        multiple: false,
                        options: ["First", "Second"].map((label) => ({
                            id: randomUUID(),
                            label,
                        })),
                    },
                ],
            });
        const revisions = [
            { projectId: sourceProjectId, revision: 9, definition: survey() },
            {
                projectId: destinationProjectId,
                revision: 1,
                definition: survey(),
            },
        ];
        for (const { projectId, revision, definition } of revisions)
            await db.transaction((tx) =>
                publishProjectQuestions({
                    db: tx,
                    projectId,
                    revision,
                    survey: definition,
                    now: new Date(),
                }),
            );
        const form = () =>
            fetchSurveyForm({
                db,
                conversationSlugId: "conv1234",
                participantId: undefined,
            });
        const generation = async () => {
            const config = polisConversationConfigTable;
            const [row] = await db
                .select({ generation: config.analysisDataGeneration })
                .from(config)
                .innerJoin(
                    conversationTable,
                    eq(conversationTable.polisConfigId, config.id),
                )
                .where(eq(conversationTable.id, conversationId));
            return row.generation;
        };
        const initialGeneration = await generation();
        const before = await form();
        const data = request();
        expect(await update(data)).toMatchObject({
            success: true,
        });
        const after = await form();
        const movedGeneration = await generation();
        expect(movedGeneration).toBeGreaterThan(initialGeneration);
        expect(before.currentRevision).toMatchObject({
            assignmentRevision: 0,
            projectRevision: 9,
        });
        expect(after.currentRevision).toMatchObject({ projectRevision: 1 });
        expect(after.currentRevision).not.toEqual(before.currentRevision);
        expect(after.questions[0].questionSlugId).not.toEqual(
            before.questions[0].questionSlugId,
        );
        data.projectChange = {
            expectedProjectSlug: "destination",
            target: { kind: "project", projectSlug: "source" },
        };
        expect(await update(data)).toMatchObject({
            success: true,
        });
        const returned = await form();
        expect(await generation()).toBeGreaterThan(movedGeneration);
        expect(returned.currentRevision).toMatchObject({ projectRevision: 9 });
        expect(returned.currentRevision).not.toEqual(before.currentRevision);
        expect(returned.questions[0].questionSlugId).toBe(
            before.questions[0].questionSlugId,
        );
    });

    it("moves atomically and publishes the assignment even if a translation wakeup fails", async () => {
        vi.mocked(
            createEagerContentTranslationWorkForKnownConversation,
        ).mockResolvedValueOnce([42]);
        enqueueTranslationWork.mockRejectedValueOnce(
            new Error("Queue unavailable"),
        );
        const response = await save(request());
        expect(response).toMatchObject({
            success: true,
            projectAssignment: {
                previousProjectSlug: "source",
                projectSlug: "destination",
            },
        });
        expect(await db.select().from(conversationTable)).toMatchObject([
            { projectId: destinationProjectId },
        ]);
        expect(
            await db.select().from(conversationProjectAssignmentTable),
        ).toHaveLength(2);
        expect(
            (await db.select().from(realtimeEventOutboxTable)).at(0)?.eventType,
        ).toBe("conversation_settings_updated");
        expect(enqueueTranslationWork).toHaveBeenCalledExactlyOnceWith([42]);
        expect(response).not.toHaveProperty("eagerContentTranslationWorkIds");
    });

    it("applies project translation targets only to activities in that project", async () => {
        await db.update(projectTable).set({ dynamicTranslationEnabled: true });
        await db.insert(projectTranslationTargetLanguageTable).values({
            projectId: sourceProjectId,
            languageCode: "fr",
        });
        const { getContentTranslationAvailabilityForConversation } =
            createContentTranslationAvailabilityService(db);
        const preferences = {
            targetLanguageCode: "fr",
            conversationSlugId: "conv1234",
        } as const;

        await expect(
            getContentTranslationAvailabilityForConversation({
                ...preferences,
                expectedProjectId: sourceProjectId,
            }),
        ).resolves.toEqual({
            isAllowed: true,
            multilingualSetting: {
                dynamicTranslationEnabled: true,
                additionalLanguageCodes: ["en", "fr"],
            },
        });
        await expect(
            getContentTranslationAvailabilityForConversation({
                ...preferences,
                expectedProjectId: destinationProjectId,
            }),
        ).rejects.toMatchObject({ statusCode: 404 });

        await db
            .update(conversationTable)
            .set({ deletedAt: new Date(), currentContentId: null })
            .where(eq(conversationTable.id, conversationId));
        await expect(
            getContentTranslationAvailabilityForConversation({
                ...preferences,
                expectedProjectId: sourceProjectId,
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
    });

    it("allows an eligible co-owner and stops allowing sync once that ownership is revoked", async () => {
        const { assertComparisonGitHubAllowedForConversation } =
            createComparisonGitHubAccess({
                db,
                isOrgOnly: true,
                allowedOrgs: "eligible",
                allowedUsers: "",
            });
        const request = { conversationSlugId: "conv1234", userId };
        await expect(
            assertComparisonGitHubAllowedForConversation(request),
        ).rejects.toMatchObject({ statusCode: 403 });

        const eligible = await addOrganization({ slug: "eligible" });
        await db
            .insert(projectOrganizationOwnershipTable)
            .values({ organizationId: eligible, projectId: sourceProjectId });
        await expect(
            assertComparisonGitHubAllowedForConversation(request),
        ).resolves.toBeUndefined();

        await db
            .update(projectOrganizationOwnershipTable)
            .set({ deletedAt: new Date() })
            .where(
                eq(projectOrganizationOwnershipTable.organizationId, eligible),
            );
        await expect(
            assertComparisonGitHubAllowedForConversation(request),
        ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("rejects a stale assignment without applying other edits", async () => {
        const data = request();
        data.projectChange = {
            expectedProjectSlug: "stale",
            target: { kind: "project", projectSlug: "destination" },
        };
        data.conversationTitle = "Changed";
        expect(await update(data)).toMatchObject({
            success: false,
            reason: "project_assignment_changed",
        });
        expect(await db.select().from(conversationContentTable)).toHaveLength(
            1,
        );
        expect(await db.select().from(realtimeEventOutboxTable)).toHaveLength(
            0,
        );
    });

    it("serializes concurrent moves so a stale save cannot win", async () => {
        const results = await Promise.all([
            update(request()),
            update(request()),
        ]);
        expect(results).toContainEqual(
            expect.objectContaining({ success: true }),
        );
        expect(results).toContainEqual({
            success: false,
            reason: "project_assignment_changed",
        });
    });

    it("rejects a deleted destination", async () => {
        await db
            .update(projectTable)
            .set({ deletedAt: new Date() })
            .where(eq(projectTable.id, destinationProjectId));
        expect(await update(request())).toMatchObject({
            success: false,
            reason: "project_not_available",
        });
    });

    it("rejects moving a locked conversation", async () => {
        await db.insert(conversationModerationTable).values({
            conversationId,
            authorId: userId,
            moderationAction: "lock",
            moderationReason: "spam",
        });
        expect(await update(request())).toMatchObject({
            success: false,
            reason: "conversation_locked",
        });
    });

    it.each(["source", "destination"])(
        "rejects a move during an active %s delivery",
        async (scope) => {
            await db.insert(conversationEmailUpdateDeliveryTable).values({
                projectId:
                    scope === "source" ? sourceProjectId : destinationProjectId,
                updateId: 1,
                acceptedTestAttemptId: 1,
                acceptedByUserId: userId,
                status: "preparing",
                participantPreferenceScope: "project",
                audienceCutoffAt: new Date(),
                displayedParticipantEstimate: 1,
                acceptanceParticipantEstimate: 1,
                requiredOwnerCopyCount: 1,
                acceptedAt: new Date(),
            });
            expect(await update(request())).toMatchObject({
                success: false,
                reason: "active_delivery_conflict",
            });
        },
    );

    it("requires destination creation permission even when the source is editable", async () => {
        const organizationId = await addOrganization({
            slug: "destination-only",
            role: "moderator",
        });
        await db
            .update(projectOrganizationOwnershipTable)
            .set({ organizationId })
            .where(
                eq(
                    projectOrganizationOwnershipTable.projectId,
                    destinationProjectId,
                ),
            );
        await expect(save(request())).rejects.toMatchObject({
            statusCode: 403,
        });
        expect(await db.select().from(conversationTable)).toMatchObject([
            { projectId: sourceProjectId },
        ]);
    });

    it("derives Email Update permissions through any owner rather than the displayed organization", async () => {
        await db.update(organizationMembershipTable).set({ role: "moderator" });
        const organizationId = await addOrganization({
            slug: "email-owner",
            role: "admin",
        });
        await db
            .insert(projectOrganizationOwnershipTable)
            .values({ projectId: destinationProjectId, organizationId });
        const options = await getConversationProjectOptions({ db, userId });
        const projects = options.filter(
            (option) => "organizationSlugs" in option,
        );
        expect(projects).toMatchObject([
            {
                target: { kind: "project", projectSlug: "destination" },
                emailUpdates: { canConfigure: true },
            },
        ]);
        expect(new Set(projects[0].organizationSlugs)).toEqual(
            new Set(["owner", "email-owner"]),
        );
    });

    async function expectOwnScopes() {
        const options = await getConversationProjectOptions({ db, userId });
        const scopes = options.filter(
            (option) => option.target.kind === "no_project",
        );
        expect(scopes).toHaveLength(2);
        expect(scopes.map((option) => option.target)).toEqual(
            expect.arrayContaining([
                { kind: "no_project", organizationSlug: undefined },
                { kind: "no_project", organizationSlug: "owner" },
            ]),
        );
    }

    it("keeps the Vue posting identity when another organization co-owns the project", async () => {
        const organizationId = await addOrganization({
            slug: "team",
            role: "admin",
        });
        await db.insert(projectOrganizationOwnershipTable).values({
            projectId: sourceProjectId,
            organizationId,
        });
        await db
            .update(projectTable)
            .set({
                autoProvisionedForOrganizationId: organizationId,
                legacyVueDefaultForOrganizationId: organizationId,
            })
            .where(eq(projectTable.id, sourceProjectId));
        await expect(
            getConversationForEdit({
                db,
                userId,
                conversationSlugId: "conv1234",
            }),
        ).resolves.toMatchObject({
            success: true,
            postAsOrganizationSlug: "team",
            currentProjectTitle: "Source",
            projectTarget: { kind: "no_project", organizationSlug: "team" },
        });
    });

    it("provisions one personal scope only on save, even on concurrent first moves", async () => {
        await expectOwnScopes();
        expect(await db.select().from(organizationTable)).toHaveLength(1);
        const results = await Promise.all([
            save(noProject()),
            save(noProject()),
        ]);
        expect(results).toContainEqual({
            success: false,
            reason: "project_assignment_changed",
        });
        expect(results.find((result) => result.success)).toMatchObject({
            success: true,
            projectAssignment: { target: { kind: "no_project" } },
        });
        expect(await db.select().from(realtimeEventOutboxTable)).toMatchObject([
            {
                eventType: "conversation_settings_updated",
                payload: { settings: { isIndexed: false } },
            },
        ]);
        const personal = await db
            .select()
            .from(organizationTable)
            .where(eq(organizationTable.autoProvisionedForUserId, userId));
        expect(personal).toHaveLength(1);
        await expectPersonalAssignment(personal[0].id);
        await expectOwnScopes();
    });

    async function expectPersonalAssignment(organizationId: number) {
        const projects = await db
            .select()
            .from(projectTable)
            .where(
                eq(
                    projectTable.autoProvisionedForOrganizationId,
                    organizationId,
                ),
            );
        expect(projects).toHaveLength(1);
        expect(await db.select().from(conversationTable)).toMatchObject([
            { projectId: projects[0].id },
        ]);
    }

    it("coordinates personal moves with personal organization creation from other flows", async () => {
        const data = noProject();
        const [organization, response] = await Promise.all([
            getOrCreatePersonalOrganization({
                db,
                userId,
                autoProvisionedDefaultLanguage: "en",
            }),
            update(data),
        ]);
        expect(response.success).toBe(true);
        expect(
            await db
                .select()
                .from(organizationTable)
                .where(eq(organizationTable.autoProvisionedForUserId, userId)),
        ).toHaveLength(1);
        await expectPersonalAssignment(organization.organizationId);
    });

    it("does not expose or move into another user's personal scope through an organization slug", async () => {
        const otherUserId = "00000000-0000-4000-8000-000000000002";
        await db
            .insert(userTable)
            .values({ id: otherUserId, username: "other-user" });
        await addOrganization({
            slug: "other-personal",
            autoProvisionedForUserId: otherUserId,
            role: "admin",
        });
        await expectOwnScopes();
        await expect(save(noProject("other-personal"))).rejects.toMatchObject({
            statusCode: 403,
        });
        expect(await db.select().from(conversationTable)).toMatchObject([
            { projectId: sourceProjectId },
        ]);
    });

    it("refuses personal and organization defaults before provisioning for an unauthorized source editor", async () => {
        await db.update(organizationMembershipTable).set({ role: "moderator" });
        await addOrganization({ slug: "other-owner", role: "admin" });
        await expect(save(noProject())).rejects.toMatchObject({
            statusCode: 403,
        });
        await expect(save(noProject("other-owner"))).rejects.toMatchObject({
            statusCode: 403,
        });
        expect(await db.select().from(organizationTable)).toHaveLength(2);
        expect(await db.select().from(projectTable)).toHaveLength(2);
    });

    it("loads destination options in a bounded number of queries", async () => {
        const rows = await db
            .insert(projectTable)
            .values(
                Array.from(
                    { length: 12 },
                    (_, index) =>
                        ({
                            slug: `project-${String(index)}`,
                            title: `Project ${String(index)}`,
                            directoryVisibility: "listed",
                        }) satisfies typeof projectTable.$inferInsert,
                ),
            )
            .returning({ id: projectTable.id });
        await db
            .insert(projectOrganizationOwnershipTable)
            .values(
                rows.map((row) => ({ projectId: row.id, organizationId: 1 })),
            );
        const selects = vi.spyOn(db, "select");
        const options = await getConversationProjectOptions({ db, userId });
        expect(
            options.filter((option) => option.target.kind === "project"),
        ).toHaveLength(14);
        expect(selects.mock.calls.length).toBeLessThanOrEqual(4);
        selects.mockRestore();
    });

    it("turns off an explicit Email Updates override during a move", async () => {
        await db
            .update(conversationTable)
            .set({ conversationEmailUpdateEnabledOverride: true })
            .where(eq(conversationTable.id, conversationId));
        const data = request();
        data.conversationEmailUpdateEnabledOverride = false;
        expect(await update(data)).toMatchObject({
            success: true,
        });
        expect(
            (await db.select().from(conversationTable)).at(0)
                ?.conversationEmailUpdateEnabledOverride,
        ).toBe(false);
    });

    it("preserves an unchanged analysis preference on an ordinary save", async () => {
        await db
            .update(polisConversationConfigTable)
            .set({ preferredOpinionGroupCount: 3 });
        const data = request();
        data.projectChange = undefined;
        if (data.conversationTypeConfig.conversationType === "polis")
            data.conversationTypeConfig.preferredOpinionGroupCount = 3;
        expect(await update(data)).toMatchObject({
            success: true,
        });
        expect(
            (await db.select().from(polisConversationConfigTable)).at(0)
                ?.preferredOpinionGroupCount,
        ).toBe(3);
    });

    it("stops scheduling translations when moving to a project with translation disabled", async () => {
        const data = request();
        await db
            .update(projectTable)
            .set({ dynamicTranslationEnabled: true })
            .where(eq(projectTable.id, sourceProjectId));
        await db.insert(projectTranslationTargetLanguageTable).values({
            projectId: sourceProjectId,
            languageCode: "fr",
        });
        await expect(save(data)).resolves.toMatchObject({ success: true });
        expect(
            vi.mocked(createEagerContentTranslationWorkForKnownConversation)
                .mock.lastCall?.[0].targetLanguagePolicy,
        ).toMatchObject({
            dynamicTranslationEnabled: false,
            effectiveTargetLanguageCodes: [],
        });
    });

    it("keeps project targets independent of the detected source language on edit", async () => {
        await db
            .update(projectTable)
            .set({ dynamicTranslationEnabled: true })
            .where(eq(projectTable.id, sourceProjectId));
        await db.insert(projectTranslationTargetLanguageTable).values({
            projectId: sourceProjectId,
            languageCode: "fr",
        });
        await db
            .update(conversationContentTable)
            .set({ sourceLanguageCode: "es" })
            .where(eq(conversationContentTable.conversationId, conversationId));
        const data = request();
        data.projectChange = undefined;
        data.isIndexed = false;
        expect(await update(data)).toMatchObject({
            success: true,
        });
        expect(
            vi.mocked(createEagerContentTranslationWorkForKnownConversation)
                .mock.lastCall?.[0],
        ).toMatchObject({
            conversationSource: { sourceLanguageCode: "es" },
            targetLanguagePolicy: {
                effectiveTargetLanguageCodes: ["en", "fr"],
            },
        });
    });

    it("does not upgrade shared authorization locks during concurrent Email Update-enabled moves", async () => {
        const otherProjects = await db
            .insert(projectTable)
            .values([
                {
                    slug: "other-source",
                    title: "Other source",
                    directoryVisibility: "listed",
                },
                {
                    slug: "other-destination",
                    title: "Other destination",
                    directoryVisibility: "listed",
                },
            ])
            .returning({ id: projectTable.id });
        const [otherSource, otherDestination] = otherProjects;
        await db.insert(projectOrganizationOwnershipTable).values(
            otherProjects.map((project) => ({
                projectId: project.id,
                organizationId: 1,
            })),
        );
        await addConversation({
            slugId: "conv5678",
            projectId: otherSource.id,
        });
        await db
            .update(projectTable)
            .set({ conversationEmailUpdateDefaultEnabled: true })
            .where(
                inArray(projectTable.id, [
                    destinationProjectId,
                    otherDestination.id,
                ]),
            );
        await db.insert(projectContactTable).values([
            {
                projectId: destinationProjectId,
                firstName: "Contact",
                email: "contact@example.com",
            },
            {
                projectId: otherDestination.id,
                firstName: "Contact",
                email: "contact@example.com",
            },
        ]);
        const second = request();
        second.conversationSlugId = "conv5678";
        second.projectChange = {
            expectedProjectSlug: "other-source",
            target: { kind: "project", projectSlug: "other-destination" },
        };
        const results = await Promise.all([update(request()), update(second)]);
        expect(results.every((result) => result.success)).toBe(true);
    });

    it("resolves No Project to the selected organization's default", async () => {
        const response = await save(noProject("owner"));
        expect(response).toMatchObject({
            success: true,
            projectAssignment: {
                target: { kind: "no_project", organizationSlug: "owner" },
            },
        });
    });

    it("rejects a Vue shortcut to a project now owned by another organization", async () => {
        const newOwner = await addOrganization({ slug: "new-owner" });
        await db
            .update(projectTable)
            .set({
                autoProvisionedForOrganizationId: 1,
                legacyVueDefaultForOrganizationId: 1,
            })
            .where(eq(projectTable.id, destinationProjectId));
        await db
            .update(projectOrganizationOwnershipTable)
            .set({ organizationId: newOwner })
            .where(
                eq(
                    projectOrganizationOwnershipTable.projectId,
                    destinationProjectId,
                ),
            );
        expect(await save(noProject("owner"))).toMatchObject({
            success: false,
            reason: "project_not_available",
        });
        expect(await db.select().from(conversationTable)).toMatchObject([
            { projectId: sourceProjectId },
        ]);
    });

    it("retains historical scope while enforcing current scope for new Email Updates", async () => {
        const [emailUpdate] = await db
            .insert(conversationEmailUpdateTable)
            .values({
                projectId: sourceProjectId,
                scopeKind: "listed_project",
                createdByUserId: userId,
                authorizingOrganizationId: 1,
                authorizingPremiumFeatureId: 1,
                projectTitleSnapshot: "Source",
                replyToNameSnapshot: "Owner",
                replyToEmailSnapshot: "contact@example.com",
                subject: "Update",
                bodyHtml: "<p>Update</p>",
                bodyPlainText: "Update",
            })
            .returning({ id: conversationEmailUpdateTable.id });
        const snapshot = {
            updateId: emailUpdate.id,
            projectId: sourceProjectId,
            conversationId,
            conversationTitleSnapshot: "Conversation",
            conversationUrlSnapshot: "/project/source/conversation/conv1234/",
        };
        await db
            .insert(conversationEmailUpdateConversationTable)
            .values(snapshot);
        expect(await update(request())).toMatchObject({ success: true });
        expect(
            (
                await db.select().from(conversationEmailUpdateConversationTable)
            ).at(0),
        ).toMatchObject(snapshot);
        await expect(
            db
                .insert(conversationEmailUpdateConversationTable)
                .values({ ...snapshot, updateId: emailUpdate.id + 1 }),
        ).rejects.toThrow();
        await expect(
            db
                .insert(conversationProjectAssignmentTable)
                .values({ projectId: 999, conversationId }),
        ).rejects.toThrow();
        await expect(
            db
                .update(conversationProjectAssignmentTable)
                .set({ projectId: destinationProjectId })
                .where(
                    eq(
                        conversationProjectAssignmentTable.projectId,
                        sourceProjectId,
                    ),
                ),
        ).rejects.toThrow();
    });
});
