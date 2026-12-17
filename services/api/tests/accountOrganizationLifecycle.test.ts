import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { pushSchema } from "drizzle-kit/api-postgres";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Pool } from "pg";
import postgres from "postgres";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../src/shared-backend/schema.js";
import {
    deleteUserAccount,
    readAccountDeletionOutcome,
} from "../src/service/account.js";
import { beginAccountPurge } from "../src/shared-backend/accountLifecycle.js";
import {
    getOrCreateDefaultProjectForOrganization,
    getOrCreatePersonalOrganization,
} from "../src/service/projectAccess.js";

function first<T>(rows: T[]): T {
    const row = rows.at(0);
    if (row === undefined)
        throw new Error("Missing account governance fixture");
    return row;
}

describe("account deletion organization governance", () => {
    let container: StartedTestContainer;
    let client: postgres.Sql;
    let db: PostgresJsDatabase;
    beforeAll(async () => {
        container = await new GenericContainer("postgres:16-alpine")
            .withEnvironment({
                POSTGRES_USER: "postgres",
                POSTGRES_PASSWORD: "postgres",
                POSTGRES_DB: "account_governance",
            })
            .withExposedPorts(5432)
            .start();
        const connection = {
            host: container.getHost(),
            port: container.getMappedPort(5432),
            user: "postgres",
            password: "postgres",
            database: "account_governance",
        };
        client = postgres({ ...connection, onnotice: () => undefined });
        db = drizzle({ client });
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
        await client.unsafe(
            'TRUNCATE "user", organization, project RESTART IDENTITY CASCADE',
        );
    });
    afterAll(async () => {
        await client?.end({ timeout: 5 });
        await container?.stop();
    });

    async function account() {
        const userId = randomUUID();
        const email = `${userId}@example.com`;
        await db
            .insert(schema.userTable)
            .values({ id: userId, username: userId.slice(0, 20) });
        await db
            .insert(schema.emailTable)
            .values({ userId, email, type: "primary" });
        await db.insert(schema.deviceTable).values({
            userId,
            didWrite: `did:key:zOriginal${userId}`,
            userAgent: "test",
            sessionExpiry: new Date(Date.now() + 86_400_000),
        });
        return { userId, email };
    }
    async function organization(userId: string) {
        return await db.transaction(async (tx) => {
            const row = first(
                await tx
                    .insert(schema.organizationTable)
                    .values({
                        slug: randomUUID(),
                        displayName: "Organization",
                        defaultLanguageCode: "en",
                        directoryVisibility: "listed",
                        isFullImagePath: false,
                    })
                    .returning(),
            );
            await tx
                .insert(schema.organizationMembershipTable)
                .values({ userId, organizationId: row.id, role: "admin" });
            return row;
        });
    }
    async function defaults(userId: string) {
        const personal = await getOrCreatePersonalOrganization({
            db,
            userId,
            autoProvisionedDefaultLanguage: "en",
        });
        const project = await getOrCreateDefaultProjectForOrganization({
            db,
            organizationId: personal.organizationId,
        });
        return { ...personal, ...project };
    }
    it("refuses the last admin without changing the account, defaults, credentials or sessions", async () => {
        const actor = await account();
        await defaults(actor.userId);
        await organization(actor.userId);
        expect(await deleteUserAccount({ db, userId: actor.userId })).toEqual({
            success: false,
            reason: "last_active_organization_admin",
        });
        expect(first(await db.select().from(schema.userTable)).isDeleted).toBe(
            false,
        );
        expect(first(await db.select().from(schema.emailTable)).isDeleted).toBe(
            false,
        );
        expect(
            first(
                await db.select().from(schema.deviceTable),
            ).sessionExpiry.getTime(),
        ).toBeGreaterThan(Date.now());
        expect(
            (await db.select().from(schema.organizationTable)).every(
                (row) => row.deletedAt === null,
            ),
        ).toBe(true);
    });

    it.each([
        "deleted_account",
        "deleted_membership",
        "manager",
        "moderator",
    ] as const)(
        "does not count another %s as an active admin",
        async (kind) => {
            const actor = await account();
            const other = await account();
            const org = await organization(actor.userId);
            if (kind === "deleted_account")
                await db
                    .update(schema.userTable)
                    .set({ isDeleted: true })
                    .where(eq(schema.userTable.id, other.userId));
            await db.insert(schema.organizationMembershipTable).values({
                userId: other.userId,
                organizationId: org.id,
                role:
                    kind === "manager" || kind === "moderator" ? kind : "admin",
                deletedAt: kind === "deleted_membership" ? new Date() : null,
            });
            expect(
                await deleteUserAccount({ db, userId: actor.userId }),
            ).toEqual({
                success: false,
                reason: "last_active_organization_admin",
            });
        },
    );

    it("accepts an admin's deletion when another active admin remains, preserving shared resources", async () => {
        const actor = await account();
        const other = await account();
        const org = await organization(actor.userId);
        await db.insert(schema.organizationMembershipTable).values({
            userId: other.userId,
            organizationId: org.id,
            role: "admin",
        });
        const project = await getOrCreateDefaultProjectForOrganization({
            db,
            organizationId: org.id,
        });
        expect(await deleteUserAccount({ db, userId: actor.userId })).toEqual({
            success: true,
        });
        expect(
            first(
                await db
                    .select()
                    .from(schema.userTable)
                    .where(eq(schema.userTable.id, actor.userId)),
            ),
        ).toMatchObject({
            isDeleted: true,
        });
        expect(
            first(
                await db
                    .select()
                    .from(schema.organizationMembershipTable)
                    .where(
                        eq(
                            schema.organizationMembershipTable.userId,
                            actor.userId,
                        ),
                    ),
            ).deletedAt,
        ).not.toBeNull();
        expect(
            await readAccountDeletionOutcome({
                db,
                didWrite: `did:key:zOriginal${actor.userId}`,
            }),
        ).toEqual({ kind: "deleted" });
        expect(
            first(await db.select().from(schema.organizationTable)).deletedAt,
        ).toBeNull();
        expect(
            first(
                await db
                    .select()
                    .from(schema.projectTable)
                    .where(eq(schema.projectTable.id, project.projectId)),
            ).deletedAt,
        ).toBeNull();
    });

    it.each(["manager", "moderator"] as const)(
        "does not block an ordinary %s membership",
        async (role) => {
            const actor = await account();
            const other = await account();
            const org = await organization(other.userId);
            await db
                .insert(schema.organizationMembershipTable)
                .values({ userId: actor.userId, organizationId: org.id, role });
            expect(
                await deleteUserAccount({ db, userId: actor.userId }),
            ).toEqual({ success: true });
        },
    );

    it("blocks deletion of a sole admin even for personal defaults", async () => {
        const actor = await account();
        await defaults(actor.userId);
        expect(await deleteUserAccount({ db, userId: actor.userId })).toEqual({
            success: false,
            reason: "last_active_organization_admin",
        });
        expect(
            first(await db.select().from(schema.organizationTable)).deletedAt,
        ).toBeNull();
        expect(
            first(await db.select().from(schema.projectTable)).deletedAt,
        ).toBeNull();
    });

    it("allows exactly one immediate purge claim", async () => {
        const actor = await account();
        await deleteUserAccount({ db, userId: actor.userId });
        const beginPurge = () =>
            db.transaction((tx) =>
                beginAccountPurge({ db: tx, userId: actor.userId }),
            );
        expect(await Promise.all([beginPurge(), beginPurge()])).toEqual(
            expect.arrayContaining([true, false]),
        );
    });

    it.each(["organization", "project", "custom_project"] as const)(
        "does not treat a promoted or custom %s as a personal default",
        async (kind) => {
            const actor = await account();
            const personal = await defaults(actor.userId);
            if (kind === "organization")
                await db
                    .update(schema.organizationTable)
                    .set({ directoryVisibility: "listed" })
                    .where(
                        eq(
                            schema.organizationTable.id,
                            personal.organizationId,
                        ),
                    );
            else if (kind === "project")
                await db
                    .update(schema.projectTable)
                    .set({ directoryVisibility: "listed" })
                    .where(eq(schema.projectTable.id, personal.projectId));
            else
                await db.transaction(async (tx) => {
                    const project = first(
                        await tx
                            .insert(schema.projectTable)
                            .values({
                                slug: "custom",
                                title: "Custom",
                                directoryVisibility: "unlisted",
                            })
                            .returning(),
                    );
                    await tx
                        .insert(schema.projectOrganizationOwnershipTable)
                        .values({
                            projectId: project.id,
                            organizationId: personal.organizationId,
                        });
                });
            expect(
                await deleteUserAccount({ db, userId: actor.userId }),
            ).toEqual({
                success: false,
                reason: "last_active_organization_admin",
            });
            expect(
                first(await db.select().from(schema.userTable)).isDeleted,
            ).toBe(false);
        },
    );

    it("preserves a shared default project when another active owner remains", async () => {
        const actor = await account();
        const other = await account();
        const personal = await defaults(actor.userId);
        const org = await organization(other.userId);
        await db
            .insert(schema.projectOrganizationOwnershipTable)
            .values({ projectId: personal.projectId, organizationId: org.id });
        await db.insert(schema.organizationMembershipTable).values({
            userId: other.userId,
            organizationId: personal.organizationId,
            role: "admin",
        });
        expect(await deleteUserAccount({ db, userId: actor.userId })).toEqual({
            success: true,
        });
        expect(
            first(await db.select().from(schema.projectTable)).deletedAt,
        ).toBeNull();
    });

    it("allows only one of two remaining admins to delete their account concurrently", async () => {
        const actor = await account();
        const other = await account();
        const org = await organization(actor.userId);
        await db.insert(schema.organizationMembershipTable).values({
            userId: other.userId,
            organizationId: org.id,
            role: "admin",
        });
        const outcomes = await Promise.all([
            deleteUserAccount({ db, userId: actor.userId }),
            deleteUserAccount({ db, userId: other.userId }),
        ]);
        expect(outcomes.filter((outcome) => outcome.success)).toHaveLength(1);
        expect(outcomes.filter((outcome) => !outcome.success)).toHaveLength(1);
    });
});
