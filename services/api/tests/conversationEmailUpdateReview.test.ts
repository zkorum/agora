import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getTableConfig, withReplicas } from "drizzle-orm/pg-core";
import { parseHTML } from "linkedom";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
    createConversationEmailUpdateService,
    type ConversationEmailUpdateService,
} from "./conversationEmailUpdateController.js";
import { lockConversationEmailUpdateProject } from "../src/service/conversationEmailUpdateProjectLock.js";
import { hasScopedProjectCapability } from "../src/service/organizationAuthorization.js";
import {
    createConversationEmailUpdateService as createCoreService,
    readManagementEmailHistory,
} from "../src/service/conversationEmailUpdate.js";
import { buildConversationEmailParticipationQuery } from "../src/shared-backend/conversationEmailUpdateParticipation.js";
import {
    getConversationEmailUpdateActor,
    getOwnedEmailUpdateReviewId,
} from "../src/service/conversationEmailUpdateAuthorization.js";
import {
    userTable,
    userDisplayLanguageTable,
    emailTable,
    organizationTable,
    organizationMembershipTable,
    premiumFeatureEntitlementTable,
    projectTable,
    projectPublicSlugTable,
    projectContentTable,
    projectContactTable,
    projectOrganizationOwnershipTable,
    projectOrganizationAttributionTable,
    projectExternalOrganizationTable,
    polisConversationConfigTable,
    conversationTable,
    conversationContentTable,
    opinionTable,
    conversationEmailUpdateTable,
    conversationEmailUpdateConversationTable,
    conversationEmailUpdateTestAttemptTable,
    conversationEmailUpdateDeliveryTable,
    conversationEmailUpdateEmailSuppressionTable,
    conversationEmailUpdateUserProjectPreferenceTable,
} from "../src/shared-backend/schema.js";
import {
    Dto,
    type ConversationEmailUpdateDevComparisonRequest,
    type ConversationEmailUpdatePrepareDraftRequest,
    type ConversationEmailUpdateConfigurationUpdateRequest,
} from "../src/shared/types/dto.js";
import { readDbFixtureSql } from "./dbFixture.js";
import { createTestPostgres } from "./testPostgres.js";
import {
    readEmailSettings,
    saveEmailSettings,
} from "../src/service/emailSettings.js";
import { readEmailReceipt } from "../src/service/emailPreferenceReceipt.js";

process.env.TESTCONTAINERS_RYUK_DISABLED ??= "true";
const owner = "00000000-0000-4000-8000-000000000001";
const participant = "00000000-0000-4000-8000-000000000002";
const past = new Date("2026-01-01T00:00:00Z");
const draft = {
    selection: {
        kind: "project",
        projectSlug: "river",
        conversationSlugIds: ["convo001"],
    },
    subject: "Our next steps",
    bodyHtml: "<p>Thank you for participating.</p>",
} satisfies ConversationEmailUpdatePrepareDraftRequest;
const options = {
    sendingEnabled: true,
    baseImageServiceUrl: "https://images.example.com/",
    siteBaseUrl: "https://agora.example.com",
    managementSiteBaseUrl: "https://management.example.com",
};

