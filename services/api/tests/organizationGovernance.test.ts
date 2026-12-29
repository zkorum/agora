import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import Fastify from "fastify";
import {
    serializerCompiler,
    validatorCompiler,
} from "fastify-type-provider-zod";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { pushTestSchema } from "./pushTestSchema.js";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../src/shared-backend/schema.js";
import { createTestPostgres } from "./testPostgres.js";
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    onTestFinished,
} from "vitest";
import { waitForBlockedQueries } from "./waitForBlockedQueries.js";
import {
    getGovernanceConstraint,
    type GovernanceConstraint,
} from "../src/service/organizationIntegrity.js";
import { lockListedProjectOrganizations } from "../src/service/projectOwnership.js";
import { createManagedProject } from "../src/service/managedProjectCreation.js";
import { listProjectManagement } from "../src/service/projectManagement.js";
import { createProjectBannerEditor } from "../src/service/projectBanner.js";
import { createManagedMedia } from "../src/service/managedMedia.js";
import { fetchPublicExplorePage } from "../src/service/exploreProjectPages.js";
import { Dto } from "../src/shared/types/dto.js";
import { inboxRefreshRecipients } from "../src/service/inboxRealtime.js";
import {
    realtimeEventOutboxTable,
    emailTable,
    organizationInvitationEmailFeedbackTable,
    organizationInvitationTable,
    organizationMembershipTable,
    projectOrganizationAttributionTable,
    projectOwnershipInvitationTable,
    projectOrganizationOwnershipTable,
    userTable,
    organizationTable,
    projectTable,
    conversationTable,
    opinionTable,
    polisConversationConfigTable,
} from "../src/shared-backend/schema.js";
import { and, desc, eq, isNull, inArray, sql } from "drizzle-orm";
import { getConversationViewAccessLevelForConversation } from "../src/service/conversationAccess.js";
import {
    addUserOrganizationMapping,
    removeUserOrganizationMapping,
    retireOrganization,
} from "../src/service/administrator/organization.js";
import {
    requireOrganizationCapability,
    requireProjectCapabilityBySlug,
    requireConversationDestination,
    hasConversationCapabilityBySlug,
    requireOpinionManagement,
    getManagementAccess,
    getProjectManagementPermissions,
} from "../src/service/organizationAuthorization.js";
import {
    createOrganizationInvitation,
    listPendingOrganizationInvitations,
    expireOrganizationInvitations,
    requestOrganizationInvitationResend,
    listRecipientOrganizationInvitations,
    respondToOrganizationInvitation,
    revokeOrganizationInvitation,
} from "../src/service/organizationInvitations.js";
import { organizationRosterRoutes } from "../src/controller/organizationRoster.js";
import { listOrganizationMemberRoster } from "../src/service/organizationMemberRoster.js";
import {
    getInbox,
    markNotificationsAsRead,
} from "../src/service/notification.js";
import { hasProjectCapability } from "../src/service/projectAccess.js";
import { projectOwnershipRoutes } from "../src/controller/projectOwnership.js";
import { projectOwnershipEmailResponse } from "../src/shared/types/project-ownership.js";
import { saveSurveyConfigByAuthor } from "../src/service/survey.js";
import {
    organizationPendingInvitation,
    organizationRosterResponse as schemaRosterResponse,
} from "../src/shared/types/organization-roster.js";
import { deliverNextOrganizationInvitation } from "../src/service/organizationInvitationEmail.js";
import {
    applyNextOrganizationInvitationFeedback,
    createOrganizationInvitationFeedbackIngress,
    scrubOldOrganizationInvitationAttemptDigests,
} from "../src/service/organizationInvitationEmailFeedback.js";
import type { OrganizationInvitationSesSettings } from "../src/service/organizationInvitationEmailConfig.js";
import {
    dispatchOrganizationInvitation,
    invitationAttemptTag,
} from "../src/service/organizationInvitationSesDelivery.js";
import {
    getManagedProjectCreationOptions,
    getManagedProjectOwnerPreference,
    getProjectOwnerPreference,
    setManagedProjectOwnerPreference,
    setProjectOwnerPreference,
} from "../src/service/projectOwnerPreference.js";
import {
    listIncomingProjectOwnershipInvitations,
    listOutgoingProjectOwnershipInvitations,
    offerProjectOwnership,
    readManagedProjectOwnership,
    removeProjectOwningOrganization,
    respondToProjectOwnershipInvitation,
    reviewProjectOwnershipInvitation,
} from "../src/service/projectOwnershipInvitations.js";

function hasConstraint(constraint: GovernanceConstraint) {
    return (error: unknown) => getGovernanceConstraint(error) === constraint;
}

const invitationSesSettings = {
    ORGANIZATION_INVITATION_FRONTEND_ORIGIN: "https://ui.example.org",
    ORGANIZATION_INVITATION_SES_REGION: "eu-west-1",
    ORGANIZATION_INVITATION_SES_ACCOUNT_ID: "012345678901",
    ORGANIZATION_INVITATION_SES_FROM_ADDRESS: "invites@invites.example.org",
    ORGANIZATION_INVITATION_SES_CONFIGURATION_SET: "invitations",
    ORGANIZATION_INVITATION_SNS_TOPIC_ARN:
        "arn:aws:sns:eu-west-1:012345678901:invitations",
    ORGANIZATION_INVITATION_SUPPRESSION_KEY: "a7".repeat(32),
} satisfies OrganizationInvitationSesSettings;

it("does not map unrelated database errors to governance failures", () => {
    expect(
        getGovernanceConstraint({
            code: "23514",
            constraint_name: "unrelated",
            message: "private",
        }),
    ).toBeUndefined();
});

