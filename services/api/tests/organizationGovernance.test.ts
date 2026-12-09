import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { pushSchema } from "drizzle-kit/api-postgres";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../src/shared-backend/schema.js";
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
    getGovernanceConstraint,
    type GovernanceConstraint,
} from "../src/service/organizationIntegrity.js";
import { lockListedProjectOrganizations } from "../src/service/projectOwnership.js";
import {
    emailTable,
    organizationInvitationTable,
    organizationMembershipTable,
    projectOrganizationOwnershipTable,
    userTable,
    organizationTable,
    projectTable,
    conversationTable,
    opinionTable,
    polisConversationConfigTable,
} from "../src/shared-backend/schema.js";
import { and, eq, isNull, inArray, sql } from "drizzle-orm";
import { getProjectCapabilitiesById } from "../src/service/projectAccess.js";
import { getConversationViewAccessLevelForConversation } from "../src/service/conversationAccess.js";
import {
    addUserOrganizationMapping,
    removeUserOrganizationMapping,
} from "../src/service/administrator/organization.js";
import {
    requireOrganizationCapability,
    requireProjectCapabilityBySlug,
    hasConversationCapabilityBySlug,
    requireOpinionManagement,
    getManagementAccess,
    getProjectManagementPermissions,
} from "../src/service/organizationAuthorization.js";
import {
    createOrganizationInvitation,
    getOrganizationInvitationReview,
    listPendingOrganizationInvitations,
    expireOrganizationInvitations,
    requestOrganizationInvitationResend,
    listRecipientOrganizationInvitations,
    respondToOrganizationInvitation,
    revokeOrganizationInvitation,
} from "../src/service/organizationInvitations.js";
import { listOrganizationMemberRoster } from "../src/service/organizationMemberRoster.js";
import { deliverNextOrganizationInvitation } from "../src/service/organizationInvitationEmail.js";
import {
    getProjectOwnerPreference,
    setProjectOwnerPreference,
} from "../src/service/projectOwnerPreference.js";

function hasConstraint(constraint: GovernanceConstraint) {
    return (error: unknown) => getGovernanceConstraint(error) === constraint;
}