describe("locked Conversation Email Update reviews", () => {
    const pg = createTestPostgres("review_test");
    let db: PostgresJsDatabase;
    let service: ConversationEmailUpdateService;
    let primaryOnlyService: ConversationEmailUpdateService;
    const queries: string[] = [];

    beforeAll(async () => {
        const { client } = await pg.start({ max: 8 });
        db = drizzle({
            client,
            logger: {
                logQuery: (query) => {
                    queries.push(query);
                },
            },
        });
        service = createConversationEmailUpdateService({ db, ...options });
        primaryOnlyService = createConversationEmailUpdateService({
            ...options,
            db: withReplicas(db, [db], () => {
                throw new Error("Stale replica must not authorize previews");
            }),
        });
    }, 120_000);
    afterAll(pg.stop);
    beforeEach(async () => {
        // This connection exists only inside the disposable test container.
        await db.execute(
            sql`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`,
        );
        await db.execute(
            sql.raw(readDbFixtureSql("conversation-email-update-review.sql")),
        );
        await db.insert(userTable).values([
            { id: owner, username: "facilitator" },
            { id: participant, username: "participant" },
        ]);
        await db.insert(emailTable).values([
            { userId: owner, email: "owner@example.com", type: "primary" },
            {
                userId: participant,
                email: "participant@example.com",
                type: "primary",
            },
        ]);
        await db.insert(organizationTable).values({
            slug: "council",
            displayName: "Council",
            defaultLanguageCode: "en",
            directoryVisibility: "listed",
            isFullImagePath: false,
        });
        await db
            .insert(organizationMembershipTable)
            .values({ organizationId: 1, userId: owner, role: "admin" });
        await db.insert(projectTable).values({
            slug: "river",
            title: "River District",
            directoryVisibility: "listed",
            conversationEmailUpdateDefaultEnabled: true,
        });
        await db.insert(projectContentTable).values({
            projectId: 1,
            title: "River District",
            bannerPath: "river.png",
        });
        await db
            .update(projectTable)
            .set({ currentContentId: 1 })
            .where(eq(projectTable.id, 1));
        await db
            .insert(projectOrganizationOwnershipTable)
            .values({ projectId: 1, organizationId: 1 });
        await db.insert(projectContactTable).values({
            projectId: 1,
            firstName: "Alex",
            email: "contact@example.com",
        });
        await addConversation({ slugId: "convo001", title: "A shared future" });
        await db.insert(opinionTable).values({
            slugId: "opinion1",
            authorId: participant,
            conversationId: 1,
            currentContentId: 1,
            createdAt: past,
        });
        await db
            .insert(conversationEmailUpdateUserProjectPreferenceTable)
            .values({
                userId: participant,
                projectId: 1,
                enabled: true,
                choiceSource: "settings",
                choiceAt: past,
            });
    });

    async function addConversation({
        slugId = "convo002",
        title = "Another real conversation",
    } = {}) {
        const [config] = await db
            .insert(polisConversationConfigTable)
            .values({})
            .returning();
        const [conversation] = await db
            .insert(conversationTable)
            .values({ projectId: 1, slugId, polisConfigId: config.id })
            .returning();
        const [content] = await db
            .insert(conversationContentTable)
            .values({ conversationId: conversation.id, title })
            .returning();
        await db
            .update(conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(conversationTable.id, conversation.id));
        return conversation;
    }

    it("restores inheritance and keeps private activity names out of account search", async () => {
        const reader = { db, userId: participant, sendingEnabled: true };
        const target = {
            kind: "activity",
            conversationSlugId: "convo001",
        } as const;
        const request = {
            target,
            search: "",
            filter: "all",
            language: "en",
        } as const;
        const row = (await readEmailSettings({ ...reader, request })).items.at(
            0,
        );
        if (!row) throw new Error("Missing subscription");
        expect(row).toMatchObject({
            choice: "inherit",
            enabled: true,
            available: true,
        });
        await db.update(conversationTable).set({ isIndexed: false });
        const search = async () =>
            await readEmailSettings({
                ...reader,
                request: {
                    ...request,
                    target: { kind: "account" },
                    search: "shared future",
                },
            });
        expect((await search()).items).toHaveLength(0);
        for (const value of ["off", "inherit"] as const) {
            const reference = crypto.randomUUID();
            await saveEmailSettings({
                ...reader,
                request: {
                    reference,
                    target,
                    resume: false,
                    change: { kind: "activity", key: row.key, value },
                },
            });
            expect(
                await readEmailReceipt({ db, userId: participant, reference }),
            ).toEqual({ confirmed: true });
            expect(
                await readEmailReceipt({ db, userId: owner, reference }),
            ).toEqual({ confirmed: false });
            expect((await search()).items).toHaveLength(
                value === "off" ? 1 : 0,
            );
            expect(
                (await readEmailSettings({ ...reader, request })).items.at(0)
                    ?.enabled,
            ).toBe(value === "inherit");
        }
    });

    it("preserves an account pause across legacy project and activity opt-ins", async () => {
        const userId = participant;
        await saveEmailSettings({
            db,
            userId,
            sendingEnabled: true,
            request: {
                target: { kind: "account" },
                reference: crypto.randomUUID(),
                change: { kind: "global", paused: true },
                resume: false,
            },
        });
        expect(
            await service.updatePreference({
                userId,
                request: {
                    operation: "set_project_preference",
                    projectSlug: "river",
                    enabled: true,
                    source: { kind: "settings" },
                },
            }),
        ).toMatchObject({ success: true, result: { globalResumed: false } });
        const activityChoice = {
            operation: "set_conversation_preference",
            conversationSlugId: "convo001",
            enabled: true,
        } as const;
        const retryLegacyOnboarding = async () =>
            await service.updatePreference({
                userId,
                request: { ...activityChoice, source: "onboarding" },
            });
        expect(await retryLegacyOnboarding()).toEqual({
            success: false,
            reason: "feature_not_available",
        });
        const saved = await service.updatePreference({
            userId,
            request: { ...activityChoice, source: "settings" },
        });
        expect(saved).toMatchObject({
            success: true,
            result: {
                globalResumed: false,
                conversationPreferences: [
                    { state: "enabled", resolvedEnabled: false },
                ],
            },
        });
        expect(await retryLegacyOnboarding()).toEqual(saved);
        expect(
            (
                await readEmailSettings({
                    db,
                    userId,
                    sendingEnabled: true,
                    request: {
                        target: { kind: "account" },
                        language: "en",
                        filter: "all",
                        search: "",
                    },
                })
            ).paused,
        ).toBe(true);
    });

    it("freezes listed project links for management reviews even for Vue standalone activities", async () => {
        await db.insert(projectPublicSlugTable).values({projectId:1,slug:"river",isCurrent:true});
        const [project] = await db
            .update(projectTable)
            .set({ autoProvisionedForOrganizationId: 1 })
            .where(eq(projectTable.slug, "river"))
            .returning();
        const result = await service.prepareManagementDraft({
            userId: owner,
            projectSlugId: project.slugId,
            request: draft,
        });
        if (!result.success) throw new Error(JSON.stringify(result));
        const [snapshot] = await db
            .select()
            .from(conversationEmailUpdateConversationTable);
        expect(snapshot.conversationUrlSnapshot).toBe(
            "https://management.example.com/project/river/activity/convo001/",
        );
        const [review] = await db.select().from(conversationEmailUpdateTable);
        expect(review.brandingSnapshot).toMatchObject({
            projectUrl: "https://management.example.com/project/river/",
        });
        expect(result.review.branding.attributions).toBeUndefined();
        expect(review.replyToEmailSnapshot).toBe("contact@example.com");
        expect(JSON.stringify(result.review.preview)).not.toMatch(
            /(?:owner|participant)@example\.com/,
        );
        await acceptedTest(result.review.updateId);
    });

    it("never substitutes a verified account or a credited owner for a missing project contact", async () => {
        await db.insert(projectOrganizationAttributionTable).values({
            projectId: 1,
            organizationId: 1,
            role: "project_owner",
        });
        await db.update(projectContactTable).set({ deletedAt: new Date() });
        for (const request of [
            { target: "project", projectSlug: "river", defaultEnabled: true },
            {
                target: "conversation",
                conversationSlugId: "convo001",
                setting: "enabled",
            },
        ] satisfies ConversationEmailUpdateConfigurationUpdateRequest[]) {
            expect(
                await service.updateConfiguration({ userId: owner, request }),
            ).toEqual({
                success: false,
                reason: "missing_participant_contact_email",
            });
        }
        expect(
            await service.prepareDraft({ userId: owner, request: draft }),
        ).toMatchObject({ success: false });
        expect(await db.select().from(conversationEmailUpdateTable)).toEqual(
            [],
        );
        for (const request of [
            {
                operation: "set_project_preference",
                projectSlug: "river",
                source: { kind: "settings" },
            },
            {
                operation: "set_conversation_preference",
                conversationSlugId: "convo001",
                source: "settings",
            },
        ] as const) {
            expect(
                await service.updatePreference({
                    userId: participant,
                    request: { ...request, enabled: true },
                }),
            ).toMatchObject({
                success: false,
                reason: "feature_not_available",
            });
            expect(
                await service.updatePreference({
                    userId: participant,
                    request: { ...request, enabled: false },
                }),
            ).toMatchObject({ success: true });
        }
    });

    it("keeps account settings private and rejects opt-in with an invalid legacy contact", async () => {
        await db.update(projectContactTable).set({ email: "invalid" });
        const reader = { db, userId: participant, sendingEnabled: true };
        const target = { kind: "account" } as const;
        const settings = await readEmailSettings({
            ...reader,
            request: { target, language: "en", filter: "all", search: "" },
        });
        expect(settings.items).toMatchObject([{ available: false }]);
        expect(settings.items[0]).not.toHaveProperty("contactEmail");
        expect(JSON.stringify(settings)).not.toContain("@example.com");
        await expect(
            saveEmailSettings({
                ...reader,
                request: {
                    target,
                    reference: randomUUID(),
                    resume: false,
                    change: {
                        kind: "project",
                        key: settings.items[0].key,
                        value: "on",
                    },
                },
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("blocks test and final delivery if the contact loses its email after review", async () => {
        const request = await acceptedTest();
        await db.update(projectContactTable).set({
            email: null,
            websiteUrl: "https://council.example.com",
        });
        expect(await sendTest(request.updateId)).toMatchObject({
            success: false,
            error: { reason: "review_required" },
        });
        expect(await service.send({ userId: owner, request })).toMatchObject({
            success: false,
        });
        expect(
            await db.select().from(conversationEmailUpdateDeliveryTable),
        ).toEqual([]);
    });

    async function prepare(
        request: ConversationEmailUpdatePrepareDraftRequest = draft,
    ) {
        const result = Dto.conversationEmailUpdatePrepareDraftResponse.parse(
            await service.prepareDraft({ userId: owner, request }),
        );
        if (!result.success) throw new Error(JSON.stringify(result));
        return result.review;
    }

    it.each([
        { target: "project", projectSlug: "river", defaultEnabled: false },
        {
            target: "conversation",
            conversationSlugId: "convo001",
            setting: "disabled",
        },
    ] satisfies ConversationEmailUpdateConfigurationUpdateRequest[])(
        "rejects $target configuration if membership was revoked after preflight",
        async (request) => {
            const canConfigure = () =>
                hasScopedProjectCapability({
                    db,
                    userId: owner,
                    target:
                        request.target === "project"
                            ? {
                                  kind: "project",
                                  projectSlug: request.projectSlug,
                              }
                            : {
                                  kind: "conversation",
                                  conversationSlugId:
                                      request.conversationSlugId,
                              },
                    capability: "conversation_email_update",
                });
            expect(await canConfigure()).toBe(true);
            await db
                .update(organizationMembershipTable)
                .set({ role: "moderator" });
            await expect(
                service.updateConfiguration({ userId: owner, request }),
            ).rejects.toMatchObject({ statusCode: 403 });
            expect(await canConfigure()).toBe(false);
        },
    );
    it("snapshots real project owners, sponsors and partners and detects attribution changes", async () => {
        await db.insert(projectExternalOrganizationTable).values([
            {
                projectId: 1,
                displayName: "River Foundation",
                defaultLanguageCode: "en",
                imagePath: "foundation.png",
            },
            {
                projectId: 1,
                displayName: "Neighborhood Network",
                defaultLanguageCode: "en",
            },
        ]);
        await db.insert(projectOrganizationAttributionTable).values([
            { projectId: 1, role: "project_owner", organizationId: 1 },
            { projectId: 1, role: "sponsor", externalOrganizationId: 1 },
            { projectId: 1, role: "partner", externalOrganizationId: 2 },
        ]);
        const review = await prepare();
        expect(review.branding.attributions).toHaveLength(3);
        expect(review.preview.text).toContain("Project Owners\n- Council");
        expect(review.preview.text).toContain("Sponsors\n- River Foundation");
        expect(review.preview.text).toContain(
            "Partners\n- Neighborhood Network",
        );
        expect(review.preview.html).toContain("foundation.png");
        await db
            .update(projectExternalOrganizationTable)
            .set({ displayName: "New sponsor name" })
            .where(eq(projectExternalOrganizationTable.id, 1));
        const result = await sendTest(review.updateId);
        expect(result.success).toBe(false);
    });

    function sendTest(updateId: string) {
        return service.sendTest({
            userId: owner,
            request: { updateId, requestId: randomUUID() },
        });
    }

    async function markAccepted(requestId: string) {
        await db
            .update(conversationEmailUpdateTestAttemptTable)
            .set({
                status: "provider_accepted",
                authorizedAt: new Date(),
                finishedAt: new Date(),
                providerMessageId: randomUUID(),
            })
            .where(
                eq(conversationEmailUpdateTestAttemptTable.publicId, requestId),
            );
    }

    async function acceptedTest(reviewId?: string) {
        const updateId = reviewId ?? (await prepare()).updateId;
        const requestId = randomUUID();
        const result = await service.sendTest({
            userId: owner,
            request: { updateId, requestId },
        });
        expect(result).toMatchObject({
            success: true,
            testAttemptId: requestId,
        });
        await markAccepted(requestId);
        return {
            updateId,
            testAttemptId: requestId,
            displayedParticipantEstimate: 1,
            contentPolicyAcknowledged: true as const,
        };
    }

    it.each(["before review", "after review"])(
        "keeps sending and sent history available when a project is unlisted %s",
        async (timing) => {
            if (timing === "before review")
                await db
                    .update(projectTable)
                    .set({ directoryVisibility: "unlisted" });
            const review = await prepare();
            if (timing === "before review") {
                expect(review.preview.text).toContain(
                    "https://agora.example.com/conversation/convo001/",
                );
                expect(review.preview.text).not.toContain("/project/river/");
            } else {
                await db
                    .update(projectTable)
                    .set({ directoryVisibility: "unlisted" });
            }
            expect(
                await service.getWorkspace({
                    userId: participant,
                    request: {
                        context: { kind: "project", projectSlug: "river" },
                    },
                }),
            ).toEqual({ success: false, reason: "context_not_found" });
            const request = await acceptedTest(review.updateId);
            expect(
                await service.send({ userId: owner, request }),
            ).toMatchObject({
                success: true,
            });
            expect(
                await service.listHistory({
                    userId: owner,
                    request: {
                        context: { kind: "project", projectSlug: "river" },
                        limit: 20,
                    },
                }),
            ).toMatchObject({
                success: true,
                items: [{ updateId: review.updateId }],
            });
        },
    );

    describe("read-only dev comparisons", () => {
        const comparison = {
            ...draft,
            language: "en",
        } satisfies ConversationEmailUpdateDevComparisonRequest;

        async function compare(
            request: ConversationEmailUpdateDevComparisonRequest = comparison,
        ) {
            const result = await primaryOnlyService.compareDev({
                userId: owner,
                request,
            });
            if (!result.success) throw new Error(JSON.stringify(result));
            return result;
        }

        it("renders all three variants on the primary without writes, locks or audience queries", async () => {
            queries.length = 0;
            const result = await compare();
            const comparisonQueries = queries.join("\n");
            expect(comparisonQueries).toContain("read only");
            expect(comparisonQueries).toContain("repeatable read");
            expect(comparisonQueries).not.toMatch(
                /\b(insert into|update |delete from|for update|for no key update|for share|for key share)\b/i,
            );
            expect(comparisonQueries).not.toMatch(
                /\b(from|join) "(email|opinion|vote|comparison_response|conversation_email_update|conversation_email_update_recipient|conversation_email_update_test_attempt|conversation_email_update_delivery|conversation_email_update_user_\w+)"/i,
            );
            expect(result.metadata).toEqual({
                senderName: "River District",
                replyToName: "Alex",
                replyToEmail: "contact@example.com",
                branding: {
                    name: "River District",
                    scopeKind: "project",
                    projectUrl: "https://agora.example.com/project/river/",
                    palette: "blue",
                    bannerImageUrl: "https://images.example.com/river.png",
                },
                language: "en",
                unsubscribeScope: "project",
                sendingEnabled: true,
            });
            expect(result.previews.ownerCopy.subject).toBe(
                "[Admin Copy] Our next steps",
            );
            expect(result.previews.test.subject).toBe("[TEST] Our next steps");
            expect(result.previews.participant.subject).toBe(draft.subject);
            for (const preview of Object.values(result.previews)) {
                expect(preview.text).toContain(
                    "A shared future: https://agora.example.com/project/river/conversation/convo001/",
                );
                expect(preview.html).toContain(
                    "https://images.example.com/river.png",
                );
                expect(preview.html).toContain("Content-Security-Policy");
                expect(preview.html).not.toMatch(/href=|<script|<form/);
                expect(preview.text).not.toMatch(
                    /owner@example.com|participant@example.com/,
                );
            }
            expect(result.previews.participant.text).toContain(
                "Manage preferences",
            );
            expect(result.previews.ownerCopy.text).toContain(
                "Report this update",
            );
            expect(result.previews.ownerCopy.text).not.toMatch(
                /Unsubscribe|Manage preferences|You opted in/,
            );
            expect(result.previews.test.text).not.toMatch(
                /Unsubscribe|Manage preferences|Report this update/,
            );
        });

        it("only limits the participant simulation and localizes the admin copy", async () => {
            await addConversation();
            const result = await compare({
                ...draft,
                selection: {
                    ...draft.selection,
                    conversationSlugIds: ["convo001", "convo002"],
                },
                participantConversationSlugIds: ["convo002"],
                language: "fr",
            });
            expect(result.metadata.language).toBe("fr");
            expect(result.previews.ownerCopy.subject).toBe(
                "[Copie admin] Our next steps",
            );
            expect(result.previews.ownerCopy.text).not.toMatch(
                /Se d\u00e9sabonner|G\u00e9rer les pr\u00e9f\u00e9rences/,
            );
            expect(result.previews.participant.text).toContain("convo002/");
            expect(result.previews.participant.text).not.toContain("convo001/");
            for (const preview of [
                result.previews.ownerCopy,
                result.previews.test,
            ]) {
                expect(preview.text).toContain("convo001/");
                expect(preview.text).toContain("convo002/");
            }
        });

        it("rejects foreign and authorized-but-unselected participant conversations", async () => {
            await addConversation();
            for (const slug of ["foreign1", "convo002"]) {
                expect(
                    await service.compareDev({
                        userId: owner,
                        request: {
                            ...comparison,
                            participantConversationSlugIds: [slug],
                        },
                    }),
                ).toEqual({
                    success: false,
                    reason: "conversation_not_in_scope",
                });
            }
            expect(
                await service.compareDev({
                    userId: owner,
                    request: {
                        ...comparison,
                        selection: {
                            ...draft.selection,
                            conversationSlugIds: ["foreign1"],
                        },
                    },
                }),
            ).toEqual({ success: false, reason: "conversation_not_in_scope" });
        });

        it("uses selected override scope even when another project conversation is disabled", async () => {
            await addConversation();
            await db
                .update(projectTable)
                .set({ conversationEmailUpdateDefaultEnabled: false });
            await db
                .update(conversationTable)
                .set({ conversationEmailUpdateEnabledOverride: true })
                .where(eq(conversationTable.slugId, "convo002"));
            const result = await compare({
                ...comparison,
                selection: {
                    ...draft.selection,
                    conversationSlugIds: ["convo002"],
                },
            });
            expect(result.metadata.unsubscribeScope).toBe("project");
        });

        it("allows global-off rendering without a verified test address or eligible audience", async () => {
            await db.update(emailTable).set({ isDeleted: true });
            await db
                .update(conversationEmailUpdateUserProjectPreferenceTable)
                .set({ enabled: false });
            const disabled = createConversationEmailUpdateService({
                db,
                ...options,
                sendingEnabled: false,
            });
            const preview = () =>
                disabled.compareDev({ userId: owner, request: comparison });
            expect(await preview()).toMatchObject({
                success: true,
                metadata: { sendingEnabled: false },
            });
            expect(
                await disabled.prepareDraft({ userId: owner, request: draft }),
            ).toEqual({
                success: false,
                error: { reason: "sending_disabled" },
            });
            await db
                .update(conversationTable)
                .set({ conversationEmailUpdateEnabledOverride: false });
            expect(await preview()).toEqual({
                success: false,
                reason: "configuration_disabled",
            });
        });

        it.each(["role", "membership", "user", "restriction", "project"])(
            "returns scope_not_found for inactive %s authorization",
            async (kind) => {
                if (kind === "role")
                    await db
                        .update(organizationMembershipTable)
                        .set({ role: "moderator" });
                if (kind === "membership")
                    await db
                        .update(organizationMembershipTable)
                        .set({ deletedAt: new Date() });
                if (kind === "user")
                    await db
                        .update(userTable)
                        .set({ isDeleted: true })
                        .where(eq(userTable.id, owner));
                if (kind === "restriction")
                    await db
                        .update(userTable)
                        .set({
                            authRestrictedAt: new Date(),
                            authRestrictionReason: "test restriction",
                        })
                        .where(eq(userTable.id, owner));
                if (kind === "project")
                    await db
                        .update(projectTable)
                        .set({ deletedAt: new Date() });
                expect(
                    await service.compareDev({
                        userId: owner,
                        request: comparison,
                    }),
                ).toEqual({ success: false, reason: "scope_not_found" });
            },
        );

        it("does not disclose inaccessible or missing scopes", async () => {
            expect(
                await service.compareDev({
                    userId: participant,
                    request: comparison,
                }),
            ).toEqual({ success: false, reason: "scope_not_found" });
            expect(
                await service.compareDev({
                    userId: owner,
                    request: {
                        ...comparison,
                        selection: {
                            ...draft.selection,
                            projectSlug: "missing",
                        },
                    },
                }),
            ).toEqual({ success: false, reason: "scope_not_found" });
        });

        it("requires the real participant contact email", async () => {
            await db.update(projectContactTable).set({
                email: null,
                websiteUrl: "https://council.example.com",
            });
            expect(
                await service.compareDev({
                    userId: owner,
                    request: comparison,
                }),
            ).toEqual({
                success: false,
                reason: "missing_participant_contact_email",
            });
        });

        it.each([{ subject: "\nOur next steps" }, { bodyHtml: "<p><br></p>" }])(
            "rejects invalid content %j before database access",
            async (invalid) => {
                const actor = await getConversationEmailUpdateActor({
                    db,
                    userId: owner,
                });
                const core = createCoreService({ db, ...options });
                queries.length = 0;
                expect(
                    await core.compareDev({
                        ...actor,
                        request: { ...comparison, ...invalid },
                    }),
                ).toEqual({
                    success: false,
                    reason: "content_invalid",
                });
                expect(queries).toEqual([]);
            },
        );

        it.each(["organization", "personal"])(
            "uses project branding and preserves standalone URLs for legacy %s selections",
            async (kind) => {
                await db.update(projectTable).set({
                    autoProvisionedForOrganizationId: 1,
                    directoryVisibility: "unlisted",
                });
                await db.update(organizationTable).set({
                    imagePath: "council.png",
                    ...(kind === "personal"
                        ? {
                              autoProvisionedForUserId: owner,
                              directoryVisibility: "unlisted" as const,
                          }
                        : {}),
                });
                const result = await compare({
                    ...comparison,
                    selection: {
                        kind: "no_project",
                        conversationSlugId: "convo001",
                    },
                });
                expect(result.metadata.senderName).toBe("River District");
                expect(result.metadata.branding.imageUrl).toBeUndefined();
                expect(result.metadata.branding.bannerImageUrl).toBe(
                    "https://images.example.com/river.png",
                );
                expect(result.metadata.unsubscribeScope).toBe("project");
                expect(result.previews.participant.text).toContain(
                    "https://agora.example.com/conversation/convo001/",
                );
                expect(result.previews.participant.text).not.toContain(
                    "/project/",
                );
            },
        );
    });

    it("retains the participation cutoff for legacy deliveries", async () => {
        await prepare();
        const [update] = await db.select().from(conversationEmailUpdateTable);
        const unselected = await addConversation();
        await db.insert(opinionTable).values([
            {
                slugId: "outside1",
                authorId: participant,
                conversationId: unselected.id,
                currentContentId: 1,
                createdAt: past,
            },
            {
                slugId: "toolate1",
                authorId: owner,
                conversationId: 1,
                currentContentId: 1,
                createdAt: new Date("2026-01-03T00:00:00Z"),
            },
        ]);
        expect(
            await buildConversationEmailParticipationQuery({
                db,
                scope: { kind: "update", updateId: update.id },
                cutoffAt: new Date("2026-01-02T00:00:00Z"),
            }),
        ).toEqual([{ conversationId: 1, userId: participant }]);
    });

    it("counts a subscriber without contributions and excludes an actively suppressed address", async () => {
        await db
            .update(opinionTable)
            .set({ currentContentId: null, deletedAt: new Date() })
            .where(eq(opinionTable.authorId, participant));
        const estimate = async () => {
            const workspace = await service.getWorkspace({
                userId: owner,
                request: { context: { kind: "global" } },
            });
            if (!workspace.success) throw new Error(workspace.reason);
            return workspace.scopes[0].conversations[0]
                .estimatedEligibleRecipientCount;
        };
        expect(await estimate()).toBe(1);

        await db.insert(conversationEmailUpdateEmailSuppressionTable).values({
            canonicalEmail: "participant@example.com",
            reason: "permanent_bounce",
            sourceSnsTopicArn: "fixture-topic",
            sourceSnsMessageId: "fixture-event",
            sourceSesMessageId: "fixture-message",
            sourceEventOccurredAt: past,
        });
        expect(await estimate()).toBe(0);
    });

    it("uses project preferences and the project title for a new send from a legacy activity selection", async () => {
        await db.update(projectTable).set({
            autoProvisionedForOrganizationId: 1,
            directoryVisibility: "unlisted",
            conversationEmailUpdateDefaultEnabled: false,
        });
        await db
            .update(conversationTable)
            .set({ conversationEmailUpdateEnabledOverride: true });
        await db
            .update(projectContactTable)
            .set({ firstName: "", organizationId: 1 });
        const review = await prepare({
            ...draft,
            selection: { kind: "no_project", conversationSlugId: "convo001" },
        });
        expect(review).toMatchObject({
            senderName: "River District",
            replyToName: "River District",
            unsubscribeScope: "project",
            estimatedEligibleRecipientCount: 1,
        });
        const request = await acceptedTest(review.updateId);
        expect(await service.send({ userId: owner, request })).toMatchObject({
            success: true,
            record: {
                unsubscribeScope: "project",
                scope: { title: "River District" },
            },
        });
        expect(
            await db.select().from(conversationEmailUpdateDeliveryTable),
        ).toMatchObject([{ participantPreferenceScope: "project" }]);
    });

    it("defaults the review to English and snapshots it without a test, delivery, active links or tokens", async () => {
        await db.insert(userDisplayLanguageTable).values({
            userId: participant,
            languageCode: "fr",
        });
        const review = await prepare();
        expect(review).toMatchObject({
            language: "en",
            preview: { subject: draft.subject },
            senderName: "River District",
            replyToName: "Alex",
            replyToEmail: "contact@example.com",
            testDestinationEmail: "owner@example.com",
            estimatedEligibleRecipientCount: 1,
            requiredOwnerCopyCount: 1,
            unsubscribeScope: "project",
            branding: {
                bannerImageUrl: "https://images.example.com/river.png",
            },
        });
        expect(
            parseHTML(review.preview.html).document.documentElement.lang,
        ).toBe("en");
        expect(review.preview.text).toContain("Unsubscribe");
        expect(review.preview.html).toContain("Content-Security-Policy");
        expect(review.preview.html).not.toMatch(
            /href=|preview\.invalid|<script/,
        );
        expect(review.preview.text).not.toContain("preview.invalid");
        expect(
            await db.select().from(conversationEmailUpdateTestAttemptTable),
        ).toHaveLength(0);
        expect(
            await db.select().from(conversationEmailUpdateDeliveryTable),
        ).toHaveLength(0);
        const [update] = await db.select().from(conversationEmailUpdateTable);
        expect(update).toMatchObject({
            reviewTestEmailCredentialId: 1,
            reviewTestEmailSnapshot: review.testDestinationEmail,
        });
        expect(review).not.toHaveProperty("reviewTestEmailCredentialId");
        expect(update.reviewExpiresAt?.getTime()).toBe(
            update.createdAt.getTime() + 86_400_000,
        );
        const [snapshot] = await db
            .select()
            .from(conversationEmailUpdateConversationTable);
        expect(snapshot.conversationUrlSnapshot).toBe(
            "https://agora.example.com/project/river/conversation/convo001/",
        );
    });

    it("uses the sender's saved language without invalidating a review after a language change", async () => {
        await db.insert(userDisplayLanguageTable).values([
            { userId: owner, languageCode: "fr" },
            { userId: participant, languageCode: "ja" },
        ]);
        const review = await prepare();
        expect(review.language).toBe("fr");
        expect(review.preview.subject).toBe(draft.subject);
        expect(review.preview.text).toContain("Se désabonner");
        expect(
            parseHTML(review.preview.html).document.documentElement.lang,
        ).toBe("fr");
        const before = await db.select().from(conversationEmailUpdateTable);

        await db
            .update(userDisplayLanguageTable)
            .set({ languageCode: "ar" })
            .where(eq(userDisplayLanguageTable.userId, owner));
        const request = await acceptedTest(review.updateId);
        expect(await db.select().from(conversationEmailUpdateTable)).toEqual(
            before,
        );

        const refreshed = await prepare();
        expect(refreshed.updateId).not.toBe(review.updateId);
        expect(refreshed.language).toBe("ar");
        const { document } = parseHTML(refreshed.preview.html);
        expect(document.documentElement.lang).toBe("ar");
        expect(document.documentElement.dir).toBe("rtl");
        expect(refreshed.preview.text).toContain(
            "Thank you for participating.",
        );
        expect(await service.send({ userId: owner, request })).toMatchObject({
            success: true,
        });
    });

    it("creates an immutable test and coalesces simultaneous request retries", async () => {
        const review = await prepare();
        const before = await db.select().from(conversationEmailUpdateTable);
        const request = { updateId: review.updateId, requestId: randomUUID() };
        const results = await Promise.all([
            service.sendTest({ userId: owner, request }),
            service.sendTest({ userId: owner, request }),
        ]);
        expect(results[0]).toEqual(results[1]);
        expect(results[0]).toMatchObject({
            success: true,
            testAttemptId: request.requestId,
        });
        expect(
            await db.select().from(conversationEmailUpdateTestAttemptTable),
        ).toMatchObject([
            {
                destinationEmailCredentialId: 1,
                destinationEmailSnapshot: review.testDestinationEmail,
                status: "pending",
            },
        ]);
        expect(await db.select().from(conversationEmailUpdateTable)).toEqual(
            before,
        );
    });

    it("reprepares identical content as a new review requiring its own test", async () => {
        const request = await acceptedTest();
        const second = await prepare();
        expect(second.updateId).not.toBe(request.updateId);
        expect(
            await service.send({
                userId: owner,
                request: { ...request, updateId: second.updateId },
            }),
        ).toEqual({ success: false, reason: "test_not_found" });
        expect(
            await service.sendTest({
                userId: owner,
                request: {
                    updateId: second.updateId,
                    requestId: request.testAttemptId,
                },
            }),
        ).toEqual({ success: false, error: { reason: "request_id_conflict" } });
    });

    it("does not let another user test, send, cancel, poll or preview a review", async () => {
        const request = await acceptedTest();
        expect(
            await service.sendTest({
                userId: participant,
                request: {
                    updateId: request.updateId,
                    requestId: randomUUID(),
                },
            }),
        ).toEqual({ success: false, error: { reason: "review_not_found" } });
        expect(await service.send({ userId: participant, request })).toEqual({
            success: false,
            reason: "review_not_found",
        });
        expect(
            await service.cancelDraft({ userId: participant, request }),
        ).toEqual({ success: false, reason: "review_not_found" });
        expect(
            await service.getTestStatus({ userId: participant, request }),
        ).toEqual({ success: false, reason: "test_not_found" });
        expect(
            await service.previewHistory({
                userId: participant,
                request: { updateId: request.updateId, language: "en" },
            }),
        ).toEqual({ success: false, reason: "update_not_found" });
    });

    async function expectClosedReview({
        request,
        reason,
    }: {
        request: Awaited<ReturnType<typeof acceptedTest>>;
        reason: "review_cancelled" | "review_expired";
    }) {
        expect(await service.send({ userId: owner, request })).toEqual({
            success: false,
            reason,
        });
        for (const requestId of [request.testAttemptId, randomUUID()]) {
            expect(
                await service.sendTest({
                    userId: owner,
                    request: { updateId: request.updateId, requestId },
                }),
            ).toEqual({ success: false, error: { reason } });
        }
        expect(
            await db.select().from(conversationEmailUpdateTestAttemptTable),
        ).toHaveLength(1);
    }

    it("allows sender cancellation after capability revocation, idempotently", async () => {
        const request = await acceptedTest();
        await db.update(organizationMembershipTable).set({ role: "moderator" });
        expect(await service.cancelDraft({ userId: owner, request })).toEqual({
            success: true,
        });
        const [cancelled] = await db
            .select()
            .from(conversationEmailUpdateTable);
        expect(await service.cancelDraft({ userId: owner, request })).toEqual({
            success: true,
        });
        expect(await db.select().from(conversationEmailUpdateTable)).toEqual([
            cancelled,
        ]);
        await expectClosedReview({ request, reason: "review_cancelled" });
        expect(await service.getTestStatus({ userId: owner, request })).toEqual(
            { success: false, reason: "review_cancelled" },
        );
    });

    it("does not queue a test after the author's membership has been demoted", async () => {
        const review = await prepare();
        const actor = await getConversationEmailUpdateActor({
            db,
            userId: owner,
        });
        const ownedReviewId = await getOwnedEmailUpdateReviewId({
            db,
            userId: owner,
            updateId: review.updateId,
        });
        await db.update(organizationMembershipTable).set({ role: "moderator" });
        const core = createCoreService({ db, ...options });
        expect(
            await core.sendTest({
                ...actor,
                ownedReviewId,
                request: { updateId: review.updateId, requestId: randomUUID() },
            }),
        ).toMatchObject({
            success: false,
            error: { reason: "review_required" },
        });
    });

    it("does not bind new reviews to a grant or lock it during acceptance", async () => {
        await db.insert(premiumFeatureEntitlementTable).values({
            organizationId: 1,
            feature: "conversation_email_update",
            startsAt: past,
        });
        const review = await prepare();
        const [update] = await db.select().from(conversationEmailUpdateTable);
        expect(update.authorizingPremiumFeatureId).toBeNull();
        const request = await acceptedTest(review.updateId);
        await db.transaction(async (tx) => {
            await tx
                .select({ id: premiumFeatureEntitlementTable.id })
                .from(premiumFeatureEntitlementTable)
                .where(eq(premiumFeatureEntitlementTable.id, 1))
                .for("update");
            expect(
                await service.send({ userId: owner, request }),
            ).toMatchObject({ success: true });
        });
    });

    it("rejects expired reviews and old template versions", async () => {
        const request = await acceptedTest();
        await db.update(conversationEmailUpdateTable).set({
            createdAt: past,
            reviewExpiresAt: new Date(past.getTime() + 86_400_000),
        });
        await expectClosedReview({ request, reason: "review_expired" });
        await db
            .update(conversationEmailUpdateTable)
            .set({ templateVersion: "old-template" });
        expect(await service.send({ userId: owner, request })).toEqual({
            success: false,
            reason: "review_required",
        });
    });

    it.each([
        [
            "contact",
            () =>
                db
                    .update(projectContactTable)
                    .set({ email: "changed@example.com" }),
        ],
        [
            "configuration",
            () =>
                db
                    .update(conversationTable)
                    .set({ conversationEmailUpdateEnabledOverride: false }),
        ],
        [
            "branding",
            () => db.update(projectContentTable).set({ bannerPath: "new.png" }),
        ],
        [
            "conversation",
            () =>
                db
                    .update(conversationContentTable)
                    .set({ title: "A different title" }),
        ],
        [
            "role",
            () =>
                db
                    .update(organizationMembershipTable)
                    .set({ role: "moderator" }),
        ],
        [
            "url",
            () =>
                db
                    .update(conversationEmailUpdateConversationTable)
                    .set({ conversationUrlSnapshot: null }),
        ],
        [
            "stored branding",
            () =>
                db.update(conversationEmailUpdateTable).set({
                    brandingSnapshot: {
                        name: "River District",
                        palette: "blue",
                        imageUrl: "not a URL",
                    },
                }),
        ],
        [
            "preference scope",
            () =>
                db.update(conversationEmailUpdateTable).set({
                    participantPreferenceScopeSnapshot: "conversation",
                }),
        ],
    ] as const)("requires a new review when %s changes", async (_, change) => {
        const request = await acceptedTest();
        await change();
        expect(await service.send({ userId: owner, request })).toEqual({
            success: false,
            reason: "review_required",
        });
        expect(await sendTest(request.updateId)).toEqual({
            success: false,
            error: { reason: "review_required" },
        });
    });

    it("serializes concurrent cancellation and final acceptance", async () => {
        const request = await acceptedTest();
        const [sent, cancelled] = await Promise.all([
            service.send({ userId: owner, request }),
            service.cancelDraft({ userId: owner, request }),
        ]);
        expect(Number(sent.success) + Number(cancelled.success)).toBe(1);
        const [update] = await db.select().from(conversationEmailUpdateTable);
        const deliveries = await db
            .select()
            .from(conversationEmailUpdateDeliveryTable);
        if (sent.success) {
            expect(cancelled).toEqual({
                success: false,
                reason: "delivery_already_accepted",
            });
            expect(update.cancelledAt).toBeNull();
            expect(deliveries).toHaveLength(1);
        } else {
            expect(sent).toEqual({
                success: false,
                reason: "review_cancelled",
            });
            expect(update.cancelledAt).not.toBeNull();
            expect(deliveries).toHaveLength(0);
        }
    });

    const legacyReviewFields = {
        reviewExpiresAt: null,
        templateVersion: null,
        participantPreferenceScopeSnapshot: null,
        brandingSnapshot: null,
        reviewTestEmailCredentialId: null,
        reviewTestEmailSnapshot: null,
    };

    it("replays final acceptance by update ID and previews stored history after context drift", async () => {
        const review = await prepare();
        const request = await acceptedTest(review.updateId);
        expect(await service.send({ userId: owner, request })).toMatchObject({
            success: true,
        });
        const [project] = await db
            .select({ projectSlugId: projectTable.slugId })
            .from(projectTable)
            .where(eq(projectTable.slug, "river"));
        const projectHistory = {
            db,
            userId: owner,
            ...project,
            conversationSlugId: "convo001",
        };
        const history = await readManagementEmailHistory({
            ...projectHistory,
            selection: { kind: "list", limit: 10 },
        });
        if (!history.success || !("items" in history) || !history.items[0])
            throw new Error("Missing sent update");
        const selection = {
            kind: "sent",
            updateSlugId: history.items[0].updateSlugId,
        } as const;
        expect(selection.updateSlugId).toMatch(/^[A-Za-z0-9_-]{22}$/);
        expect(
            await readManagementEmailHistory({
                ...projectHistory,
                selection: { kind: "legacy-sent", updateId: review.updateId },
            }),
        ).toMatchObject({
            success: true,
            updateSlugId: selection.updateSlugId,
        });
        expect(
            await readManagementEmailHistory({ ...projectHistory, selection }),
        ).toMatchObject({
            success: true,
            record: { updateId: review.updateId },
        });
        expect(
            await readManagementEmailHistory({
                ...projectHistory,
                selection,
                conversationSlugId: "not-here",
            }),
        ).toMatchObject({ success: false });
        expect(
            await readManagementEmailHistory({
                ...projectHistory,
                selection,
                userId: participant,
            }),
        ).toMatchObject({ success: false });
        await db.update(projectTable).set({
            title: "Changed project",
            conversationEmailUpdateDefaultEnabled: false,
        });
        await db.update(projectContentTable).set({ bannerPath: "changed.png" });
        expect(
            await service.send({
                userId: owner,
                request: { ...request, testAttemptId: randomUUID() },
            }),
        ).toMatchObject({ success: true });
        expect(
            await db.select().from(conversationEmailUpdateDeliveryTable),
        ).toHaveLength(1);
        const preview = await service.previewHistory({
            userId: owner,
            request: { updateId: review.updateId, language: "en" },
        });
        expect(preview).toEqual({
            success: true,
            reconstructed: false,
            preview: review.preview,
        });
        const translated = await service.previewHistory({
            userId: owner,
            request: { updateId: review.updateId, language: "fr" },
        });
        expect(translated).toMatchObject({
            success: true,
            reconstructed: false,
            preview: { subject: draft.subject },
        });
        await db.update(conversationEmailUpdateTable).set(legacyReviewFields);
        expect(
            await service.previewHistory({
                userId: owner,
                request: { updateId: review.updateId, language: "en" },
            }),
        ).toMatchObject({ success: true, reconstructed: true });
    });

    it.each([
        {
            scopeKind: "listed_project",
            unsubscribeScope: "project",
            title: "Former title",
        },
        {
            scopeKind: "listed_project",
            unsubscribeScope: "conversation",
            title: "Former title",
        },
        {
            scopeKind: "no_project",
            unsubscribeScope: "conversation",
            title: "No Project",
        },
    ] as const)(
        "returns stored titles and $unsubscribeScope unsubscribe scope for $scopeKind history",
        async ({ scopeKind, unsubscribeScope, title }) => {
            const request = await acceptedTest();
            const { updateId } = request;
            expect(
                await service.send({ userId: owner, request }),
            ).toMatchObject({ success: true });
            await db.update(conversationEmailUpdateTable).set({
                ...legacyReviewFields,
                scopeKind,
                projectTitleSnapshot: title,
            });
            await db.update(conversationEmailUpdateDeliveryTable).set({
                participantPreferenceScope: unsubscribeScope,
                status: "completed",
                materializedAt: new Date(),
                completedAt: new Date(),
            });
            await db
                .update(conversationContentTable)
                .set({ title: "Renamed discussion" });
            await db.update(projectTable).set({
                conversationEmailUpdateDefaultEnabled:
                    unsubscribeScope !== "project",
            });
            const detail =
                Dto.conversationEmailUpdateHistoryDetailResponse.parse(
                    await service.getHistoryDetail({
                        userId: owner,
                        request: { updateId },
                    }),
                );
            expect(detail).toMatchObject({
                success: true,
                record: {
                    updateId,
                    unsubscribeScope,
                    scope: {
                        kind:
                            scopeKind === "listed_project"
                                ? "project"
                                : "no_project",
                        title,
                    },
                    bodyHtml: draft.bodyHtml,
                    conversations: [{ title: "A shared future" }],
                },
            });
            if (!detail.success) throw new Error(detail.reason);
            const history =
                Dto.conversationEmailUpdateHistoryListResponse.parse(
                    await service.listHistory({
                        userId: owner,
                        request: { context: { kind: "global" }, limit: 25 },
                    }),
                );
            expect(history).toMatchObject({
                success: true,
                items: [detail.record],
            });
        },
    );

    it("keeps legacy pending rows readable but unable to authorize a new final send", async () => {
        const request = await acceptedTest();
        await db.update(conversationEmailUpdateTable).set(legacyReviewFields);
        expect(
            await service.getTestStatus({ userId: owner, request }),
        ).toMatchObject({
            success: true,
            status: { state: "provider_accepted" },
        });
        expect(await service.send({ userId: owner, request })).toEqual({
            success: false,
            reason: "review_required",
        });
        expect(await sendTest(request.updateId)).toEqual({
            success: false,
            error: { reason: "review_required" },
        });
    });

    it("bounds snapshot creation even after cancellation", async () => {
        const review = await prepare();
        for (let index = 1; index < 10; index++) await prepare();
        expect(
            await service.cancelDraft({
                userId: owner,
                request: { updateId: review.updateId },
            }),
        ).toEqual({ success: true });
        expect(
            await service.prepareDraft({ userId: owner, request: draft }),
        ).toMatchObject({
            success: false,
            error: { reason: "review_rate_limited" },
        });
        expect(
            await db.select().from(conversationEmailUpdateTable),
        ).toHaveLength(10);
    });

    it.each(["prepare", "test", "final"] as const)(
        "lock audit: %s does not deadlock with a new unsubscribe preference",
        async (operation) => {
            const request = await acceptedTest();
            // Generated fixtures omit FKs; restore the production preference checks here.
            await db.execute(sql`
                ALTER TABLE ${conversationEmailUpdateUserProjectPreferenceTable}
                    ADD CONSTRAINT review_preference_project_fk FOREIGN KEY (project_id)
                        REFERENCES ${projectTable} (id),
                    ADD CONSTRAINT review_preference_user_fk FOREIGN KEY (user_id)
                        REFERENCES ${userTable} (id)
            `);
            await db.transaction(async (tx) => {
                await tx
                    .select({ id: userTable.id })
                    .from(userTable)
                    .where(eq(userTable.id, owner))
                    .for("update");
                const pending =
                    operation === "prepare"
                        ? service.prepareDraft({
                              userId: owner,
                              request: draft,
                          })
                        : operation === "test"
                          ? sendTest(request.updateId)
                          : service.send({ userId: owner, request });
                expect(await pending).toMatchObject({ success: true });
                await tx
                    .insert(conversationEmailUpdateUserProjectPreferenceTable)
                    .values({
                        userId: owner,
                        projectId: 1,
                        enabled: false,
                        choiceAt: new Date(),
                        choiceSource: "unsubscribe",
                    });
            });
        },
    );

    it.each(["update", "no key update"] as const)(
        "lock audit: review project locks still serialize against %s locks",
        async (lockMode) => {
            await db.transaction(async (tx) => {
                expect(
                    await lockConversationEmailUpdateProject({
                        db: tx,
                        projectId: 1,
                        lockMode: "no key update",
                    }),
                ).toBe(true);
                await expect(
                    db.transaction(async (other) => {
                        await other.execute(
                            sql`SET LOCAL lock_timeout = '100ms'`,
                        );
                        return await lockConversationEmailUpdateProject({
                            db: other,
                            projectId: 1,
                            lockMode,
                        });
                    }),
                ).rejects.toMatchObject({ cause: { code: "55P03" } });
            });
        },
    );

    it("keeps a historical review bound to its original owner when both owners qualify", async () => {
        await db.insert(organizationTable).values({
            slug: "district",
            displayName: "District",
            defaultLanguageCode: "en",
            directoryVisibility: "listed",
            isFullImagePath: false,
        });
        await db
            .insert(projectOrganizationOwnershipTable)
            .values({ projectId: 1, organizationId: 2 });
        await db
            .insert(organizationMembershipTable)
            .values({ organizationId: 2, userId: owner, role: "admin" });
        const review = await prepare();
        // Only the second owner had a grant when this review was prepared.
        await db.insert(premiumFeatureEntitlementTable).values({
            organizationId: 2,
            feature: "conversation_email_update",
            startsAt: past,
            revokedAt: new Date(),
        });
        await db.update(conversationEmailUpdateTable).set({
            authorizingOrganizationId: 2,
            authorizingPremiumFeatureId: 1,
        });
        const request = await acceptedTest(review.updateId);
        const membership = eq(organizationMembershipTable.organizationId, 2);
        await db
            .update(organizationMembershipTable)
            .set({ role: "moderator" })
            .where(membership);
        expect(await service.send({ userId: owner, request })).toEqual({
            success: false,
            reason: "review_required",
        });
        await db
            .update(organizationMembershipTable)
            .set({ role: "admin" })
            .where(membership);
        expect(await service.send({ userId: owner, request })).toMatchObject({
            success: true,
        });
    });

    it.each(["address", "credential"] as const)(
        "frozen destination: refuses the first test after the primary %s changes",
        async (changed) => {
            const review = await prepare();
            const before = await db.select().from(conversationEmailUpdateTable);
            if (changed === "address") {
                await db
                    .update(emailTable)
                    .set({ email: "new-owner@example.com" })
                    .where(eq(emailTable.userId, owner));
            } else {
                await db
                    .update(emailTable)
                    .set({ isDeleted: true })
                    .where(eq(emailTable.userId, owner));
                await db.insert(emailTable).values({
                    userId: owner,
                    email: "owner@example.com",
                    type: "primary",
                });
            }
            expect(await sendTest(review.updateId)).toEqual({
                success: false,
                error: { reason: "review_required" },
            });
            expect(
                await db.select().from(conversationEmailUpdateTestAttemptTable),
            ).toHaveLength(0);
            expect(
                await db.select().from(conversationEmailUpdateDeliveryTable),
            ).toHaveLength(0);
            expect(
                await db.select().from(conversationEmailUpdateTable),
            ).toEqual(before);
            const refreshed = await prepare();
            expect(refreshed.testDestinationEmail).toBe(
                changed === "address"
                    ? "new-owner@example.com"
                    : "owner@example.com",
            );
            await acceptedTest(refreshed.updateId);
        },
    );

    it.each(["pending", "provider_accepted"] as const)(
        "frozen destination: replays a %s test request after a primary change without requeueing",
        async (status) => {
            const review = await prepare();
            const request = {
                updateId: review.updateId,
                requestId: randomUUID(),
            };
            const first = await service.sendTest({ userId: owner, request });
            expect(first).toMatchObject({ success: true });
            if (status === "provider_accepted")
                await markAccepted(request.requestId);
            const attempts = await db
                .select()
                .from(conversationEmailUpdateTestAttemptTable);
            await db
                .update(emailTable)
                .set({ email: "new-owner@example.com" })
                .where(eq(emailTable.userId, owner));
            expect(await service.sendTest({ userId: owner, request })).toEqual(
                first,
            );
            expect(
                await service.getTestStatus({
                    userId: owner,
                    request: { testAttemptId: request.requestId },
                }),
            ).toMatchObject({ success: true, status: { state: status } });
            expect(await sendTest(request.updateId)).toEqual({
                success: false,
                error: { reason: "review_required" },
            });
            expect(
                await db.select().from(conversationEmailUpdateTestAttemptTable),
            ).toEqual(attempts);
        },
    );

    it("rejects incomplete or detached review metadata in PostgreSQL", async () => {
        await prepare();
        for (const fields of [
            { templateVersion: null },
            { reviewTestEmailCredentialId: null },
            { reviewTestEmailSnapshot: null },
            {
                reviewTestEmailCredentialId: null,
                reviewTestEmailSnapshot: null,
            },
            {
                reviewExpiresAt: null,
                templateVersion: null,
                brandingSnapshot: null,
                participantPreferenceScopeSnapshot: null,
            },
        ]) {
            await expect(
                db.update(conversationEmailUpdateTable).set(fields),
                JSON.stringify(fields),
            ).rejects.toMatchObject({
                cause: {
                    code: "23514",
                    constraint_name:
                        "conversation_email_update_review_fields_check",
                },
            });
        }
    });

    it("rejects noncanonical destination snapshots in PostgreSQL", async () => {
        await prepare();
        for (const reviewTestEmailSnapshot of [
            "Owner@example.com",
            " owner@example.com",
            "owner@example.com ",
            "",
            "   ",
        ]) {
            await expect(
                db
                    .update(conversationEmailUpdateTable)
                    .set({ reviewTestEmailSnapshot }),
                JSON.stringify(reviewTestEmailSnapshot),
            ).rejects.toMatchObject({
                cause: {
                    code: "23514",
                    constraint_name:
                        "conversation_email_update_review_test_email_canonical_check",
                },
            });
        }
    });

    it("frozen destination: the canonical schema binds the credential to the review creator", () => {
        const key = getTableConfig(
            conversationEmailUpdateTable,
        ).foreignKeys.find(
            (key) =>
                key.getName() ===
                "email_update_review_test_destination_owner_fk",
        );
        expect(key?.reference().columns.map((column) => column.name)).toEqual([
            "created_by_user_id",
            "review_test_email_credential_id",
        ]);
        expect(
            key?.reference().foreignColumns.map((column) => column.name),
        ).toEqual(["user_id", "id"]);
        expect(key?.reference().foreignTable).toBe(emailTable);
    });

    it("requires a fresh review and accepted test after the primary email changes", async () => {
        const request = await acceptedTest();
        await db
            .update(emailTable)
            .set({ email: "new-owner@example.com" })
            .where(eq(emailTable.userId, owner));
        expect(await service.send({ userId: owner, request })).toEqual({
            success: false,
            reason: "test_not_accepted",
        });
        expect(
            await db.select().from(conversationEmailUpdateDeliveryTable),
        ).toHaveLength(0);
        const retested = await acceptedTest();
        expect(
            await service.send({ userId: owner, request: retested }),
        ).toMatchObject({ success: true });
    });

    it("rejects a different primary credential even with the same destination", async () => {
        const request = await acceptedTest();
        await db
            .update(emailTable)
            .set({ type: "backup", email: "old-owner@example.com" })
            .where(eq(emailTable.userId, owner));
        await db.insert(emailTable).values({
            userId: owner,
            email: "owner@example.com",
            type: "primary",
        });
        expect(await service.send({ userId: owner, request })).toEqual({
            success: false,
            reason: "test_not_accepted",
        });
    });

    it("rejects deleted creators despite a previously authenticated user ID", async () => {
        const review = await prepare();
        await db
            .update(userTable)
            .set({ isDeleted: true })
            .where(eq(userTable.id, owner));
        expect(
            await service.cancelDraft({
                userId: owner,
                request: { updateId: review.updateId },
            }),
        ).toEqual({ success: false, reason: "review_not_found" });
        expect(
            await service.prepareDraft({ userId: owner, request: draft }),
        ).toMatchObject({ success: false });
        expect(await sendTest(review.updateId)).toEqual({
            success: false,
            error: { reason: "review_not_found" },
        });
    });

    it("checks history preview authorization on the primary after revocation", async () => {
        const request = await acceptedTest();
        expect(await service.send({ userId: owner, request })).toMatchObject({
            success: true,
        });
        const preview = () =>
            primaryOnlyService.previewHistory({
                userId: owner,
                request: { updateId: request.updateId, language: "en" },
            });
        expect(await preview()).toMatchObject({ success: true });
        await db.update(organizationMembershipTable).set({ role: "moderator" });
        expect(await preview()).toEqual({
            success: false,
            reason: "update_not_found",
        });
    });

    it.each([
        { bannerPath: "https://[invalid", allowed: false },
        {
            bannerPath: "https://user:password@images.example.com/banner.png",
            allowed: false,
        },
        {
            bannerPath: "https://external.example.com:8443/banner.png",
            allowed: true,
        },
        { bannerPath: "http://images.example.com/banner.png", allowed: true },
    ])(
        "applies the same banner policy to the review and stored snapshot for $bannerPath",
        async ({ bannerPath, allowed }) => {
            await db
                .update(projectContentTable)
                .set({ bannerPath, bannerIsFullPath: true });
            const review = await prepare();
            const expected = allowed ? bannerPath : undefined;
            expect(review.branding.bannerImageUrl).toBe(expected);
            const [update] = await db
                .select()
                .from(conversationEmailUpdateTable);
            expect(update.brandingSnapshot?.bannerImageUrl).toBe(expected);
        },
    );

    it("enforces the test rate limit across reviews under concurrency without charging retries", async () => {
        const first = await prepare();
        const second = await prepare();
        const requests = Array.from({ length: 11 }, (_, index) => ({
            updateId: index % 2 === 0 ? first.updateId : second.updateId,
            requestId: randomUUID(),
        }));
        const results = await Promise.all(
            requests.map((request) =>
                service.sendTest({ userId: owner, request }),
            ),
        );
        expect(results.filter((result) => result.success)).toHaveLength(10);
        expect(results.filter((result) => !result.success)).toMatchObject([
            { success: false, error: { reason: "test_rate_limited" } },
        ]);
        const accepted = results.find((result) => result.success);
        if (accepted === undefined)
            throw new Error("Expected an accepted test request");
        expect(
            await service.sendTest({
                userId: owner,
                request: {
                    updateId: accepted.updateId,
                    requestId: accepted.testAttemptId,
                },
            }),
        ).toEqual(accepted);
        expect(
            await db.select().from(conversationEmailUpdateTestAttemptTable),
        ).toHaveLength(10);
    });

    it("enforces the daily test limit independently of the hourly limit", async () => {
        const review = await prepare();
        const [update] = await db.select().from(conversationEmailUpdateTable);
        const [email] = await db
            .select()
            .from(emailTable)
            .where(eq(emailTable.userId, owner));
        await db.insert(conversationEmailUpdateTestAttemptTable).values(
            Array.from({ length: 30 }, () => ({
                updateId: update.id,
                status: "pending" as const,
                requestedByUserId: owner,
                destinationEmailCredentialId: email.id,
                destinationEmailSnapshot: email.email,
                createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
            })),
        );
        expect(await sendTest(review.updateId)).toMatchObject({
            success: false,
            error: { reason: "test_rate_limited" },
        });
    });

    it("accepts only locked IDs for test requests", () => {
        expect(
            Dto.conversationEmailUpdateSendTestRequest.safeParse(draft).success,
        ).toBe(false);
        expect(
            Dto.conversationEmailUpdateSendTestRequest.safeParse({
                updateId: randomUUID(),
                requestId: randomUUID(),
                subject: "mutated",
            }).success,
        ).toBe(false);
    });
});