describe("organization roles and PostgreSQL governance integrity", () => {
    const databaseName = "governance";
    const pg = createTestPostgres(databaseName);
    let db: PostgresJsDatabase;
    const alice = randomUUID();
    const bob = randomUUID();
    const carol = randomUUID();
    const rosterOrganizationSlugId = "testOrg";

    async function latestInboxRecipients() {
        const rows = await db
            .select()
            .from(realtimeEventOutboxTable)
            .where(eq(realtimeEventOutboxTable.eventType, "inbox_changed"))
            .orderBy(desc(realtimeEventOutboxTable.id))
            .limit(1);
        return (await inboxRefreshRecipients({ db, rows })).recipients;
    }

    beforeAll(async () => {
        const { client, connection } = await pg.start({
            max: 5,
            onnotice: () => undefined,
        });
        db = drizzle({ client });
        const pool = new Pool(connection);
        try {
            await pushTestSchema(drizzlePg({ client: pool }));
        } finally {
            await pool.end();
        }
        await client.unsafe(
            await readFile(
                new URL(
                    "../database/flyway/V0148.3__inbox_realtime.sql",
                    import.meta.url,
                ),
                "utf8",
            ),
        );
        await client.unsafe(
            await readFile(
                new URL(
                    "../scripts/prepare-organization-governance.sql",
                    import.meta.url,
                ),
                "utf8",
            ),
        );
    }, 120_000);

    beforeEach(async () => {
        await db.execute(
            sql`TRUNCATE polis_conversation_config, project, organization, "user" RESTART IDENTITY CASCADE`,
        );
        await db.transaction(async (tx) => {
            await tx.insert(userTable).values([
                { id: alice, username: "alice" },
                { id: bob, username: "bob" },
                { id: carol, username: "carol" },
            ]);
            await tx.insert(organizationTable).values([
                {
                    ...organization,
                    slug: "a",
                    slugId: rosterOrganizationSlugId,
                },
                { ...organization, slug: "b" },
            ]);
            await tx.insert(organizationMembershipTable).values([
                { userId: alice, organizationId: 1, role: "admin" },
                { userId: bob, organizationId: 1, role: "manager" },
                { userId: carol, organizationId: 2, role: "admin" },
            ]);
            await tx.insert(projectTable).values([
                {
                    slug: "shared",
                    title: "Shared",
                    directoryVisibility: "listed",
                },
                { slug: "a-only", title: "A", directoryVisibility: "listed" },
            ]);
            await tx.insert(projectOrganizationOwnershipTable).values([
                { projectId: 1, organizationId: 1 },
                { projectId: 1, organizationId: 2 },
                { projectId: 2, organizationId: 1 },
            ]);
        });
    });

    afterAll(pg.stop, 120_000);

    it("rechecks the acting account before exposing the roster or granting project access", async () => {
        const scope = {
            db,
            userId: bob,
            organizationSlugId: rosterOrganizationSlugId,
        };
        const canUpdate = () =>
            hasProjectCapability({
                db,
                userId: bob,
                projectId: 1,
                capability: "project_update",
            });
        const personal = () =>
            requireConversationDestination({
                db,
                userId: bob,
                target: { kind: "no_project" },
            });
        await personal();
        expect(await canUpdate()).toBe(true);
        expect(
            (await listOrganizationMemberRoster(scope)).members,
        ).toHaveLength(2);
        await db
            .update(userTable)
            .set({
                authRestrictedAt: new Date(),
                authRestrictionReason: "test restriction",
            })
            .where(eq(userTable.id, bob));
        expect(await canUpdate()).toBe(false);
        await expect(personal()).rejects.toMatchObject({ statusCode: 403 });
        await expect(listOrganizationMemberRoster(scope)).rejects.toMatchObject(
            { statusCode: 403 },
        );
    });

    it("publishes a co-owner's banner choice on Explore and rejects stale resets", async () => {
        const [project] = await db
            .select({ projectSlugId: projectTable.slugId })
            .from(projectTable)
            .where(eq(projectTable.id, 1));
        await db.insert(schema.projectPublicSlugTable).values({
            projectId: 1,
            slug: "shared-project",
            isCurrent: true,
        });
        const images = {
            mediaOrigin: "https://api.example.org",
            baseImageServiceUrl: "https://images.example.org/",
        };
        const editor = createProjectBannerEditor({
            db,
            media: createManagedMedia({ db, settings: undefined }),
            ...images,
        });
        async function explore() {
            const page = await fetchPublicExplorePage({
                db,
                settings: { ...images, displayLanguage: "en" },
                request: { kind: "search", query: "Shared" },
            });
            return page.projects;
        }
        const original = await editor.read({ ...project, userId: alice });
        const gradient =
            original.automaticGradient === "mint" ? "rose" : "mint";
        const saved = await editor.save({
            userId: alice,
            input: {
                ...project,
                expectedRevision: original.revision,
                change: { kind: "gradient", gradient },
            },
        });
        const reset = (expectedRevision: string) =>
            editor.save({
                userId: carol,
                input: {
                    ...project,
                    expectedRevision,
                    change: { kind: "remove" },
                },
            });
        await expect(reset(original.revision)).rejects.toMatchObject({
            statusCode: 409,
        });
        expect(await explore()).toMatchObject([{ bannerGradient: gradient }]);
        await reset(saved.revision);
        expect(await explore()).toMatchObject([
            { bannerGradient: original.automaticGradient },
        ]);
    });

    const organization = {
        displayName: "Organization",
        defaultLanguageCode: "en",
        directoryVisibility: "listed",
        isFullImagePath: false,
    } satisfies Omit<typeof organizationTable.$inferInsert, "slug">;

    async function addActivity() {
        const [config] = await db
            .insert(polisConversationConfigTable)
            .values({})
            .returning({ id: polisConversationConfigTable.id });
        const [activity] = await db
            .insert(conversationTable)
            .values({
                slugId: "activity",
                projectId: 1,
                polisConfigId: config.id,
            })
            .returning({ id: conversationTable.id });
        return activity.id;
    }

    describe("project ownership invitations", () => {
        async function searchScope() {
            const [project] = await db
                .select({ projectSlugId: projectTable.slugId })
                .from(projectTable)
                .where(eq(projectTable.id, 2));
            return {
                path: "search",
                actor: alice,
                senderSlugId: rosterOrganizationSlugId,
                ...project,
            };
        }

        function issueScope() {
            return {
                db,
                userId: alice,
                projectId: 2,
                invitingOrganizationId: 1,
                targetOrganizationId: 2,
            };
        }

        async function issueOffer() {
            const result = await offerProjectOwnership({
                ...issueScope(),
                action: "invite",
            });
            if (
                result.status !== "pending" ||
                result.invitationId === undefined
            )
                throw new Error("Missing outgoing fixture invitation");
            return result.invitationId;
        }

        async function activeOrganizations() {
            const rows = await db
                .select({
                    id: projectOrganizationOwnershipTable.organizationId,
                })
                .from(projectOrganizationOwnershipTable)
                .where(
                    and(
                        eq(projectOrganizationOwnershipTable.projectId, 2),
                        isNull(projectOrganizationOwnershipTable.deletedAt),
                    ),
                );
            return rows.map(({ id }) => id).sort();
        }

        it("treats a malformed private invitation link like a missing invitation", async () => {
            for (const invitationId of ["incomplete-link", randomUUID()]) {
                const recipient = { db, userId: carol, invitationId };
                expect(
                    await reviewProjectOwnershipInvitation(recipient),
                ).toEqual({
                    status: "unavailable",
                });
                await expect(
                    respondToProjectOwnershipInvitation({
                        ...recipient,
                        decision: "accept",
                    }),
                ).rejects.toMatchObject({ statusCode: 404 });
            }
        });

        it("searches identical names by handle and requires an Admin of the named sender", async () => {
            const { ownership } = rosterApi();
            const search = await searchScope();
            await db.insert(schema.organizationHandleTable).values([
                { organizationId: 1, handle: "council", isCurrent: true },
                { organizationId: 2, handle: "library", isCurrent: true },
                { organizationId: 2, handle: "former", isCurrent: false },
            ]);
            await db
                .update(organizationTable)
                .set({ imagePath: "library.png" })
                .where(eq(organizationTable.id, 2));
            const library = {
                organizationHandle: "library",
                imageUrl: "https://images.example.org/library.png",
                action: "invite",
            };
            const results = await ownership({
                ...search,
                query: "Organization",
            });
            expect(results.json()).toMatchObject([
                { organizationHandle: "council", action: "owner" },
                library,
            ]);
            const request = { ...search, query: "@LIBRARY" };
            expect((await ownership(request)).json()).toMatchObject([library]);
            expect(
                (await ownership({ ...search, query: "@former" })).json(),
            ).toEqual([]);
            expect(
                (await ownership({ ...request, actor: bob })).statusCode,
            ).toBe(403);
            await issueOffer();
            expect((await ownership(request)).json()).toMatchObject([
                { ...library, action: "pending" },
            ]);
            await expect(
                offerProjectOwnership({
                    ...issueScope(),
                    userId: bob,
                    action: "invite",
                }),
            ).rejects.toMatchObject({ statusCode: 403 });
            await expect(
                offerProjectOwnership({
                    ...issueScope(),
                    projectId: 1,
                    invitingOrganizationId: 2,
                    targetOrganizationId: 1,
                    action: "invite",
                }),
            ).rejects.toMatchObject({ statusCode: 403 });
        });

        it("coalesces duplicate sends without extending the seven-day deadline", async () => {
            const [invitationId, duplicate] = await Promise.all([
                issueOffer(),
                issueOffer(),
            ]);
            expect(duplicate).toBe(invitationId);
            const outgoing = await listOutgoingProjectOwnershipInvitations({
                db,
                userId: alice,
                projectId: 2,
            });
            expect(outgoing).toMatchObject([{ invitationId }]);
            const original = outgoing.at(0);
            if (!original) throw new Error("Missing outgoing invitation");
            expect(
                original.expiresAt.getTime() - original.createdAt.getTime(),
            ).toBe(7 * 24 * 60 * 60 * 1000);
            expect(
                await offerProjectOwnership({
                    ...issueScope(),
                    action: "invite",
                }),
            ).toMatchObject({ invitationId, expiresAt: original.expiresAt });
            expect(await activeOrganizations()).toEqual([1]);
        });

        it("binds consent to the original organization after a handle is reassigned", async () => {
            const invitationId = await issueOffer();
            await db.transaction(async (tx) => {
                await tx
                    .update(organizationTable)
                    .set({ slug: "renamed-b" })
                    .where(eq(organizationTable.id, 2));
                const [replacement] = await tx
                    .insert(organizationTable)
                    .values({ ...organization, slug: "b" })
                    .returning({ id: organizationTable.id });
                await tx.insert(organizationMembershipTable).values({
                    organizationId: replacement.id,
                    userId: bob,
                    role: "admin",
                });
            });
            const incoming = await listIncomingProjectOwnershipInvitations({
                db,
                userId: carol,
            });
            expect(incoming).toMatchObject([
                { invitationId, targetOrganization: { slug: "renamed-b" } },
            ]);
            const offerSlugId = incoming[0].offerSlugId;
            expect(await latestInboxRecipients()).toEqual(new Set([carol]));
            const inbox = { db, userId: carol, category: "action" } as const;
            const badge = await getInbox({
                db,
                userId: carol,
                badgeOnly: true,
            });
            expect(badge.notificationList).toEqual([]);
            expect(badge.refreshAfterMs).toBeGreaterThan(0);
            expect(await getInbox(inbox)).toMatchObject({
                unreadCount: badge.unreadCount,
                refreshAfterMs: expect.any(Number),
                invitations: [
                    { kind: "ownership", invitationSlugId: offerSlugId },
                ],
                counts: { action: 1 },
            });
            expect(
                (await getInbox({ ...inbox, userId: bob })).invitations,
            ).toEqual([]);
            for (const reference of [invitationId, offerSlugId]) {
                expect(
                    await reviewProjectOwnershipInvitation({
                        db,
                        userId: carol,
                        invitationId: reference,
                    }),
                ).toMatchObject({
                    status: "pending",
                    invitationId,
                    projectSlug: "a-only",
                });
                expect(
                    await reviewProjectOwnershipInvitation({
                        db,
                        userId: bob,
                        invitationId: reference,
                    }),
                ).toEqual({ status: "unavailable" });
            }
            expect(await activeOrganizations()).toEqual([1]);
            const request = { db, invitationId, decision: "accept" } as const;
            await expect(
                respondToProjectOwnershipInvitation({
                    ...request,
                    userId: bob,
                }),
            ).rejects.toMatchObject({ statusCode: 404 });
            const accept = () =>
                respondToProjectOwnershipInvitation({
                    ...request,
                    userId: carol,
                });
            const receipt = { status: "accepted", projectSlug: "a-only" };
            await expect(Promise.all([accept(), accept()])).resolves.toEqual([
                receipt,
                receipt,
            ]);
            expect(await activeOrganizations()).toEqual([1, 2]);
            expect((await getInbox(inbox)).invitations).toEqual([]);
            expect(
                await db.select().from(projectOrganizationAttributionTable),
            ).toEqual([]);
            expect(
                await db
                    .select()
                    .from(organizationMembershipTable)
                    .where(eq(organizationMembershipTable.organizationId, 1)),
            ).toHaveLength(2);
        });

        it("requires both Admin roles for a direct add and never replays a removed grant", async () => {
            await expect(
                offerProjectOwnership({ ...issueScope(), action: "add" }),
            ).rejects.toMatchObject({ statusCode: 403 });
            await db.insert(organizationMembershipTable).values({
                organizationId: 2,
                userId: alice,
                role: "admin",
            });
            const offer = await offerProjectOwnership({
                ...issueScope(),
                action: "add",
            });
            if (offer.status !== "accepted")
                throw new Error("Direct add failed");
            const recipient = {
                db,
                userId: carol,
                invitationId: offer.invitationId,
            };
            expect(await activeOrganizations()).toEqual([1, 2]);
            expect(await reviewProjectOwnershipInvitation(recipient)).toEqual({
                status: "accepted",
                projectSlug: "a-only",
                offerSlugId: offer.offerSlugId,
            });
            const removal = { ...issueScope(), actingOrganizationId: 1 };
            await removeProjectOwningOrganization(removal);
            const access = await getInbox({
                db,
                userId: carol,
                category: "personal",
            });
            expect(access.notificationList).toMatchObject([
                { kind: "access_lost", isRead: false },
            ]);
            expect(access.sources).toEqual([]);
            expect(
                (await getInbox({ db, userId: alice, category: "all" }))
                    .notificationList,
            ).toEqual([]);
            await expect(
                respondToProjectOwnershipInvitation({
                    ...recipient,
                    decision: "accept",
                }),
            ).rejects.toMatchObject({ statusCode: 404 });
            await expect(
                removeProjectOwningOrganization({
                    ...removal,
                    targetOrganizationId: 1,
                }),
            ).rejects.toMatchObject({ statusCode: 409 });
            expect(await activeOrganizations()).toEqual([1]);

            await offerProjectOwnership({ ...issueScope(), action: "add" });
            expect(
                (await getInbox({ db, userId: carol, category: "personal" }))
                    .notificationList,
            ).not.toContainEqual(
                expect.objectContaining({ kind: "access_lost" }),
            );
            expect(await reviewProjectOwnershipInvitation(recipient)).toEqual({
                status: "unavailable",
            });
        });

        it("cannot use an outstanding offer to undo removal of an independently granted owner", async () => {
            const invitationId = await issueOffer();
            const recipient = { db, userId: carol, invitationId };
            // The existing project settings writer can grant ownership independently.
            await db
                .insert(projectOrganizationOwnershipTable)
                .values({ projectId: 2, organizationId: 2 });
            expect(
                await listIncomingProjectOwnershipInvitations({
                    db,
                    userId: carol,
                }),
            ).toEqual([]);
            expect(await reviewProjectOwnershipInvitation(recipient)).toEqual({
                status: "unavailable",
            });
            const { ownership } = rosterApi();
            const search = await ownership({
                ...(await searchScope()),
                query: "Organization",
            });
            expect(search.json()).toMatchObject([
                { action: "owner" },
                { action: "owner" },
            ]);

            await removeProjectOwningOrganization({
                ...issueScope(),
                actingOrganizationId: 1,
            });
            await expect(
                respondToProjectOwnershipInvitation({
                    ...recipient,
                    decision: "accept",
                }),
            ).rejects.toMatchObject({ statusCode: 404 });
            expect(await activeOrganizations()).toEqual([1]);
            expect(await issueOffer()).not.toBe(invitationId);
        });

        it("does not grant access after demotion, decline, cancellation, or expiry", async () => {
            await db.insert(organizationMembershipTable).values({
                organizationId: 2,
                userId: bob,
                role: "admin",
            });
            const first = await issueOffer();
            await expect(
                respondToProjectOwnershipInvitation({
                    db,
                    userId: bob,
                    invitationId: first,
                    decision: "cancel",
                }),
            ).rejects.toMatchObject({ statusCode: 404 });
            const { acceptance } = await db.transaction(async (tx) => {
                await tx
                    .update(organizationMembershipTable)
                    .set({ role: "manager" })
                    .where(
                        and(
                            eq(organizationMembershipTable.organizationId, 2),
                            eq(organizationMembershipTable.userId, carol),
                        ),
                    );
                const acceptance = Promise.allSettled([
                    respondToProjectOwnershipInvitation({
                        db,
                        userId: carol,
                        invitationId: first,
                        decision: "accept",
                    }),
                ]);
                await waitForBlockedQueries({ db, databaseName });
                return { acceptance };
            });
            expect(await acceptance).toMatchObject([
                { status: "rejected", reason: { statusCode: 404 } },
            ]);
            expect(
                await respondToProjectOwnershipInvitation({
                    db,
                    invitationId: first,
                    userId: bob,
                    decision: "decline",
                }),
            ).toEqual({ status: "declined" });
            const second = await issueOffer();
            expect(
                await respondToProjectOwnershipInvitation({
                    db,
                    userId: alice,
                    invitationId: second,
                    decision: "cancel",
                }),
            ).toEqual({ status: "revoked" });
            const third = await issueOffer();
            await db
                .update(projectOwnershipInvitationTable)
                .set({
                    createdAt: new Date("2000-01-01T00:00:00Z"),
                    expiresAt: new Date("2000-01-08T00:00:00Z"),
                })
                .where(eq(projectOwnershipInvitationTable.id, third));
            for (const invitationId of [first, second, third])
                await expect(
                    respondToProjectOwnershipInvitation({
                        db,
                        userId: bob,
                        invitationId,
                        decision: "accept",
                    }),
                ).rejects.toMatchObject({ statusCode: 404 });
            expect(await issueOffer()).not.toBe(third);
            expect(await activeOrganizations()).toEqual([1]);
        });

        it("serializes simultaneous acceptance and cancellation", async () => {
            const invitationId = await issueOffer();
            const results = await Promise.allSettled([
                respondToProjectOwnershipInvitation({
                    db,
                    userId: carol,
                    invitationId,
                    decision: "accept",
                }),
                respondToProjectOwnershipInvitation({
                    db,
                    userId: alice,
                    invitationId,
                    decision: "cancel",
                }),
            ]);
            expect(
                results.filter((result) => result.status === "fulfilled"),
            ).toHaveLength(1);
            expect(await activeOrganizations()).toEqual(
                results[0].status === "fulfilled" ? [1, 2] : [1],
            );
        });

        it("allows co-ownership of an unlisted project created for Vue standalone activities", async () => {
            await db
                .update(projectTable)
                .set({
                    directoryVisibility: "unlisted",
                    autoProvisionedForOrganizationId: 1,
                })
                .where(eq(projectTable.id, 2));
            const invitationId = await issueOffer();
            await respondToProjectOwnershipInvitation({
                db,
                userId: carol,
                invitationId,
                decision: "accept",
            });
            expect(await activeOrganizations()).toEqual([1, 2]);
        });
    });

    function rosterApi(
        checkInvitationDeliverability?: Parameters<
            typeof organizationRosterRoutes
        >[1]["checkInvitationDeliverability"],
    ) {
        const api = Fastify();
        api.setValidatorCompiler(validatorCompiler);
        api.setSerializerCompiler(serializerCompiler);
        const options = {
            db,
            baseImageServiceUrl: "https://images.example.org/",
            mediaOrigin: "https://api.example.org",
            checkInvitationDeliverability,
            auth: {
                requireAuthenticatedUserId(request) {
                    const userId = request.headers.authorization;
                    if (!userId)
                        throw httpErrors.unauthorized("Sign in required");
                    return Promise.resolve(userId);
                },
            },
        } satisfies Parameters<typeof organizationRosterRoutes>[1];
        api.register(organizationRosterRoutes, {
            ...options,
            prefix: "/api/v1/organization",
        });
        api.register(projectOwnershipRoutes, {
            ...options,
            prefix: "/api/v1/project/management/ownership",
        });
        onTestFinished(async () => {
            await api.close();
        });
        function post({
            path,
            actor,
            language = "en",
            ...payload
        }: {
            path: string;
            actor?: string;
            language?: string;
            [field: string]: unknown;
        }) {
            return api.inject({
                method: "POST",
                url: `/api/v1/organization/${path}`,
                headers: {
                    ...(actor ? { authorization: actor } : {}),
                    "accept-language": language,
                },
                payload: {
                    organizationSlugId: rosterOrganizationSlugId,
                    ...payload,
                },
            });
        }
        const roster = async () =>
            schemaRosterResponse.parse(
                (await post({ path: "members/get", actor: alice })).json(),
            );
        function ownership({
            actor,
            path,
            ...payload
        }: {
            actor: string;
            path: string;
            [field: string]: unknown;
        }) {
            return api.inject({
                method: "POST",
                url: `/api/v1/project/management/ownership/${path}`,
                headers: { authorization: actor },
                payload,
            });
        }
        return { post, roster, ownership };
    }

    it("explains deletion to affected members without confirming private organizations to others", async () => {
        const { post } = rosterApi();
        const path = "memberships/status";
        expect((await post({ path })).statusCode).toBe(401);
        const read = async (actor: string) => {
            const response = await post({ path, actor });
            expect(response.statusCode).toBe(200);
            expect(response.headers["cache-control"]).toBe("private, no-store");
            return response.json();
        };
        await expect(read(bob)).resolves.toEqual({
            status: "active",
            role: "manager",
        });
        await expect(read(carol)).resolves.toEqual({ status: "unavailable" });
        await db
            .update(organizationMembershipTable)
            .set({ deletedAt: new Date(Date.now() - 60_000) })
            .where(eq(organizationMembershipTable.userId, bob));
        await db
            .update(projectTable)
            .set({ deletedAt: new Date() })
            .where(eq(projectTable.id, 2));
        await db.transaction((tx) =>
            retireOrganization({ tx, organizationId: 1 }),
        );
        await expect(read(alice)).resolves.toEqual({
            status: "organization_deleted",
        });
        await expect(read(bob)).resolves.toEqual({
            status: "membership_ended",
        });
        await expect(read(carol)).resolves.toEqual({ status: "unavailable" });
    });

    it("keeps ownership email invitations private to each sending co-owner", async () => {
        const { ownership } = rosterApi();
        const [project] = await db
            .select({ projectSlugId: projectTable.slugId })
            .from(projectTable)
            .where(eq(projectTable.id, 1));
        const [secondSender] = await db
            .select({ senderSlugId: organizationTable.slugId })
            .from(organizationTable)
            .where(eq(organizationTable.id, 2));
        const request = {
            path: "email",
            ...project,
            email: "guest@example.org",
        };
        const first = await ownership({
            ...request,
            actor: alice,
            senderSlugId: rosterOrganizationSlugId,
        });
        const second = await ownership({
            ...request,
            actor: carol,
            ...secondSender,
        });
        const firstOffer = projectOwnershipEmailResponse.parse(first.json());
        const secondOffer = projectOwnershipEmailResponse.parse(second.json());
        expect(firstOffer.invitationSlugId).not.toEqual(
            secondOffer.invitationSlugId,
        );
        const read = async (actor: string) =>
            (await ownership({ path: "read", actor, ...project })).json();
        await expect(read(alice)).resolves.toMatchObject({
            invitations: [{ invitationSlugId: firstOffer.invitationSlugId }],
        });
        await expect(read(carol)).resolves.toMatchObject({
            invitations: [{ invitationSlugId: secondOffer.invitationSlugId }],
        });
    });

    it("requires a verified email and a current admin choice without granting membership", async () => {
        const { ownership } = rosterApi();
        const [project] = await db
            .select({ projectSlugId: projectTable.slugId })
            .from(projectTable)
            .where(eq(projectTable.id, 2));
        const [target] = await db
            .select({ targetSlugId: organizationTable.slugId })
            .from(organizationTable)
            .where(eq(organizationTable.id, 2));
        const email = "carol@example.org";
        const request = {
            path: "email",
            ...project,
            email: " CAROL@example.org ",
            senderSlugId: rosterOrganizationSlugId,
        };
        expect((await ownership({ ...request, actor: bob })).statusCode).toBe(
            403,
        );
        const [sent, duplicate] = await Promise.all([
            ownership({ ...request, actor: alice }),
            ownership({ ...request, actor: alice }),
        ]);
        expect(sent.statusCode, sent.body).toBe(200);
        const { invitationSlugId } = projectOwnershipEmailResponse.parse(
            sent.json(),
        );
        const reference = { invitationSlugId };
        expect(duplicate.json()).toEqual(sent.json());
        expect(
            (
                await ownership({ path: "read", actor: alice, ...project })
            ).json(),
        ).toMatchObject({
            invitations: [{ ...reference, recipientEmail: email }],
        });
        expect(
            (await ownership({ path: "read", actor: bob, ...project })).body,
        ).not.toContain(email);
        const review = { path: "review", actor: carol, ...reference };
        expect((await ownership(review)).json()).toEqual({
            status: "unavailable",
        });
        await db
            .insert(emailTable)
            .values({ email, userId: carol, type: "primary" });
        expect(await latestInboxRecipients()).toEqual(new Set([carol]));
        expect(
            await getInbox({ db, userId: carol, badgeOnly: true }),
        ).toMatchObject({
            unreadCount: 1,
            refreshAfterMs: expect.any(Number),
        });
        const recipient = await ownership({ path: "incoming", actor: carol });
        expect(recipient.json()).toMatchObject([
            { ...reference, projectTitle: "A" },
        ]);
        expect(recipient.body).not.toContain(email);
        expect((await ownership(review)).json()).toMatchObject({
            status: "pending",
            organizations: [
                {
                    organizationSlugId: target.targetSlugId,
                    alreadyOwner: false,
                },
            ],
        });
        const membership = await createOrganizationInvitation({
            db,
            userId: alice,
            organizationSlug: "a",
            email,
            role: "manager",
        });
        expect(
            await listRecipientOrganizationInvitations({ db, userId: carol }),
        ).toMatchObject([{ invitationId: membership.invitationId }]);
        const overview = await getInbox({ db, userId: carol, category: "all" });
        expect(overview.invitations?.map((i) => i.kind).sort()).toEqual([
            "membership",
            "ownership",
        ]);
        expect(JSON.stringify(overview)).not.toContain(email);
        await expect(
            respondToOrganizationInvitation({
                db,
                userId: carol,
                invitationId: reference.invitationSlugId,
                decision: "accept",
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
        const accept = { ...review, path: "decide", decision: "accept" };
        expect((await ownership(accept)).statusCode).toBe(400);
        expect(
            (
                await ownership({
                    ...accept,
                    targetSlugId: rosterOrganizationSlugId,
                })
            ).statusCode,
        ).toBe(403);
        expect(
            (await ownership({ ...accept, ...target, actor: bob })).statusCode,
        ).toBe(404);
        const direct = await offerProjectOwnership({
            db,
            userId: alice,
            projectId: 2,
            invitingOrganizationId: 1,
            targetOrganizationId: 2,
            action: "invite",
        });
        if (direct.status !== "pending" || !direct.offerSlugId)
            throw new Error("Expected a separate organization invitation");
        expect(
            await deliverNextOrganizationInvitation({
                db,
                ...reference,
                frontendOrigin: new URL("https://ui.example.org"),
                deliver: async (message) => {
                    expect(message.to).toBe(email);
                    expect(message.text).toContain(
                        `/invitations/project-ownership/${reference.invitationSlugId}`,
                    );
                },
            }),
        ).toBe("sent");
        const decisions = await Promise.all([
            ownership({ ...accept, ...target }),
            ownership({ ...accept, ...target }),
        ]);
        expect(decisions.map((reply) => reply.json())).toEqual([
            { status: "accepted" },
            { status: "accepted" },
        ]);
        expect(
            (
                await ownership({
                    ...review,
                    invitationSlugId: direct.offerSlugId,
                })
            ).json(),
        ).toEqual({ status: "unavailable" });
        expect((await ownership(review)).json()).toEqual({
            status: "accepted",
            ...reference,
            ...project,
            ...target,
        });
        expect((await ownership(accept)).statusCode).toBe(404);
        expect(
            (
                await ownership({
                    ...accept,
                    targetSlugId: rosterOrganizationSlugId,
                })
            ).statusCode,
        ).toBe(404);
        expect((await ownership({ ...review, actor: alice })).json()).toEqual({
            status: "unavailable",
        });
        expect(
            await db
                .select({ org: organizationMembershipTable.organizationId })
                .from(organizationMembershipTable)
                .where(eq(organizationMembershipTable.userId, carol)),
        ).toEqual([{ org: 2 }]);
        expect(
            await db
                .select({ email: organizationInvitationTable.recipientEmail })
                .from(organizationInvitationTable)
                .where(
                    eq(
                        organizationInvitationTable.slugId,
                        reference.invitationSlugId,
                    ),
                ),
        ).toEqual([{ email: null }]);
    });

    it("lets recipients with no eligible organizations decline and fences a removed sender's email", async () => {
        const { ownership } = rosterApi();
        const [project] = await db
            .select({ projectSlugId: projectTable.slugId })
            .from(projectTable)
            .where(eq(projectTable.id, 1));
        const email = "bob@example.org";
        await db
            .insert(emailTable)
            .values({ email, userId: bob, type: "primary" });
        async function invite() {
            const sent = await ownership({
                path: "email",
                actor: alice,
                ...project,
                email,
                senderSlugId: rosterOrganizationSlugId,
            });
            const { invitationSlugId } = projectOwnershipEmailResponse.parse(
                sent.json(),
            );
            return { invitationSlugId };
        }
        const first = await invite();
        expect(await latestInboxRecipients()).toEqual(new Set([bob]));
        const review = { path: "review", actor: bob, ...first };
        expect((await ownership(review)).json()).toMatchObject({
            status: "pending",
            organizations: [],
        });
        expect(
            (
                await ownership({
                    ...review,
                    path: "decide",
                    decision: "decline",
                })
            ).json(),
        ).toEqual({ status: "declined" });
        expect((await ownership(review)).json()).toEqual({
            status: "declined",
            ...first,
        });
        const second = await invite();
        expect(
            (
                await ownership({
                    path: "decide",
                    actor: alice,
                    decision: "cancel",
                    ...second,
                })
            ).json(),
        ).toEqual({ status: "revoked" });
        expect(
            (
                await ownership({
                    path: "cancellation",
                    actor: alice,
                    ...second,
                })
            ).json(),
        ).toEqual({ revoked: true });
        expect((await ownership({ ...review, ...second })).json()).toEqual({
            status: "unavailable",
        });
        // Start removal before issuance commits, with the sender first in line.
        const { sending, removing } = await db.transaction(async (tx) => {
            await tx
                .select({ id: projectTable.id })
                .from(projectTable)
                .where(eq(projectTable.id, 1))
                .for("update");
            const sending = invite();
            await waitForBlockedQueries({ db, databaseName });
            const removing = removeProjectOwningOrganization({
                db,
                userId: carol,
                projectId: 1,
                actingOrganizationId: 2,
                targetOrganizationId: 1,
            });
            await waitForBlockedQueries({ db, databaseName, minimumCount: 2 });
            return { sending, removing };
        });
        const [third] = await Promise.all([sending, removing]);
        const [closed] = await db
            .select({
                status: organizationInvitationTable.status,
                address: organizationInvitationTable.recipientEmail,
            })
            .from(organizationInvitationTable)
            .where(
                eq(organizationInvitationTable.slugId, third.invitationSlugId),
            );
        expect(closed).toEqual({ status: "revoked", address: null });
        expect((await ownership({ ...review, ...third })).json()).toEqual({
            status: "unavailable",
        });
        expect(
            await deliverNextOrganizationInvitation({
                db,
                ...third,
                frontendOrigin: new URL("https://ui.example.org"),
                deliver: async () => {
                    throw new Error("Should not send");
                },
            }),
        ).toBe("idle");
    });

    it("keeps localized membership data separate from a current public address", async () => {
        const { post } = rosterApi();
        const read = {
            path: "memberships/list",
            organizationSlugId: undefined,
            language: "fr",
        };
        expect((await post(read)).statusCode).toBe(401);
        await db.insert(schema.organizationLocalizationTable).values({
            organizationId: 1,
            languageCode: "fr",
            displayName: "Conseil",
            description: "Conseil municipal",
            imagePath: "conseil.png",
        });
        await db.insert(schema.organizationHandleTable).values({
            organizationId: 1,
            isCurrent: false,
            handle: "former",
        });
        const membership = {
            organizationSlugId: rosterOrganizationSlugId,
            role: "manager",
            name: "Conseil",
            description: "Conseil municipal",
            imageUrl: "https://images.example.org/conseil.png",
        };
        const mine = () => post({ ...read, actor: bob });
        expect((await mine()).json()).toEqual({ organizations: [membership] });
        await db.insert(schema.organizationHandleTable).values({
            organizationId: 1,
            isCurrent: true,
            handle: "council",
        });
        await db
            .update(organizationTable)
            .set({ directoryVisibility: "unlisted" })
            .where(eq(organizationTable.id, 1));
        const result = await mine();
        expect(result.headers["cache-control"]).toBe("private, no-store");
        expect(result.json()).toEqual({
            organizations: [
                {
                    ...membership,
                    organizationHandle: "council",
                    publicProfile: { organizationHandle: "council" },
                },
            ],
        });
        await removeUserOrganizationMapping({
            db,
            userId: alice,
            username: "bob",
            organizationName: "a",
        });
        expect((await mine()).json()).toEqual({ organizations: [] });
    });

    it("lists only live invitations to verified aliases without exposing addresses or accepting", async () => {
        const { post } = rosterApi();
        const read = {
            path: "invitations/received",
            organizationSlugId: undefined,
            language: "fr",
        };
        expect((await post(read)).statusCode).toBe(401);
        const email = "alias@example.org";
        await db.insert(emailTable).values([
            { userId: carol, email: "private@example.org", type: "primary" },
            { userId: carol, email, type: "backup" },
            { userId: bob, email, type: "primary", isDeleted: true },
        ]);
        await db.insert(schema.organizationLocalizationTable).values({
            organizationId: 1,
            languageCode: "fr",
            displayName: "Conseil",
            description: "Conseil municipal",
        });
        const { invitationId, invitationSlugId, expiresAt } =
            await createOrganizationInvitation({
                db,
                userId: alice,
                organizationSlug: "a",
                email,
                role: "moderator",
            });
        const [issued] = await db
            .select({ createdAt: organizationInvitationTable.createdAt })
            .from(organizationInvitationTable)
            .where(eq(organizationInvitationTable.id, invitationId));
        for (const actor of [alice, bob]) {
            expect((await post({ ...read, actor })).json()).toEqual({
                invitations: [],
            });
        }
        const mine = () => post({ ...read, actor: carol });
        const result = await mine();
        expect(result.headers["cache-control"]).toBe("private, no-store");
        expect(result.json()).toEqual({
            invitations: [
                {
                    invitationSlugId,
                    organizationName: "Conseil",
                    role: "moderator",
                    createdAt: issued.createdAt.toISOString(),
                    expiresAt: expiresAt.toISOString(),
                },
            ],
        });
        const review = await post({
            ...read,
            actor: carol,
            path: "invitations/review",
            invitationReference: invitationId,
        });
        expect(review.json()).toMatchObject({
            status: "pending",
            organizationName: "Conseil",
            invitationSlugId,
        });
        expect(
            (await post({ path: "members/get", actor: carol })).statusCode,
        ).toBe(403);
        await db
            .update(emailTable)
            .set({ isDeleted: true })
            .where(eq(emailTable.email, email));
        expect((await mine()).json()).toEqual({ invitations: [] });
    });

    it("checks invitation addresses only for organization admins and enforces the result without a preflight", async () => {
        const checked: string[] = [];
        const { post } = rosterApi((email) => {
            checked.push(email);
            return Promise.resolve({
                status: email.startsWith("disposable")
                    ? "disposable"
                    : "allowed",
            });
        });
        const email = "  Disposable@Example.org ";
        const check = { path: "invitations/check-email", email };
        const invite = { path: "invitations/create", email, role: "moderator" };
        expect((await post(check)).statusCode).toBe(401);
        expect((await post({ ...check, actor: bob })).statusCode).toBe(403);
        expect((await post({ ...invite, actor: bob })).statusCode).toBe(403);
        expect(checked).toEqual([]);
        const rejected = await post({ ...invite, actor: alice });
        expect(rejected.statusCode).toBe(422);
        expect(rejected.json()).toEqual({ status: "disposable" });
        expect(await db.select().from(organizationInvitationTable)).toEqual([]);
        expect((await post({ ...check, actor: alice })).json()).toEqual({
            status: "disposable",
        });
        expect(checked).toEqual([
            "disposable@example.org",
            "disposable@example.org",
        ]);
        const allowed = {
            ...invite,
            actor: alice,
            email: "  NEW@example.org ",
        };
        const issued = await post(allowed);
        expect(issued.statusCode).toBe(200);
        const pending = organizationPendingInvitation.parse(issued.json());
        expect(pending).toMatchObject({
            email: "new@example.org",
            role: "moderator",
        });
        expect((await post(allowed)).json()).toEqual(pending);
        expect((await post({ ...allowed, role: "manager" })).statusCode).toBe(
            409,
        );
        const path = "invitations/pending";
        expect((await post({ path, actor: bob })).statusCode).toBe(403);
        const list = await post({ path, actor: alice });
        expect(list.headers["cache-control"]).toBe("private, no-store");
        expect(list.json()).toEqual({ invitations: [pending] });
    });

    it("protects the last admin across concurrent roster demotions", async () => {
        const { post, roster } = rosterApi();
        const { members } = await roster();
        const aliceEdit = members.find(
            (member) => member.username === "alice",
        )?.edit;
        const bobEdit = members.find(
            (member) => member.username === "bob",
        )?.edit;
        if (!aliceEdit || !bobEdit)
            throw new Error("Missing membership targets");
        const path = "members/change-role";
        const demoteAlice = {
            path,
            actor: alice,
            organizationMembershipSlugId:
                aliceEdit.organizationMembershipSlugId,
            expectedRole: "admin",
            role: "manager",
        };
        const cannotDemote = await post(demoteAlice);
        expect(cannotDemote.statusCode).toBe(409);
        expect(cannotDemote.json()).toEqual({ reason: "last_admin" });
        const promoteBob = {
            path,
            actor: alice,
            organizationMembershipSlugId: bobEdit.organizationMembershipSlugId,
            role: "admin",
        };
        expect(
            (await post({ ...promoteBob, expectedRole: "moderator" }))
                .statusCode,
        ).toBe(409);
        expect(
            (await post({ ...promoteBob, expectedRole: "manager" })).statusCode,
        ).toBe(200);
        const recipient = { db, userId: bob, category: "personal" } as const;
        const roleChange = (await getInbox(recipient)).notificationList.at(0);
        expect(roleChange).toMatchObject({
            type: "inbox_event",
            kind: "role_changed",
            previousRole: "manager",
            role: "admin",
            isRead: false,
        });
        if (!roleChange) throw new Error("Missing role change");
        expect(
            (await getInbox({ ...recipient, userId: alice })).notificationList,
        ).toEqual([]);
        await markNotificationsAsRead({
            db,
            userId: bob,
            scope: "inbox",
            row: { slugId: roleChange.slugId },
        });
        expect((await getInbox(recipient)).notificationList).toMatchObject([
            { slugId: roleChange.slugId, isRead: true },
        ]);
        const demotions = await Promise.all([
            post(demoteAlice),
            post({
                ...demoteAlice,
                actor: bob,
                organizationMembershipSlugId:
                    bobEdit.organizationMembershipSlugId,
            }),
        ]);
        expect(demotions.map(({ statusCode }) => statusCode).sort()).toEqual([
            200, 409,
        ]);
        expect(
            (await roster()).members.filter(
                (member) => member.role === "admin",
            ),
        ).toHaveLength(1);
    });

    it("treats a replaced membership as a stale edit without changing the new role or denying the admin", async () => {
        const { post, roster } = rosterApi();
        const before = (await roster()).members.find(
            ({ username }) => username === "bob",
        )?.edit;
        if (!before) throw new Error("Missing membership edit target");
        const member = {
            db,
            userId: alice,
            username: "bob",
            organizationName: "a",
        };
        await removeUserOrganizationMapping(member);
        const status = () => post({ path: "memberships/status", actor: bob });
        expect((await status()).json()).toEqual({ status: "membership_ended" });
        await addUserOrganizationMapping({ ...member, role: "manager" });
        expect((await status()).json()).toEqual({
            status: "active",
            role: "manager",
        });
        const stale = {
            actor: alice,
            organizationMembershipSlugId: before.organizationMembershipSlugId,
            expectedRole: "manager",
        };
        for (const response of [
            await post({
                ...stale,
                path: "members/change-role",
                role: "admin",
            }),
            await post({ ...stale, path: "members/remove" }),
        ]) {
            expect(response.statusCode).toBe(409);
            expect(response.json()).toEqual({ reason: "membership_changed" });
        }
        const after = await roster();
        expect(after.viewerRole).toBe("admin");
        const rejoined = after.members.find(
            ({ username }) => username === "bob",
        );
        expect(rejoined?.role).toBe("manager");
        expect(rejoined?.edit?.organizationMembershipSlugId).not.toBe(
            before.organizationMembershipSlugId,
        );
    });

    it("removes only the confirmed membership and closes its offers atomically", async () => {
        const { post, roster } = rosterApi();
        const { members } = await roster();
        const remove = ({
            username,
            expectedRole,
            actor = alice,
        }: {
            username: string;
            expectedRole: string;
            actor?: string;
        }) =>
            post({
                path: "members/remove",
                actor,
                organizationMembershipSlugId: members.find(
                    (member) => member.username === username,
                )?.edit?.organizationMembershipSlugId,
                expectedRole,
            });
        const email = "bob@example.org";
        const { invitationSlugId } = await createOrganizationInvitation({
            db,
            userId: alice,
            organizationSlug: "a",
            email,
            role: "admin",
        });
        await db
            .insert(emailTable)
            .values({ userId: bob, email, type: "primary" });
        const admin = { username: "alice", expectedRole: "admin" };
        expect((await remove({ ...admin, actor: bob })).statusCode).toBe(403);
        expect((await remove(admin)).json()).toEqual({ reason: "last_admin" });
        expect(
            (
                await remove({ username: "bob", expectedRole: "moderator" })
            ).json(),
        ).toEqual({ reason: "role_changed" });
        const status = async () =>
            (
                await post({
                    path: "invitations/status",
                    actor: alice,
                    invitationSlugId,
                })
            ).json<unknown>();
        expect(await status()).toEqual({ status: "pending" });
        expect(
            (await remove({ username: "bob", expectedRole: "manager" }))
                .statusCode,
        ).toBe(200);
        expect(await status()).toEqual({ status: "revoked" });
        expect(
            (await post({ path: "members/get", actor: bob })).statusCode,
        ).toBe(403);
    });

    it("serializes acceptance and cancellation and reports the winner without exposing the address", async () => {
        const { post } = rosterApi();
        const email = "carol@example.org";
        await db
            .insert(emailTable)
            .values({ userId: carol, email, type: "primary" });
        const { invitationSlugId } = await createOrganizationInvitation({
            db,
            userId: alice,
            organizationSlug: "a",
            email,
            role: "manager",
        });
        const revoke = { path: "invitations/revoke", invitationSlugId };
        const status = { path: "invitations/status", invitationSlugId };
        for (const action of [revoke, status]) {
            expect((await post({ ...action, actor: bob })).statusCode).toBe(
                403,
            );
        }
        const [accept, cancel] = await Promise.all([
            post({
                path: "invitations/respond",
                actor: carol,
                organizationSlugId: undefined,
                invitationSlugId,
                decision: "accept",
            }),
            post({ ...revoke, actor: alice }),
        ]);
        expect([200, 404]).toContain(accept.statusCode);
        const accepted = accept.statusCode === 200;
        const outcome = { status: accepted ? "accepted" : "revoked" };
        expect(cancel.json()).toEqual(outcome);
        const check = await post({ ...status, actor: alice });
        expect(check.headers["cache-control"]).toBe("private, no-store");
        expect(check.json()).toEqual(outcome);
        expect(
            (await post({ path: "members/get", actor: carol })).statusCode,
        ).toBe(accepted ? 200 : 403);
    });

    it("shares only the accepted address with active members of this organization", async () => {
        const { post } = rosterApi();
        const roster = (actor?: string) => post({ path: "members/get", actor });
        await db.insert(emailTable).values([
            { userId: alice, email: "private@example.org", type: "primary" },
            { userId: carol, email: "carol@example.org", type: "primary" },
        ]);
        const request = {
            db,
            userId: alice,
            organizationSlug: "a",
            email: " CAROL@example.org ",
            role: "moderator",
        } as const;
        const results = await Promise.all([
            createOrganizationInvitation(request),
            createOrganizationInvitation(request),
        ]);
        const { invitationId, invitationSlugId } = results[0];
        const review = ({
            actor,
            invitationReference = invitationId,
        }: {
            actor?: string;
            invitationReference?: string;
        }) =>
            post({
                path: "invitations/review",
                actor,
                organizationSlugId: undefined,
                invitationReference,
            });
        expect((await review({})).statusCode).toBe(401);
        for (const invitationReference of [invitationId, invitationSlugId]) {
            expect(
                (await review({ actor: bob, invitationReference })).json(),
            ).toEqual({ status: "unavailable" });
            const pending = await review({ actor: carol, invitationReference });
            expect(pending.headers["cache-control"]).toBe("private, no-store");
            expect(pending.json()).toEqual({
                status: "pending",
                invitationSlugId,
                organizationName: "Organization",
                email: "carol@example.org",
                role: "moderator",
                expiresAt: results[0].expiresAt.toISOString(),
            });
        }
        expect(results[1].invitationId).toBe(invitationId);
        expect(results.filter((result) => result.created)).toHaveLength(1);
        expect(
            await listRecipientOrganizationInvitations({ db, userId: carol }),
        ).toMatchObject([{ invitationId, role: "moderator" }]);
        expect(
            await listRecipientOrganizationInvitations({ db, userId: bob }),
        ).toEqual([]);
        await expect(
            respondToOrganizationInvitation({
                db,
                userId: bob,
                invitationId,
                decision: "accept",
            }),
        ).rejects.toMatchObject({ statusCode: 404 });
        expect((await roster()).statusCode).toBe(401);
        await db
            .update(userTable)
            .set({ isSiteOrgAdmin: true, isSiteModerator: true })
            .where(eq(userTable.id, carol));
        expect((await roster(carol)).statusCode).toBe(403);
        const beforeAcceptance = await roster(alice);
        expect(beforeAcceptance.statusCode).toBe(200);
        expect(beforeAcceptance.body).not.toContain("carol@example.org");
        const memberships = await post({
            path: "memberships/list",
            actor: bob,
            organizationSlugId: undefined,
        });
        expect(memberships.headers["cache-control"]).toBe("private, no-store");
        expect(memberships.json()).toEqual({
            organizations: [
                {
                    organizationSlugId: rosterOrganizationSlugId,
                    name: "Organization",
                    role: "manager",
                },
            ],
        });
        const accept = () =>
            respondToOrganizationInvitation({
                db,
                userId: carol,
                invitationId,
                decision: "accept",
            });
        const [response] = await Promise.all([
            post({
                path: "invitations/respond",
                actor: carol,
                organizationSlugId: undefined,
                invitationSlugId,
                decision: "accept",
            }),
            accept(),
        ]);
        expect(response.json()).toEqual({ status: "accepted" });
        for (const invitationReference of [invitationId, invitationSlugId]) {
            expect(
                (await review({ actor: carol, invitationReference })).json(),
            ).toEqual({
                status: "accepted",
                invitationSlugId,
                organizationSlugId: rosterOrganizationSlugId,
            });
            expect(
                (await review({ actor: bob, invitationReference })).json(),
            ).toEqual({ status: "unavailable" });
        }
        expect(
            await listRecipientOrganizationInvitations({ db, userId: carol }),
        ).toEqual([]);
        for (const [viewer, actor, viewerRole] of [
            ["alice", alice, "admin"],
            ["bob", bob, "manager"],
            ["carol", carol, "moderator"],
        ]) {
            const result = await roster(actor);
            expect(result.headers["cache-control"]).toBe("private, no-store");
            const { members, ...details } = schemaRosterResponse.parse(
                result.json(),
            );
            expect(details).toEqual({
                organizationSlugId: rosterOrganizationSlugId,
                name: "Organization",
                viewerRole,
            });
            expect(
                members.map(({ edit, ...member }) => ({
                    ...member,
                    canChangeRole: edit?.canChangeRole,
                })),
            ).toEqual([
                {
                    username: "alice",
                    role: "admin",
                    isViewer: viewer === "alice",
                    canChangeRole: viewerRole === "admin" ? false : undefined,
                },
                {
                    username: "bob",
                    role: "manager",
                    isViewer: viewer === "bob",
                    canChangeRole: viewerRole === "admin" ? true : undefined,
                },
                {
                    username: "carol",
                    role: "moderator",
                    isViewer: viewer === "carol",
                    email: "carol@example.org",
                    canChangeRole: viewerRole === "admin" ? true : undefined,
                },
            ]);
        }
        await db
            .update(emailTable)
            .set({ isDeleted: true })
            .where(eq(emailTable.userId, carol));
        const afterCredentialRemoval = await roster(bob);
        expect(afterCredentialRemoval.statusCode).toBe(200);
        expect(afterCredentialRemoval.body).not.toContain("carol@example.org");
        await removeUserOrganizationMapping({
            db,
            userId: alice,
            username: "carol",
            organizationName: "a",
        });
        await expect(accept()).rejects.toMatchObject({ statusCode: 404 });
        expect((await review({ actor: carol })).json()).toEqual({
            status: "unavailable",
        });
        expect((await roster(carol)).statusCode).toBe(403);
    });

    it("does not grant access through declined, expired or revoked invitations", async () => {
        const { post } = rosterApi();
        const received = async () =>
            (
                await post({
                    path: "invitations/received",
                    actor: carol,
                    organizationSlugId: undefined,
                })
            ).json();
        const request = {
            db,
            userId: alice,
            organizationSlug: "a",
            email: "carol@example.org",
            role: "admin",
        } as const;
        let { invitationId } = await createOrganizationInvitation(request);
        expect(
            await listRecipientOrganizationInvitations({ db, userId: carol }),
        ).toEqual([]);
        await db
            .insert(emailTable)
            .values({ userId: carol, email: request.email, type: "primary" });
        await respondToOrganizationInvitation({
            db,
            userId: carol,
            invitationId,
            decision: "decline",
        });
        const accept = () =>
            respondToOrganizationInvitation({
                db,
                userId: carol,
                invitationId,
                decision: "accept",
            });
        await expect(accept()).rejects.toMatchObject({ statusCode: 404 });
        expect(await received()).toEqual({ invitations: [] });
        ({ invitationId } = await createOrganizationInvitation(request));
        await db
            .update(organizationInvitationTable)
            .set({ createdAt: new Date(0), expiresAt: new Date(1000) })
            .where(eq(organizationInvitationTable.id, invitationId));
        await expect(accept()).rejects.toMatchObject({ statusCode: 404 });
        expect(await received()).toEqual({ invitations: [] });
        expect(await expireOrganizationInvitations({ db })).toBe(1);
        expect(
            await db
                .select()
                .from(organizationInvitationTable)
                .where(eq(organizationInvitationTable.id, invitationId)),
        ).toMatchObject([
            { status: "expired", recipientEmail: null, nextDeliveryAt: null },
        ]);
        ({ invitationId } = await createOrganizationInvitation(request));
        expect(
            await revokeOrganizationInvitation({ ...request, invitationId }),
        ).toBe(true);
        expect(await received()).toEqual({ invitations: [] });
        await expect(accept()).rejects.toMatchObject({ statusCode: 404 });
        expect(
            await db
                .select({ email: organizationInvitationTable.recipientEmail })
                .from(organizationInvitationTable),
        ).toEqual([{ email: null }, { email: null }, { email: null }]);
    });

    it("revokes offers to active addresses on removal, but leaves released addresses alone", async () => {
        const request = {
            db,
            userId: alice,
            organizationSlug: "a",
            role: "manager",
        } as const;
        const active = "active@example.org";
        const released = "released@example.org";
        await db.insert(emailTable).values([
            {
                userId: bob,
                email: active,
                type: "primary",
            },
            {
                userId: bob,
                email: released,
                type: "backup",
                isDeleted: true,
            },
            { userId: carol, email: released, type: "primary" },
        ]);
        await createOrganizationInvitation({ ...request, email: active });
        await createOrganizationInvitation({ ...request, email: released });
        await removeUserOrganizationMapping({
            db,
            userId: alice,
            username: "bob",
            organizationName: "a",
        });
        expect(await listPendingOrganizationInvitations(request)).toMatchObject(
            [{ email: released }],
        );
    });

    it.each(["grant", "remove"] as const)(
        "denies a queued legacy membership %s after the actor is demoted",
        async (operation) => {
            await db.insert(organizationMembershipTable).values({
                userId: carol,
                organizationId: 1,
                role: "admin",
            });
            const target = {
                db,
                userId: carol,
                username: "bob",
                organizationName: "a",
            };
            const { pending } = await db.transaction(async (tx) => {
                await tx
                    .update(organizationMembershipTable)
                    .set({ role: "moderator" })
                    .where(
                        and(
                            eq(organizationMembershipTable.organizationId, 1),
                            eq(organizationMembershipTable.userId, carol),
                        ),
                    );
                const pending = Promise.allSettled([
                    operation === "grant"
                        ? addUserOrganizationMapping({
                              ...target,
                              role: "admin",
                          })
                        : removeUserOrganizationMapping(target),
                ]);
                await waitForBlockedQueries({ db, databaseName });
                return { pending };
            });
            expect(await pending).toMatchObject([
                { status: "rejected", reason: { statusCode: 403 } },
            ]);
            expect(await rosterApi().roster()).toMatchObject({
                members: expect.arrayContaining([
                    expect.objectContaining({
                        username: "bob",
                        role: "manager",
                    }),
                ]),
            });
        },
    );

    it("rejects a queued legacy survey deletion after the editor loses access", async () => {
        const conversationId = await addActivity();
        const [content] = await db
            .insert(schema.conversationContentTable)
            .values({ conversationId, title: "Transit" })
            .returning({ id: schema.conversationContentTable.id });
        await db
            .update(conversationTable)
            .set({ currentContentId: content.id })
            .where(eq(conversationTable.id, conversationId));
        await db.insert(schema.surveyConfigTable).values({ conversationId });
        const { pending } = await db.transaction(async (tx) => {
            await tx
                .select({ id: conversationTable.id })
                .from(conversationTable)
                .where(eq(conversationTable.id, conversationId))
                .for("update");
            const pending = Promise.allSettled([
                saveSurveyConfigByAuthor({
                    db,
                    surveyConfig: null,
                    enqueueTranslationWork: async () => undefined,
                    userId: bob,
                    conversationSlugId: "activity",
                    now: new Date(),
                }),
            ]);
            await waitForBlockedQueries({ db, databaseName });
            await tx
                .update(organizationMembershipTable)
                .set({ role: "moderator" })
                .where(eq(organizationMembershipTable.userId, bob));
            return { pending };
        });
        expect(await pending).toMatchObject([
            { status: "rejected", reason: { statusCode: 404 } },
        ]);
        expect(
            await db.$count(
                schema.surveyConfigTable,
                isNull(schema.surveyConfigTable.deletedAt),
            ),
        ).toBe(1);
    });

    it("rechecks the inviter's role after waiting for a demotion to commit", async () => {
        await addUserOrganizationMapping({
            db,
            userId: alice,
            username: "bob",
            organizationName: "a",
            role: "admin",
        });
        const request = {
            db,
            userId: bob,
            organizationSlug: "a",
            email: "sample@example.org",
            role: "manager",
        } as const;
        // Hold the demotion uncommitted. A separate connection must still see
        // the old role until it waits for the account lock and reads again.
        const { issuance } = await db.transaction(async (tx) => {
            await tx
                .update(organizationMembershipTable)
                .set({ role: "moderator" })
                .where(
                    and(
                        eq(organizationMembershipTable.organizationId, 1),
                        eq(organizationMembershipTable.userId, bob),
                    ),
                );
            const issuance = Promise.allSettled([
                createOrganizationInvitation(request),
            ]);
            await waitForBlockedQueries({ db, databaseName });
            return { issuance };
        });
        expect(await issuance).toMatchObject([
            { status: "rejected", reason: { statusCode: 403 } },
        ]);
        expect(
            await listPendingOrganizationInvitations({
                ...request,
                userId: alice,
            }),
        ).toEqual([]);
        await expect(
            listPendingOrganizationInvitations(request),
        ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("enforces separate daily budgets for an inviter and an organization", async () => {
        const pending = {
            role: "manager",
            expiresAt: new Date(Date.now() + 86400000),
        } as const;
        await db.insert(organizationInvitationTable).values(
            Array.from({ length: 50 }, (_, i) => ({
                ...pending,
                recipientEmail: `sample-${String(i)}@example.org`,
                organizationId: i < 25 ? 1 : 2,
                createdByUserId: i < 25 ? bob : alice,
            })),
        );
        const request = {
            db,
            userId: alice,
            organizationSlug: "a",
            email: "new@example.org",
            role: "manager",
        } as const;
        await expect(
            createOrganizationInvitation(request),
        ).resolves.toMatchObject({ created: true });
        await db.insert(organizationInvitationTable).values(
            Array.from({ length: 24 }, (_, i) => ({
                ...pending,
                recipientEmail: `later-${String(i)}@example.org`,
                organizationId: 2,
                createdByUserId: alice,
            })),
        );
        await expect(
            createOrganizationInvitation({
                ...request,
                email: "later@example.org",
            }),
        ).rejects.toMatchObject({ statusCode: 429 });
    });

    it("counts a membership invitation that commits while an ownership email waits for the last daily slot", async () => {
        const { ownership } = rosterApi();
        const [project] = await db
            .select({ projectSlugId: projectTable.slugId })
            .from(projectTable)
            .where(eq(projectTable.id, 2));
        await db.insert(organizationInvitationTable).values(
            Array.from({ length: 49 }, (_, i) => ({
                organizationId: 1,
                createdByUserId: alice,
                recipientEmail: `member-${String(i)}@example.org`,
                role: "manager" as const,
                expiresAt: new Date(Date.now() + 86_400_000),
            })),
        );
        const { pending } = await db.transaction(async (tx) => {
            await createOrganizationInvitation({
                db: tx,
                userId: alice,
                organizationSlug: "a",
                email: "last@example.org",
                role: "manager",
            });
            const pending = Promise.resolve(
                ownership({
                    path: "email",
                    actor: alice,
                    ...project,
                    senderSlugId: rosterOrganizationSlugId,
                    email: "owner@example.org",
                }),
            );
            await waitForBlockedQueries({ db, databaseName });
            return { pending };
        });
        expect((await pending).statusCode).toBe(429);
    });

    it("claims a single email, retries temporary failure, and reuses the same review link for a resend", async () => {
        const request = { db, userId: alice, organizationSlug: "a" };
        const { invitationId, invitationSlugId } =
            await createOrganizationInvitation({
                ...request,
                role: "manager",
                email: "taylor@example.org",
            });
        const frontendOrigin = new URL("https://ui.example.org");
        await expect(
            deliverNextOrganizationInvitation({
                db,
                frontendOrigin,
                deliver: () => Promise.reject(new Error("offline")),
            }),
        ).resolves.toBe("retry_scheduled");
        const messages: string[] = [];
        const deliverNext = () =>
            deliverNextOrganizationInvitation({
                db,
                frontendOrigin,
                deliver: ({ to, text }) => {
                    expect(to).toBe("taylor@example.org");
                    messages.push(text);
                    return Promise.resolve();
                },
            });
        expect(await deliverNext()).toBe("idle");
        await db
            .update(organizationInvitationTable)
            .set({ nextDeliveryAt: new Date(0) })
            .where(eq(organizationInvitationTable.id, invitationId));
        expect(
            (await Promise.all([deliverNext(), deliverNext()])).sort(),
        ).toEqual(["idle", "sent"]);
        expect(messages).toHaveLength(1);
        expect(messages[0]).toContain(
            `https://ui.example.org/invitations/${invitationSlugId}`,
        );
        const resend = () =>
            requestOrganizationInvitationResend({ ...request, invitationId });
        expect(await resend()).toBe(false);
        await db
            .update(organizationInvitationTable)
            .set({ lastSentAt: new Date(0) })
            .where(eq(organizationInvitationTable.id, invitationId));
        expect(await resend()).toBe(true);
        expect(await deliverNext()).toBe("sent");
        expect(messages[1]).toBe(messages[0]);
        expect(await listPendingOrganizationInvitations(request)).toMatchObject(
            [{ invitationId, email: "taylor@example.org" }],
        );
    });

    it("does not revive a revoked invitation when a mail provider fails after claiming it", async () => {
        const scope = { db, userId: alice, organizationSlug: "a" };
        const { invitationId } = await createOrganizationInvitation({
            ...scope,
            role: "admin",
            email: "sample@example.org",
        });
        const outcome = await deliverNextOrganizationInvitation({
            db,
            frontendOrigin: new URL("https://ui.example.org"),
            deliver: async () => {
                await revokeOrganizationInvitation({ ...scope, invitationId });
                throw new Error("offline");
            },
        });
        expect(outcome).toBe("superseded");
        expect(
            await db.select().from(organizationInvitationTable),
        ).toMatchObject([
            {
                status: "revoked",
                recipientEmail: null,
                nextDeliveryAt: null,
                deliveryLeaseToken: null,
            },
        ]);
    });

    it.each(["complaint", "permanent bounce", "temporary bounce"] as const)(
        "applies late %s feedback exactly once after attempt cleanup",
        async (eventKind) => {
            const settings = invitationSesSettings;
            const scope = { db, userId: alice, organizationSlug: "a" };
            const email = `${eventKind.replace(" ", "-")}@example.org`;
            const offer = await createOrganizationInvitation({
                ...scope,
                email,
                role: "admin",
            });
            const sentAttempts: string[] = [];
            let paused = true;
            const dispatch = async () =>
                await dispatchOrganizationInvitation({
                    db,
                    settings,
                    isPaused: () => paused,
                    send: ({ attemptId, text }) => {
                        sentAttempts.push(attemptId);
                        expect(text).toContain(
                            `/invitations/${offer.invitationSlugId}`,
                        );
                        return Promise.resolve("unknown");
                    },
                });
            expect(await dispatch()).toBe("idle");
            expect(sentAttempts).toHaveLength(0);
            expect(
                await listPendingOrganizationInvitations(scope),
            ).toMatchObject([{ invitationId: offer.invitationId }]);
            paused = false;
            expect(await dispatch()).toBe("unknown");
            expect(await dispatch()).toBe("idle");
            expect(sentAttempts).toHaveLength(1);
            paused = true;

            const ingest = createOrganizationInvitationFeedbackIngress({
                db,
                settings,
                verifySignature: () => Promise.resolve(true),
            });
            const message = {
                eventType: eventKind === "complaint" ? "Complaint" : "Bounce",
                mail: {
                    timestamp: new Date().toISOString(),
                    messageId: "synthetic",
                    destination: [email.toUpperCase()],
                    sendingAccountId:
                        settings.ORGANIZATION_INVITATION_SES_ACCOUNT_ID,
                    tags: {
                        [invitationAttemptTag]: sentAttempts,
                        "ses:configuration-set": [
                            settings.ORGANIZATION_INVITATION_SES_CONFIGURATION_SET,
                        ],
                    },
                },
                bounce: {
                    bounceType:
                        eventKind === "temporary bounce"
                            ? "Transient"
                            : "Permanent",
                    bouncedRecipients: [{ emailAddress: email }],
                    timestamp: new Date().toISOString(),
                },
                complaint: {
                    complainedRecipients: [{ emailAddress: email }],
                    timestamp: new Date().toISOString(),
                },
            };
            const envelope = {
                Type: "Notification",
                TopicArn: settings.ORGANIZATION_INVITATION_SNS_TOPIC_ARN,
                MessageId: randomUUID(),
                Signature: "synthetic",
                SignatureVersion: "2",
                SigningCertURL:
                    "https://sns.eu-west-1.amazonaws.com/SimpleNotificationService-test.pem",
                Timestamp: new Date().toISOString(),
                Message: JSON.stringify(message),
            };
            await expect(
                ingest({
                    ...envelope,
                    TopicArn: `${envelope.TopicArn}-updates`,
                }),
            ).rejects.toMatchObject({ statusCode: 403 });
            const conflictingRecipient = {
                ...envelope,
                MessageId: randomUUID(),
                Message: JSON.stringify({
                    ...message,
                    mail: {
                        ...message.mail,
                        destination: ["other@example.org"],
                    },
                }),
            };
            if (eventKind !== "temporary bounce") {
                await expect(
                    ingest(conflictingRecipient),
                ).rejects.toMatchObject({ statusCode: 400 });
            }
            // The first notification arrives after the attempt digest was scrubbed.
            const attempts = schema.organizationInvitationEmailAttemptTable;
            await db.update(attempts).set({
                createdAt: sql`clock_timestamp() - interval '31 days'`,
            });
            await scrubOldOrganizationInvitationAttemptDigests(db);
            expect(await db.select().from(attempts)).toMatchObject([
                { recipientDigest: null },
            ]);
            if (eventKind !== "temporary bounce") {
                await expect(
                    ingest(conflictingRecipient),
                ).rejects.toMatchObject({ statusCode: 400 });
            }
            await ingest(envelope);
            const queuedFeedback = () =>
                db.select().from(organizationInvitationEmailFeedbackTable);
            const [queued] = await queuedFeedback();
            if (eventKind === "temporary bounce")
                expect(queued.recipientDigest).toBeNull();
            else expect(queued.recipientDigest).toMatch(/^[a-f0-9]{64}$/);
            expect(await applyNextOrganizationInvitationFeedback(db)).toBe(
                true,
            );
            await ingest(envelope);
            expect(await applyNextOrganizationInvitationFeedback(db)).toBe(
                false,
            );
            const expectSettled = async (invitationId: string) => {
                const rows = await db
                    .select()
                    .from(organizationInvitationTable)
                    .where(eq(organizationInvitationTable.id, invitationId));
                expect(rows).toMatchObject([
                    { nextDeliveryAt: null, status: "pending" },
                ]);
            };
            await expectSettled(offer.invitationId);
            expect(await queuedFeedback()).toMatchObject([
                { recipientDigest: null },
            ]);

            const other = await createOrganizationInvitation({
                db,
                userId: carol,
                organizationSlug: "b",
                email,
                role: "manager",
            });
            paused = false;
            const secondSend = await dispatchOrganizationInvitation({
                db,
                settings,
                isPaused: () => paused,
                send: ({ attemptId }) => {
                    sentAttempts.push(attemptId);
                    return Promise.resolve("accepted");
                },
            });
            expect(secondSend).toBe(
                eventKind === "temporary bounce" ? "accepted" : "skipped",
            );
            expect(sentAttempts).toHaveLength(
                eventKind === "temporary bounce" ? 2 : 1,
            );
            await expectSettled(other.invitationId);
        },
    );

    it("bounds retries and leaves both exhausted and rejected offers reviewable", async () => {
        const request = { db, userId: alice, organizationSlug: "a" };
        const offer = await createOrganizationInvitation({
            ...request,
            role: "admin",
            email: "retry@example.org",
        });
        const dispatch = async () =>
            await dispatchOrganizationInvitation({
                db,
                settings: invitationSesSettings,
                isPaused: () => false,
                send: ({ to }) =>
                    Promise.resolve(
                        to === "retry@example.org" ? "retryable" : "permanent",
                    ),
            });
        expect(await dispatch()).toBe("retryable");
        const rejected = await createOrganizationInvitation({
            ...request,
            role: "admin",
            email: "reject@example.org",
        });
        expect(await dispatch()).toBe("permanent");
        expect(await dispatch()).toBe("idle");
        for (const outcome of [
            "retryable",
            "retryable",
            "retryable",
            "exhausted",
        ]) {
            await db
                .update(organizationInvitationTable)
                .set({ nextDeliveryAt: new Date(0) })
                .where(eq(organizationInvitationTable.id, offer.invitationId));
            expect(await dispatch()).toBe(outcome);
        }
        expect(await dispatch()).toBe("idle");
        expect(
            await db
                .select({
                    id: organizationInvitationTable.id,
                    next: organizationInvitationTable.nextDeliveryAt,
                    attempts: organizationInvitationTable.deliveryAttempts,
                })
                .from(organizationInvitationTable),
        ).toEqual(
            expect.arrayContaining([
                { id: offer.invitationId, next: null, attempts: 5 },
                { id: rejected.invitationId, next: null, attempts: 1 },
            ]),
        );
        expect(await listPendingOrganizationInvitations(request)).toHaveLength(
            2,
        );
    });

    it("requires ownership rights in every organization only for shared creation", async () => {
        await db.insert(organizationMembershipTable).values({
            organizationId: 2,
            userId: bob,
            role: "admin",
        });
        const scope = { db, userId: bob };
        const { organizations } = await getManagedProjectCreationOptions({
            ...scope,
            displayLanguage: "en",
            baseImageServiceUrl: "https://images.example.org",
            mediaOrigin: "https://api.example.org",
        });
        expect(organizations).toMatchObject([
            {
                organizationSlugId: rosterOrganizationSlugId,
                canManageOwners: false,
            },
            { canManageOwners: true },
        ]);
        const ids = organizations.map((org) => org.organizationSlugId);
        const create = async (ownerOrganizationSlugIds: string[]) =>
            await createManagedProject({
                ...scope,
                googleCloudCredentials: undefined,
                request: Dto.createManagedProjectRequest.parse({
                    projectSlugId:
                        ownerOrganizationSlugIds.length > 1
                            ? "shared1"
                            : "single1",
                    projectTitle: "Youth consultation",
                    ownerOrganizationSlugIds,
                    participationMode: "guest",
                    emailUpdates: { enabled: false },
                    languageSettings: {
                        dynamicTranslationEnabled: false,
                        targetLanguageCodes: [],
                    },
                }),
            });
        await expect(create([rosterOrganizationSlugId])).resolves.toMatchObject(
            {
                projectSlugId: "single1",
            },
        );
        await expect(create(ids)).rejects.toMatchObject({ statusCode: 403 });
        await expect(create(ids.toReversed())).rejects.toMatchObject({
            statusCode: 403,
        });
        await db
            .update(organizationMembershipTable)
            .set({ role: "admin" })
            .where(
                and(
                    eq(organizationMembershipTable.organizationId, 1),
                    eq(organizationMembershipTable.userId, bob),
                ),
            );
        const shared = await create(ids);
        const owners = await db
            .select({ id: projectOrganizationOwnershipTable.organizationId })
            .from(projectOrganizationOwnershipTable)
            .where(
                eq(
                    projectOrganizationOwnershipTable.projectId,
                    shared.projectId,
                ),
            );
        expect(owners.map(({ id }) => id).sort()).toEqual([1, 2]);
    });

    it("shows the same first localized owner in project navigation and ownership", async () => {
        await db.insert(schema.organizationLocalizationTable).values([
            {
                organizationId: 1,
                languageCode: "fr",
                displayName: "Ville",
                description: "Ville",
            },
            {
                organizationId: 2,
                languageCode: "fr",
                displayName: "Conseil",
                description: "Conseil municipal",
            },
        ]);
        const scope = {
            db,
            userId: bob,
            displayLanguage: "fr",
            baseImageServiceUrl: "https://images.example.org",
            mediaOrigin: "https://api.example.org",
        } satisfies Parameters<typeof listProjectManagement>[0];
        const { projects } = await listProjectManagement(scope);
        const shared = projects.find((project) => project.title === "Shared");
        if (!shared) throw new Error("Missing shared project");
        const { owners } = await readManagedProjectOwnership({
            ...scope,
            projectSlugId: shared.projectSlugId,
        });
        expect(shared.managingOrganizationNames).toEqual(["Conseil", "Ville"]);
        expect(owners.map(({ name }) => name)).toEqual(
            shared.managingOrganizationNames,
        );
        expect(shared.managementOrganizationSlugIds).toEqual([
            rosterOrganizationSlugId,
        ]);
    });

    it("distinguishes an explicit owner preference from the same New project fallback", async () => {
        const scope = { db, userId: bob };
        expect(
            (
                await getManagedProjectCreationOptions({
                    ...scope,
                    displayLanguage: "en",
                    baseImageServiceUrl: "https://images.example.org",
                    mediaOrigin: "https://api.example.org",
                })
            ).defaultOwnerOrganizationSlugId,
        ).toBe(rosterOrganizationSlugId);
        expect(
            (await getManagedProjectOwnerPreference(scope))
                .preferredOrganizationSlugId,
        ).toBeUndefined();
        await setManagedProjectOwnerPreference({
            ...scope,
            organizationSlugId: rosterOrganizationSlugId,
        });
        expect(
            (await getManagedProjectOwnerPreference(scope))
                .preferredOrganizationSlugId,
        ).toBe(rosterOrganizationSlugId);
        expect(
            (await getManagedProjectOwnerPreference({ db, userId: alice }))
                .preferredOrganizationSlugId,
        ).toBeUndefined();
        await addUserOrganizationMapping({
            db,
            userId: alice,
            username: "bob",
            organizationName: "a",
            role: "moderator",
        });
        expect(
            (await getManagedProjectOwnerPreference(scope))
                .preferredOrganizationSlugId,
        ).toBeUndefined();
        await expect(
            setManagedProjectOwnerPreference({
                ...scope,
                organizationSlugId: rosterOrganizationSlugId,
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("prefills the first-created eligible organization when a preferred owner loses access", async () => {
        const scope = { db, userId: bob };
        await addUserOrganizationMapping({
            db,
            userId: carol,
            username: "bob",
            organizationName: "b",
            role: "manager",
        });
        expect(
            (await getProjectOwnerPreference(scope)).defaultOrganizationSlug,
        ).toBe("a");
        await setProjectOwnerPreference({ ...scope, organizationSlug: "b" });
        expect(
            (await getProjectOwnerPreference(scope)).defaultOrganizationSlug,
        ).toBe("b");
        await db
            .update(organizationTable)
            .set({ directoryVisibility: "unlisted" })
            .where(eq(organizationTable.slug, "b"));
        expect(
            (await getProjectOwnerPreference(scope)).defaultOrganizationSlug,
        ).toBe("a");
        await expect(
            setProjectOwnerPreference({ ...scope, organizationSlug: "b" }),
        ).rejects.toMatchObject({ statusCode: 403 });
        await db
            .update(organizationTable)
            .set({ directoryVisibility: "listed" })
            .where(eq(organizationTable.slug, "b"));
        await addUserOrganizationMapping({
            db,
            userId: carol,
            username: "bob",
            organizationName: "b",
            role: "moderator",
        });
        expect(await getProjectOwnerPreference(scope)).toMatchObject({
            defaultOrganizationSlug: "a",
            preferredOrganizationSlug: undefined,
            organizations: [{ slug: "a" }],
        });
        await expect(
            setProjectOwnerPreference({ ...scope, organizationSlug: "b" }),
        ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("backfills every unassigned historical role as admin without reviving memberships or overriding assigned roles", async () => {
        const backfill = await readFile(
            new URL(
                "../scripts/prepare-organization-role-backfill.sql",
                import.meta.url,
            ),
            "utf8",
        );
        await db.transaction(async (tx) => {
            await tx.execute(
                sql`ALTER TABLE organization_membership ALTER COLUMN role DROP NOT NULL`,
            );
            // This fixture deliberately exercises the historical nullable schema,
            // which the final canonical non-null role type cannot represent.
            await tx
                .update(organizationMembershipTable)
                .set({ role: sql`NULL` })
                .where(
                    inArray(organizationMembershipTable.userId, [alice, carol]),
                );
            await tx.insert(organizationMembershipTable).values({
                userId: bob,
                organizationId: 2,
                role: sql`NULL`,
                deletedAt: new Date(),
            });
            // Exercise the exact staged backfill source, not a reimplementation.
            await tx.execute(sql.raw(backfill));
            await tx.execute(sql.raw(backfill));
            await tx.execute(
                sql`ALTER TABLE organization_membership ALTER COLUMN role SET NOT NULL`,
            );
        });
        const rows = await db
            .select()
            .from(organizationMembershipTable)
            .orderBy(organizationMembershipTable.id);
        expect(rows.map((row) => row.role)).toEqual([
            "admin",
            "manager",
            "admin",
            "admin",
        ]);
        expect(rows.at(-1)?.deletedAt).not.toBeNull();
    });

    it.each(["demote", "soft-delete", "delete"])(
        "rejects removing the last admin by %s",
        async (operation) => {
            const member = eq(organizationMembershipTable.userId, alice);
            const mutation =
                operation === "delete"
                    ? db.delete(organizationMembershipTable).where(member)
                    : db
                          .update(organizationMembershipTable)
                          .set(
                              operation === "demote"
                                  ? { role: "manager" }
                                  : { deletedAt: new Date() },
                          )
                          .where(member);
            await expect(mutation).rejects.toSatisfy(
                hasConstraint("organization_active_admin_required"),
            );
        },
    );

    it("rejects account deletion when the account is the last active admin", async () => {
        await expect(
            db
                .update(userTable)
                .set({ isDeleted: true })
                .where(eq(userTable.id, alice)),
        ).rejects.toSatisfy(
            hasConstraint("organization_active_admin_required"),
        );
    });

    it("permits atomic admin handover, even when demotion is written first", async () => {
        await db.transaction(async (tx) => {
            await tx
                .update(organizationMembershipTable)
                .set({ role: "moderator" })
                .where(eq(organizationMembershipTable.userId, alice));
            await tx
                .update(organizationMembershipTable)
                .set({ role: "admin" })
                .where(eq(organizationMembershipTable.userId, bob));
        });
        await expect(
            db
                .update(userTable)
                .set({ isDeleted: true })
                .where(eq(userTable.id, alice)),
        ).resolves.toBeDefined();
    });

    it("requires an active account, not merely an admin-labelled membership", async () => {
        await db
            .update(userTable)
            .set({ isDeleted: true })
            .where(eq(userTable.id, bob));
        await db
            .update(organizationMembershipTable)
            .set({ role: "admin" })
            .where(eq(organizationMembershipTable.userId, bob));
        await expect(
            db
                .update(organizationMembershipTable)
                .set({ role: "manager" })
                .where(eq(organizationMembershipTable.userId, alice)),
        ).rejects.toSatisfy(
            hasConstraint("organization_active_admin_required"),
        );
    });

    it("requires deleting the exclusively owned project with its organization", async () => {
        await expect(
            db
                .update(organizationTable)
                .set({ deletedAt: new Date() })
                .where(eq(organizationTable.id, 1)),
        ).rejects.toSatisfy(hasConstraint("project_active_owner_required"));
        await db.transaction(async (tx) => {
            await tx
                .update(organizationTable)
                .set({ deletedAt: new Date() })
                .where(eq(organizationTable.id, 1));
            await tx
                .update(organizationMembershipTable)
                .set({ deletedAt: new Date() })
                .where(eq(organizationMembershipTable.organizationId, 1));
            await tx
                .update(projectTable)
                .set({ deletedAt: new Date() })
                .where(eq(projectTable.id, 2));
        });
    });

    it("allows removing one co-owner, but never the last owner", async () => {
        const remove = (organizationId: number) =>
            db
                .update(projectOrganizationOwnershipTable)
                .set({ deletedAt: new Date() })
                .where(
                    and(
                        eq(projectOrganizationOwnershipTable.projectId, 1),
                        eq(
                            projectOrganizationOwnershipTable.organizationId,
                            organizationId,
                        ),
                    ),
                );
        await remove(1);
        await expect(remove(2)).rejects.toSatisfy(
            hasConstraint("project_active_owner_required"),
        );
    });

    it("rejects creating or restoring organizations and projects without an admin or owner", async () => {
        const orphan = { ...organization, slug: "orphan" };
        const project = {
            slug: "orphan",
            title: "Orphan",
            directoryVisibility: "listed",
        } satisfies typeof projectTable.$inferInsert;
        const missingAdmin = hasConstraint(
            "organization_active_admin_required",
        );
        const missingOwner = hasConstraint("project_active_owner_required");
        await expect(
            db.insert(organizationTable).values(orphan),
        ).rejects.toSatisfy(missingAdmin);
        await expect(db.insert(projectTable).values(project)).rejects.toSatisfy(
            missingOwner,
        );
        const deletedAt = new Date();
        await db.insert(organizationTable).values({ ...orphan, deletedAt });
        await db.insert(projectTable).values({ ...project, deletedAt });
        await expect(
            db
                .update(organizationTable)
                .set({ deletedAt: null })
                .where(eq(organizationTable.slug, "orphan")),
        ).rejects.toSatisfy(missingAdmin);
        await expect(
            db
                .update(projectTable)
                .set({ deletedAt: null })
                .where(eq(projectTable.slug, "orphan")),
        ).rejects.toSatisfy(missingOwner);
    });

    it.each(["read committed", "repeatable read"] as const)(
        "prevents concurrent last-admin removals under %s",
        async (isolation) => {
            await db
                .update(organizationMembershipTable)
                .set({ role: "admin" })
                .where(eq(organizationMembershipTable.userId, bob));
            const outcomes = await Promise.allSettled(
                [alice, bob].map((userId) =>
                    db.transaction(
                        async (tx) => {
                            await tx
                                .update(organizationMembershipTable)
                                .set({ role: "moderator" })
                                .where(
                                    eq(
                                        organizationMembershipTable.userId,
                                        userId,
                                    ),
                                );
                        },
                        { isolationLevel: isolation },
                    ),
                ),
            );
            expect(
                outcomes.filter((outcome) => outcome.status === "fulfilled"),
            ).toHaveLength(1);
            expect(await activeAdmins()).toHaveLength(1);
        },
    );

    function activeAdmins() {
        return db
            .select({ userId: organizationMembershipTable.userId })
            .from(organizationMembershipTable)
            .innerJoin(
                userTable,
                eq(userTable.id, organizationMembershipTable.userId),
            )
            .where(
                and(
                    eq(organizationMembershipTable.organizationId, 1),
                    eq(organizationMembershipTable.role, "admin"),
                    isNull(organizationMembershipTable.deletedAt),
                    eq(userTable.isDeleted, false),
                ),
            );
    }

    it("prevents concurrent co-owner organization deletions", async () => {
        await db
            .update(projectTable)
            .set({ deletedAt: new Date() })
            .where(eq(projectTable.id, 2));
        const outcomes = await Promise.allSettled(
            [1, 2].map(async (id) => {
                await db
                    .update(organizationTable)
                    .set({ deletedAt: new Date() })
                    .where(eq(organizationTable.id, id));
            }),
        );
        expect(
            outcomes.filter((outcome) => outcome.status === "fulfilled"),
        ).toHaveLength(1);
    });

    it.each(["demote", "remove"] as const)(
        "serializes valid concurrent service membership changes without lock upgrades (%s)",
        async (operation) => {
            await db
                .update(organizationMembershipTable)
                .set({ role: "admin" })
                .where(eq(organizationMembershipTable.userId, bob));
            await db
                .insert(organizationMembershipTable)
                .values({ userId: carol, organizationId: 1, role: "admin" });
            await Promise.all(
                ["alice", "bob"].map((username) => {
                    const scope = {
                        db,
                        userId: carol,
                        username,
                        organizationName: "a",
                    };
                    return operation === "demote"
                        ? addUserOrganizationMapping({
                              ...scope,
                              role: "moderator",
                          })
                        : removeUserOrganizationMapping(scope);
                }),
            );
            expect(await activeAdmins()).toEqual([{ userId: carol }]);
        },
    );

    it("locks removed and retained ownership parents before project work without SHARE upgrades", async () => {
        await db
            .insert(projectOrganizationOwnershipTable)
            .values({ projectId: 2, organizationId: 2 });
        await Promise.all(
            [1, 2].map(async (projectId) => {
                await db.transaction(async (tx) => {
                    expect(
                        await lockListedProjectOrganizations({
                            db: tx,
                            projectId,
                            organizationIds: [2],
                        }),
                    ).toBe(true);
                    await tx
                        .update(projectOrganizationOwnershipTable)
                        .set({ deletedAt: new Date() })
                        .where(
                            and(
                                eq(
                                    projectOrganizationOwnershipTable.projectId,
                                    projectId,
                                ),
                                eq(
                                    projectOrganizationOwnershipTable.organizationId,
                                    1,
                                ),
                            ),
                        );
                });
            }),
        );
        const remaining = await db
            .select({
                organizationId:
                    projectOrganizationOwnershipTable.organizationId,
            })
            .from(projectOrganizationOwnershipTable)
            .where(isNull(projectOrganizationOwnershipTable.deletedAt))
            .orderBy(projectOrganizationOwnershipTable.projectId);
        expect(remaining.map((row) => row.organizationId)).toEqual([2, 2]);
    });

    it("combines co-owner capabilities without granting access to the other organization", async () => {
        const scope = {
            db,
            userId: bob,
            projectSlug: "shared",
            capability: "project_delete",
        } as const;
        await expect(
            requireProjectCapabilityBySlug(scope),
        ).rejects.toMatchObject({ statusCode: 403 });
        await expect(
            requireOrganizationCapability({
                db,
                userId: bob,
                organizationSlug: "b",
                capability: "organization_manage_members",
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
        await db
            .insert(organizationMembershipTable)
            .values({ userId: bob, organizationId: 2, role: "admin" });
        expect(
            (await requireProjectCapabilityBySlug(scope)).has("project_delete"),
        ).toBe(true);
    });

    it("lets managers read restricted data without granting deletion", async () => {
        await addActivity();
        const view = () =>
            getConversationViewAccessLevelForConversation({
                db,
                userId: bob,
                projectId: 1,
            });
        const survey = {
            db,
            userId: bob,
            conversationSlugId: "activity",
            capability: "conversation_view_restricted_survey",
        } as const;
        const documents = {
            db,
            userId: bob,
            projectSlug: "shared",
            capability: "project_view_restricted_documents",
        } as const;
        expect(await view()).toBe("owner");
        expect(
            await hasConversationCapabilityBySlug({
                ...survey,
                capability: "conversation_edit",
            }),
        ).toBe(true);
        expect(
            await hasConversationCapabilityBySlug({
                ...survey,
                capability: "conversation_delete",
            }),
        ).toBe(false);
        expect(await hasConversationCapabilityBySlug(survey)).toBe(true);
        expect(
            (await requireProjectCapabilityBySlug(documents)).has(
                documents.capability,
            ),
        ).toBe(true);
        await db
            .update(organizationMembershipTable)
            .set({ role: "moderator" })
            .where(eq(organizationMembershipTable.userId, bob));
        expect(await view()).toBe("public");
        expect(await hasConversationCapabilityBySlug(survey)).toBe(false);
        await expect(
            requireProjectCapabilityBySlug(documents),
        ).rejects.toMatchObject({ statusCode: 403 });
        expect(
            await hasConversationCapabilityBySlug({
                ...survey,
                userId: undefined,
            }),
        ).toBe(false);
    });

    it("authorizes personal authorship separately from organization seed management", async () => {
        const conversationId = await addActivity();
        await db.insert(opinionTable).values([
            {
                slugId: "personal",
                conversationId,
                authorId: bob,
                isSeed: false,
            },
            { slugId: "seed", conversationId, authorId: alice, isSeed: true },
        ]);
        const personal = { db, userId: bob, opinionSlugId: "personal" };
        const seed = { db, userId: bob, opinionSlugId: "seed" };
        await expect(
            requireOpinionManagement(personal),
        ).resolves.toBeUndefined();
        await expect(
            requireOpinionManagement({ ...personal, userId: alice }),
        ).rejects.toMatchObject({ statusCode: 403 });
        await expect(requireOpinionManagement(seed)).resolves.toBeUndefined();
        await db
            .update(organizationMembershipTable)
            .set({ role: "moderator" })
            .where(eq(organizationMembershipTable.userId, bob));
        await expect(requireOpinionManagement(seed)).rejects.toMatchObject({
            statusCode: 403,
        });
    });

    it("lets managers edit shared projects without changing their owners and revokes access on demotion", async () => {
        const access = await getManagementAccess({ db, userId: bob });
        expect(access.organizations).toEqual([
            { slug: "a", name: "Organization", role: "manager" },
        ]);
        expect(access.permissions).toEqual({
            canManageOrganizations: false,
            canManageProjects: true,
            canCreateProjects: true,
            canCreateOrganizations: false,
            canManagePremiumEntitlements: false,
        });
        const scope = {
            db,
            userId: bob,
            projectSlug: "shared",
            capability: "project_update",
        } as const;
        await expect(
            requireProjectCapabilityBySlug({
                ...scope,
                ownerOrganizationSlugs: ["a"],
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
        const capabilities = await requireProjectCapabilityBySlug({
            ...scope,
            ownerOrganizationSlugs: ["b", "a"],
        });
        expect(getProjectManagementPermissions(capabilities)).toEqual({
            canUpdate: true,
            canDelete: false,
            canManageOwners: false,
            canConfigureEmailUpdates: true,
            canViewRestrictedDocuments: true,
        });
        await db
            .update(organizationMembershipTable)
            .set({ role: "moderator" })
            .where(eq(organizationMembershipTable.userId, bob));
        expect(
            (await getManagementAccess({ db, userId: bob })).permissions
                .canManageProjects,
        ).toBe(false);
    });

    it("preserves Agora-team tools independently of organization memberships", async () => {
        await db
            .update(userTable)
            .set({ isSiteOrgAdmin: true })
            .where(eq(userTable.id, bob));
        expect(
            (await getManagementAccess({ db, userId: bob })).permissions,
        ).toEqual({
            canManageOrganizations: true,
            canManageProjects: true,
            canCreateProjects: true,
            canCreateOrganizations: true,
            canManagePremiumEntitlements: true,
        });
    });
});