describe("organization roles and PostgreSQL governance integrity", () => {
    let container: StartedTestContainer | undefined;
    let client: postgres.Sql;
    let db: PostgresJsDatabase;
    const alice = randomUUID();
    const bob = randomUUID();
    const carol = randomUUID();

    beforeAll(async () => {
        container = await new GenericContainer("postgres:16-alpine")
            .withEnvironment({
                POSTGRES_USER: "postgres",
                POSTGRES_PASSWORD: "postgres",
                POSTGRES_DB: "governance",
            })
            .withExposedPorts(5432)
            .start();
        const connection = {
            host: container.getHost(),
            port: container.getMappedPort(5432),
            user: "postgres",
            password: "postgres",
            database: "governance",
        };
        client = postgres({ ...connection, max: 5, onnotice: () => undefined });
        db = drizzle({ client });
        // Only this disposable database receives the canonical schema/trigger contract.
        const pool = new Pool(connection);
        try {
            await (
                await pushSchema(schema, drizzlePg({ client: pool }))
            ).apply();
        } finally {
            await pool.end();
        }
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
        await client`TRUNCATE opinion, conversation, project_organization_ownership, project, organization_membership, organization, "user" RESTART IDENTITY CASCADE`;
        await db.transaction(async (tx) => {
            await tx.insert(userTable).values([
                { id: alice, username: "alice" },
                { id: bob, username: "bob" },
                { id: carol, username: "carol" },
            ]);
            await tx
                .insert(organizationTable)
                .overridingSystemValue()
                .values([
                    {
                        id: 1,
                        slug: "a",
                        displayName: "Organization",
                        defaultLanguageCode: "en",
                        directoryVisibility: "listed",
                        isFullImagePath: false,
                    },
                    {
                        id: 2,
                        slug: "b",
                        displayName: "Organization",
                        defaultLanguageCode: "en",
                        directoryVisibility: "listed",
                        isFullImagePath: false,
                    },
                ]);
            await tx.insert(organizationMembershipTable).values([
                { userId: alice, organizationId: 1, role: "admin" },
                { userId: bob, organizationId: 1, role: "manager" },
                { userId: carol, organizationId: 2, role: "admin" },
            ]);
            await tx
                .insert(projectTable)
                .overridingSystemValue()
                .values([
                    {
                        id: 1,
                        slug: "shared",
                        title: "Shared",
                        directoryVisibility: "listed",
                    },
                    {
                        id: 2,
                        slug: "a-only",
                        title: "A",
                        directoryVisibility: "listed",
                    },
                ]);
            await tx.insert(projectOrganizationOwnershipTable).values([
                { projectId: 1, organizationId: 1 },
                { projectId: 1, organizationId: 2 },
                { projectId: 2, organizationId: 1 },
            ]);
            const configs = await tx
                .insert(polisConversationConfigTable)
                .values({})
                .returning({ id: polisConversationConfigTable.id });
            const config = configs.at(0);
            if (config === undefined) throw new Error("Missing Polis fixture");
            await tx.insert(conversationTable).overridingSystemValue().values({
                id: 1,
                slugId: "activity",
                projectId: 1,
                polisConfigId: config.id,
            });
            await tx
                .insert(opinionTable)
                .overridingSystemValue()
                .values([
                    {
                        id: 1,
                        slugId: "personal",
                        conversationId: 1,
                        authorId: bob,
                        isSeed: false,
                    },
                    {
                        id: 2,
                        slugId: "seed",
                        conversationId: 1,
                        authorId: alice,
                        isSeed: true,
                    },
                ]);
        });
    });

    afterAll(async () => {
        if (client !== undefined) await client.end();
        if (container !== undefined) await container.stop();
    });

    it("shares only the accepted address with active members of this organization", async () => {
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
        const { invitationId } = results[0];
        expect(results.map((result) => result.invitationId)).toEqual([
            invitationId,
            invitationId,
        ]);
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
        await expect(
            listOrganizationMemberRoster({
                db,
                userId: carol,
                organizationSlug: "a",
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
        await expect(
            createOrganizationInvitation({ ...request, userId: bob }),
        ).rejects.toMatchObject({ statusCode: 403 });
        await expect(
            revokeOrganizationInvitation({
                ...request,
                userId: bob,
                invitationId,
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
        const accept = () =>
            respondToOrganizationInvitation({
                db,
                userId: carol,
                invitationId,
                decision: "accept",
            });
        await Promise.all([accept(), accept()]);
        expect(
            await getOrganizationInvitationReview({
                db,
                userId: carol,
                invitationId,
            }),
        ).toEqual({ status: "accepted", organizationSlug: "a" });
        expect(
            await getOrganizationInvitationReview({
                db,
                userId: bob,
                invitationId,
            }),
        ).toEqual({ status: "unavailable" });
        expect(
            await listRecipientOrganizationInvitations({ db, userId: carol }),
        ).toEqual([]);
        for (const userId of [alice, bob, carol]) {
            expect(
                await listOrganizationMemberRoster({
                    db,
                    userId,
                    organizationSlug: "a",
                }),
            ).toEqual([
                { username: "alice", role: "admin", email: undefined },
                { username: "bob", role: "manager", email: undefined },
                {
                    username: "carol",
                    role: "moderator",
                    email: "carol@example.org",
                },
            ]);
        }
        await removeUserOrganizationMapping({
            db,
            username: "carol",
            organizationName: "a",
        });
        await expect(accept()).rejects.toMatchObject({ statusCode: 404 });
        await expect(
            listOrganizationMemberRoster({
                db,
                userId: carol,
                organizationSlug: "a",
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("does not grant access through declined, expired or revoked invitations", async () => {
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
        ({ invitationId } = await createOrganizationInvitation(request));
        await db
            .update(organizationInvitationTable)
            .set({ createdAt: new Date(0), expiresAt: new Date(1000) })
            .where(eq(organizationInvitationTable.id, invitationId));
        await expect(accept()).rejects.toMatchObject({ statusCode: 404 });
        expect(await expireOrganizationInvitations({ db })).toBe(1);
        expect(
            await db
                .select({
                    status: organizationInvitationTable.status,
                    email: organizationInvitationTable.recipientEmail,
                    nextDeliveryAt: organizationInvitationTable.nextDeliveryAt,
                })
                .from(organizationInvitationTable)
                .where(eq(organizationInvitationTable.id, invitationId)),
        ).toEqual([{ status: "expired", email: null, nextDeliveryAt: null }]);
        ({ invitationId } = await createOrganizationInvitation(request));
        expect(
            await revokeOrganizationInvitation({ ...request, invitationId }),
        ).toBe(true);
        await expect(accept()).rejects.toMatchObject({ statusCode: 404 });
        expect(
            await db
                .select({ email: organizationInvitationTable.recipientEmail })
                .from(organizationInvitationTable),
        ).toEqual([{ email: null }, { email: null }, { email: null }]);
    });

    it("revokes offers to recovery-reserved addresses on removal, but leaves released addresses alone", async () => {
        const request = {
            db,
            userId: alice,
            organizationSlug: "a",
            role: "manager",
        } as const;
        const reserved = "reserved@example.org";
        const released = "released@example.org";
        await db.insert(emailTable).values([
            {
                userId: bob,
                email: reserved,
                type: "primary",
                isDeleted: true,
                reservedForRecovery: true,
            },
            {
                userId: bob,
                email: released,
                type: "backup",
                isDeleted: true,
                reservedForRecovery: false,
            },
            { userId: carol, email: released, type: "primary" },
        ]);
        await createOrganizationInvitation({ ...request, email: reserved });
        await createOrganizationInvitation({ ...request, email: released });
        await removeUserOrganizationMapping({
            db,
            username: "bob",
            organizationName: "a",
        });
        expect(await listPendingOrganizationInvitations(request)).toMatchObject(
            [{ email: released }],
        );
    });

    it("rechecks the inviter's role after waiting for a demotion to commit", async () => {
        await addUserOrganizationMapping({
            db,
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
        const { issuance } = await client.begin(async (tx) => {
            await tx`UPDATE organization_membership SET role='moderator' WHERE organization_id=1 AND user_id=${bob}`;
            const issuance = Promise.allSettled([
                createOrganizationInvitation(request),
            ]);
            await vi.waitFor(
                async () => {
                    const [wait] =
                        await tx`SELECT EXISTS (SELECT FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS blocked`;
                    expect(wait.blocked).toBe(true);
                },
                { timeout: 3000 },
            );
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
                recipientEmail: `sample-${i}@example.org`,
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
                recipientEmail: `later-${i}@example.org`,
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

    it("claims a single email, retries temporary failure, and reuses the same review link for a resend", async () => {
        const request = { db, userId: alice, organizationSlug: "a" };
        const { invitationId } = await createOrganizationInvitation({
            ...request,
            role: "manager",
            email: "taylor@example.org",
        });
        const frontendOrigin = new URL("https://ui.example.org");
        await expect(
            deliverNextOrganizationInvitation({
                db,
                frontendOrigin,
                deliver: async () => {
                    throw new Error("offline");
                },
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
            `https://ui.example.org/invitations/${invitationId}`,
        );
        expect(
            await requestOrganizationInvitationResend({
                ...request,
                invitationId,
            }),
        ).toBe(false);
        await db
            .update(organizationInvitationTable)
            .set({ lastSentAt: new Date(0) })
            .where(eq(organizationInvitationTable.id, invitationId));
        expect(
            await requestOrganizationInvitationResend({
                ...request,
                invitationId,
            }),
        ).toBe(true);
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
            await db
                .select({
                    status: organizationInvitationTable.status,
                    email: organizationInvitationTable.recipientEmail,
                    next: organizationInvitationTable.nextDeliveryAt,
                    lease: organizationInvitationTable.deliveryLeaseToken,
                })
                .from(organizationInvitationTable),
        ).toEqual([
            { status: "revoked", email: null, next: null, lease: null },
        ]);
    });

    it("prefills the first-created eligible organization when a preferred owner loses access", async () => {
        const scope = { db, userId: bob };
        await addUserOrganizationMapping({
            db,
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

    it("rejects an active organization without an admin at the database boundary", async () => {
        await expect(
            db.insert(organizationTable).overridingSystemValue().values({
                id: 3,
                slug: "orphan",
                displayName: "Orphan",
                defaultLanguageCode: "en",
                directoryVisibility: "listed",
                isFullImagePath: false,
            }),
        ).rejects.toSatisfy(
            hasConstraint("organization_active_admin_required"),
        );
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
            const mutation =
                operation === "demote"
                    ? db
                          .update(organizationMembershipTable)
                          .set({ role: "manager" })
                          .where(eq(organizationMembershipTable.userId, alice))
                    : operation === "soft-delete"
                      ? db
                            .update(organizationMembershipTable)
                            .set({ deletedAt: new Date() })
                            .where(
                                eq(organizationMembershipTable.userId, alice),
                            )
                      : db
                            .delete(organizationMembershipTable)
                            .where(
                                eq(organizationMembershipTable.userId, alice),
                            );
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

    it("permits deleting the organization and its exclusively owned project together", async () => {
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

    it("rejects an ownerless new project", async () => {
        await expect(
            db.insert(projectTable).overridingSystemValue().values({
                id: 3,
                slug: "orphan",
                title: "Orphan",
                directoryVisibility: "listed",
            }),
        ).rejects.toSatisfy(hasConstraint("project_active_owner_required"));
    });

    it("allows removing one co-owner, but never the last owner", async () => {
        await db
            .update(projectOrganizationOwnershipTable)
            .set({ deletedAt: new Date() })
            .where(
                and(
                    eq(projectOrganizationOwnershipTable.projectId, 1),
                    eq(projectOrganizationOwnershipTable.organizationId, 1),
                ),
            );
        await expect(
            db
                .update(projectOrganizationOwnershipTable)
                .set({ deletedAt: new Date() })
                .where(
                    and(
                        eq(projectOrganizationOwnershipTable.projectId, 1),
                        eq(projectOrganizationOwnershipTable.organizationId, 2),
                    ),
                ),
        ).rejects.toSatisfy(hasConstraint("project_active_owner_required"));
    });

    it("rejects deleting an organization that is the only active owner", async () => {
        await expect(
            db
                .update(organizationTable)
                .set({ deletedAt: new Date() })
                .where(eq(organizationTable.id, 1)),
        ).rejects.toSatisfy(hasConstraint("project_active_owner_required"));
    });

    it("rejects restoring organizations/projects without restoring their required relationships", async () => {
        await db.transaction(async (tx) => {
            await tx.insert(organizationTable).overridingSystemValue().values({
                id: 3,
                slug: "deleted",
                displayName: "Deleted",
                defaultLanguageCode: "en",
                deletedAt: new Date(),
                directoryVisibility: "listed",
                isFullImagePath: false,
            });
            await tx.insert(projectTable).overridingSystemValue().values({
                id: 3,
                slug: "deleted",
                title: "Deleted",
                deletedAt: new Date(),
                directoryVisibility: "listed",
            });
        });
        await expect(
            db
                .update(organizationTable)
                .set({ deletedAt: null })
                .where(eq(organizationTable.id, 3)),
        ).rejects.toSatisfy(
            hasConstraint("organization_active_admin_required"),
        );
        await expect(
            db
                .update(projectTable)
                .set({ deletedAt: null })
                .where(eq(projectTable.id, 3)),
        ).rejects.toSatisfy(hasConstraint("project_active_owner_required"));
    });

    it.each(["read committed", "repeatable read"] as const)(
        "prevents concurrent last-admin removals under %s",
        async (isolation) => {
            await db
                .update(organizationMembershipTable)
                .set({ role: "admin" })
                .where(eq(organizationMembershipTable.userId, bob));
            const outcomes = await Promise.allSettled(
                [alice, bob].map(async (userId) => {
                    await db.transaction(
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
                    );
                }),
            );
            expect(
                outcomes.filter((outcome) => outcome.status === "fulfilled"),
            ).toHaveLength(1);
            const admins = await db
                .select({ id: organizationMembershipTable.id })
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
            expect(admins).toHaveLength(1);
        },
    );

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
            const db = drizzle({ client });
            await db
                .update(organizationMembershipTable)
                .set({ role: "admin" })
                .where(eq(organizationMembershipTable.userId, bob));
            await db
                .insert(organizationMembershipTable)
                .values({ userId: carol, organizationId: 1, role: "admin" });
            await Promise.all(
                ["alice", "bob"].map(async (username) => {
                    if (operation === "demote") {
                        await addUserOrganizationMapping({
                            db,
                            username,
                            organizationName: "a",
                            role: "moderator",
                        });
                    } else {
                        await removeUserOrganizationMapping({
                            db,
                            username,
                            organizationName: "a",
                        });
                    }
                }),
            );
            const admins = await db
                .select({ userId: organizationMembershipTable.userId })
                .from(organizationMembershipTable)
                .where(
                    and(
                        eq(organizationMembershipTable.organizationId, 1),
                        eq(organizationMembershipTable.role, "admin"),
                        isNull(organizationMembershipTable.deletedAt),
                    ),
                );
            expect(admins.map((row) => row.userId)).toEqual([carol]);
        },
    );

    it("locks removed and retained ownership parents before project work without SHARE upgrades", async () => {
        const db = drizzle({ client });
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
        const db = drizzle({ client });
        const capabilities = await getProjectCapabilitiesById({
            db,
            userId: bob,
            projectIds: [1],
            requestedCapabilities: [
                "conversation_edit",
                "conversation_delete",
                "conversation_view_restricted_survey",
            ],
        });
        expect(capabilities.get(1)).toEqual(
            new Set([
                "conversation_edit",
                "conversation_view_restricted_survey",
            ]),
        );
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
            (
                await requireProjectCapabilityBySlug({
                    db,
                    userId: bob,
                    projectSlug: "shared",
                    capability: "project_delete",
                })
            ).has("project_delete"),
        ).toBe(true);
    });

    it("allows managers to edit a co-owned project without letting them change its owners", async () => {
        const db = drizzle({ client });
        expect(
            (
                await requireProjectCapabilityBySlug({
                    db,
                    userId: bob,
                    projectSlug: "shared",
                    capability: "project_update",
                    ownerOrganizationSlugs: ["b", "a"],
                })
            ).has("project_manage_owner_organizations"),
        ).toBe(false);
        await expect(
            requireProjectCapabilityBySlug({
                db,
                userId: bob,
                projectSlug: "shared",
                capability: "project_update",
                ownerOrganizationSlugs: ["a"],
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("lets managers read restricted data without granting deletion", async () => {
        const db = drizzle({ client });
        expect(
            await getConversationViewAccessLevelForConversation({
                db,
                userId: bob,
                projectId: 1,
            }),
        ).toBe("owner");
        await expect(
            hasConversationCapabilityBySlug({
                db,
                userId: bob,
                conversationSlugId: "activity",
                capability: "conversation_edit",
            }),
        ).resolves.toBe(true);
        await expect(
            hasConversationCapabilityBySlug({
                db,
                userId: bob,
                conversationSlugId: "activity",
                capability: "conversation_delete",
            }),
        ).resolves.toBe(false);
        await expect(
            hasConversationCapabilityBySlug({
                db,
                userId: bob,
                conversationSlugId: "activity",
                capability: "conversation_view_restricted_survey",
            }),
        ).resolves.toBe(true);
        expect(
            (
                await requireProjectCapabilityBySlug({
                    db,
                    userId: bob,
                    projectSlug: "shared",
                    capability: "project_view_restricted_documents",
                })
            ).has("project_view_restricted_documents"),
        ).toBe(true);
        await db
            .update(organizationMembershipTable)
            .set({ role: "moderator" })
            .where(eq(organizationMembershipTable.userId, bob));
        expect(
            await getConversationViewAccessLevelForConversation({
                db,
                userId: bob,
                projectId: 1,
            }),
        ).toBe("public");
        await expect(
            hasConversationCapabilityBySlug({
                db,
                userId: bob,
                conversationSlugId: "activity",
                capability: "conversation_view_restricted_survey",
            }),
        ).resolves.toBe(false);
        await expect(
            requireProjectCapabilityBySlug({
                db,
                userId: bob,
                projectSlug: "shared",
                capability: "project_view_restricted_documents",
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
        await expect(
            hasConversationCapabilityBySlug({
                db,
                userId: undefined,
                conversationSlugId: "activity",
                capability: "conversation_view_restricted_survey",
            }),
        ).resolves.toBe(false);
    });

    it("authorizes personal authorship separately from organization seed management", async () => {
        const db = drizzle({ client });
        await expect(
            requireOpinionManagement({
                db,
                userId: bob,
                opinionSlugId: "personal",
            }),
        ).resolves.toBeUndefined();
        await expect(
            requireOpinionManagement({
                db,
                userId: alice,
                opinionSlugId: "personal",
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
        await expect(
            requireOpinionManagement({
                db,
                userId: bob,
                opinionSlugId: "seed",
            }),
        ).resolves.toBeUndefined();
        await db
            .update(organizationMembershipTable)
            .set({ role: "moderator" })
            .where(eq(organizationMembershipTable.userId, bob));
        await expect(
            requireOpinionManagement({
                db,
                userId: bob,
                opinionSlugId: "seed",
            }),
        ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("maps wrapped database constraint errors without exposing arbitrary database messages", () => {
        expect(
            getGovernanceConstraint(
                new Error("query failed", {
                    cause: {
                        code: "23514",
                        constraint_name: "organization_active_admin_required",
                    },
                }),
            ),
        ).toBe("organization_active_admin_required");
        expect(
            getGovernanceConstraint({
                code: "23514",
                constraint_name: "unrelated",
                message: "private",
            }),
        ).toBeUndefined();
    });

    it("returns scoped navigation and resource permissions instead of requiring frontend role rules", async () => {
        const db = drizzle({ client });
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
        const capabilities = await requireProjectCapabilityBySlug({
            db,
            userId: bob,
            projectSlug: "shared",
            capability: "project_update",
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
            (
                await getManagementAccess({
                    db: drizzle({ client }),
                    userId: bob,
                })
            ).permissions,
        ).toEqual({
            canManageOrganizations: true,
            canManageProjects: true,
            canCreateProjects: true,
            canCreateOrganizations: true,
            canManagePremiumEntitlements: true,
        });
    });
});
