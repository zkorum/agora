import { eq, sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
    organizationMembershipTable,
    organizationTable,
    projectContactTable,
    projectOrganizationOwnershipTable,
    projectTable,
    userTable,
} from "../src/shared-backend/schema.js";
import {
    hasProjectParticipantContactEmail,
    lockConversationCreateTarget,
    lockProjectParticipantContactEmail,
} from "../src/service/projectAccess.js";
import { lockConversationEmailUpdateProject } from "../src/service/conversationEmailUpdateProjectLock.js";
import { hasScopedProjectCapability } from "../src/service/organizationAuthorization.js";
import { readDbFixtureSql } from "./dbFixture.js";
import { createTestPostgres } from "./testPostgres.js";

process.env.TESTCONTAINERS_RYUK_DISABLED ??= "true";

const USER_ID = "00000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-08-26T12:00:00.000Z");

describe("conversation Email Update creation authorization", () => {
    const pg = createTestPostgres();
    let db: PostgresJsDatabase;
    let organizationId: number;
    let projectId: number;
    let contactId: number;

    beforeAll(async () => {
        const { client } = await pg.start({ max: 8 });
        db = drizzle({ client });
        await db.execute(
            sql.raw(
                readDbFixtureSql(
                    "conversation-email-update-creation-authorization.sql",
                ),
            ),
        );
    }, 120_000);

    afterAll(pg.stop, 120_000);

    beforeEach(async () => {
        await db.delete(projectContactTable);
        await db.delete(projectOrganizationOwnershipTable);
        await db.delete(projectTable);
        await db.delete(organizationMembershipTable);
        await db.delete(organizationTable);
        await db.delete(userTable);
        await seedAuthorizedProject();
    });

    async function seedAuthorizedProject(): Promise<void> {
        await db.insert(userTable).values({ id: USER_ID, username: "author" });
        const organizations = await db
            .insert(organizationTable)
            .values({
                slug: "test-organization",
                displayName: "Test Organization",
                defaultLanguageCode: "en",
                directoryVisibility: "listed",
                isFullImagePath: false,
            })
            .returning({ id: organizationTable.id });
        const organization = organizations.at(0);
        if (organization === undefined) {
            throw new Error("Failed to seed organization");
        }
        organizationId = organization.id;
        await db.insert(organizationMembershipTable).values({
            userId: USER_ID,
            organizationId: organization.id,
            role: "admin",
        });
        const projects = await db
            .insert(projectTable)
            .values({
                slug: "test-project",
                title: "Test Project",
                directoryVisibility: "listed",
            })
            .returning({ id: projectTable.id });
        const project = projects.at(0);
        if (project === undefined) {
            throw new Error("Failed to seed project");
        }
        projectId = project.id;
        await db.insert(projectOrganizationOwnershipTable).values({
            projectId,
            organizationId,
        });
        const [contact] = await db
            .insert(projectContactTable)
            .values({
                projectId,
                firstName: "Participant contact",
                email: "updates@example.com",
            })
            .returning({ id: projectContactTable.id });
        contactId = contact.id;
    }

    it("accepts active authorization and an email contact", async () => {
        const authorized = await hasScopedProjectCapability({
            db,
            userId: USER_ID,
            target: { kind: "project", projectSlug: "test-project" },
            capability: "conversation_email_update",
        });
        await expect(
            db.transaction(async (tx) => {
                const projectLocked = await lockConversationEmailUpdateProject({
                    db: tx,
                    projectId,
                });
                return { projectLocked, authorized };
            }),
        ).resolves.toEqual({ projectLocked: true, authorized: true });
        await expect(
            hasProjectParticipantContactEmail({ db, projectId }),
        ).resolves.toBe(true);
    });

    it("coordinates concurrent creation without membership authorization locks", async () => {
        const otherUserId = "00000000-0000-4000-8000-000000000002";
        await db
            .insert(userTable)
            .values({ id: otherUserId, username: "other-author" });
        await db
            .insert(organizationMembershipTable)
            .values({ userId: otherUserId, organizationId, role: "admin" });
        const otherProject = (
            await db
                .insert(projectTable)
                .values({
                    slug: "other-project",
                    title: "Other",
                    directoryVisibility: "listed",
                })
                .returning({ id: projectTable.id })
        ).at(0);
        if (otherProject === undefined)
            throw new Error("Missing second project");
        await db
            .insert(projectOrganizationOwnershipTable)
            .values({ projectId: otherProject.id, organizationId });
        await db.transaction(async (first) => {
            expect(
                await lockConversationCreateTarget({
                    db: first,
                    userId: USER_ID,
                    target: { projectId, organizationId },
                }),
            ).toBe(true);
            await db.transaction(async (second) => {
                await second.execute(sql`SET LOCAL lock_timeout = '500ms'`);
                expect(
                    await lockConversationCreateTarget({
                        db: second,
                        userId: otherUserId,
                        target: { projectId: otherProject.id, organizationId },
                    }),
                ).toBe(true);
            });
        });
    });

    it("rejects revoked authorization and a contact without email", async () => {
        await db
            .update(organizationMembershipTable)
            .set({ role: "moderator" })
            .where(eq(organizationMembershipTable.userId, USER_ID));
        await db
            .update(projectContactTable)
            .set({ email: null, websiteUrl: "https://example.com" })
            .where(eq(projectContactTable.id, contactId));

        await expect(
            hasScopedProjectCapability({
                db,
                userId: USER_ID,
                target: { kind: "project", projectSlug: "test-project" },
                capability: "conversation_email_update",
            }),
        ).resolves.toBe(false);
        await expect(
            hasProjectParticipantContactEmail({ db, projectId }),
        ).resolves.toBe(false);
    });

    it("requires a contact at publication for inherited and explicit updates", async () => {
        await db
            .update(projectContactTable)
            .set({ deletedAt: NOW })
            .where(eq(projectContactTable.id, contactId));
        await db
            .update(projectTable)
            .set({ conversationEmailUpdateDefaultEnabled: true })
            .where(eq(projectTable.id, projectId));
        const publish = (emailUpdatesOverride: boolean | undefined) =>
            db.transaction(async (tx) =>
                lockConversationCreateTarget({
                    db: tx,
                    userId: USER_ID,
                    target: { projectId, organizationId },
                    publication: { emailUpdatesOverride },
                }),
            );
        await expect(publish(undefined)).rejects.toMatchObject({
            statusCode: 400,
        });
        await expect(publish(true)).rejects.toMatchObject({ statusCode: 400 });
        await expect(publish(false)).resolves.toBe(true);
    });

    it("rejects a deleted project before creation", async () => {
        await db
            .update(projectTable)
            .set({ deletedAt: NOW })
            .where(eq(projectTable.id, projectId));

        await expect(
            db.transaction(async (tx) => {
                return await lockConversationEmailUpdateProject({
                    db: tx,
                    projectId,
                });
            }),
        ).resolves.toBe(false);
    });

    it("locks the participant contact without blocking role revocation", async () => {
        expect(
            await hasScopedProjectCapability({
                db,
                userId: USER_ID,
                target: { kind: "project", projectSlug: "test-project" },
                capability: "conversation_email_update",
            }),
        ).toBe(true);
        await db.transaction(async (holder) => {
            expect(
                await lockProjectParticipantContactEmail({
                    db: holder,
                    projectId,
                }),
            ).toBe(true);
            await db.transaction(async (tx) => {
                await tx.execute(sql`SET LOCAL lock_timeout = '100ms'`);
                await tx
                    .update(organizationMembershipTable)
                    .set({ role: "moderator" })
                    .where(eq(organizationMembershipTable.userId, USER_ID));
            });
            await expect(
                db.transaction(async (tx) => {
                    await tx.execute(sql`SET LOCAL lock_timeout = '100ms'`);
                    await tx
                        .update(projectContactTable)
                        .set({ deletedAt: NOW })
                        .where(eq(projectContactTable.id, contactId));
                }),
            ).rejects.toMatchObject({ cause: { code: "55P03" } });
        });
    });
});
