import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pushTestSchema } from "./pushTestSchema.js";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import postgres from "postgres";
import { GenericContainer } from "testcontainers";
import { expect, it, vi } from "vitest";
import {
    lockAuthorizedOrganization,
    manageOrganizationHandle,
    organizationProfile,
} from "../src/service/organizationHandles.js";
import { updateOrganizationSlug } from "../src/service/administrator/organization.js";
import {
    createManagedOrganization,
    suggestOrganizationHandle,
} from "../src/service/managedOrganizationCreation.js";
import * as schema from "../src/shared-backend/schema.js";

vi.mock("../src/app.js", () => ({
    config: {},
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

it("releases renamed handles but keeps current handles through deletion and restoration", async () => {
    const container = await new GenericContainer("postgres:16-alpine")
        .withEnvironment({ POSTGRES_PASSWORD: "postgres" })
        .withExposedPorts(5432)
        .start();
    const connection = {
        host: container.getHost(),
        port: container.getMappedPort(5432),
        user: "postgres",
        password: "postgres",
        database: "postgres",
    };
    const client = postgres(connection);
    const pool = new Pool(connection);
    try {
        await pushTestSchema(drizzlePg({ client: pool }));
        const db = drizzle({ client });
        const userId = randomUUID();
        const legacy = `user-${userId.replaceAll("-", "")}`;
        await db
            .insert(schema.userTable)
            .values({ id: userId, username: "river" });
        const fields = {
            defaultLanguageCode: "en",
            isFullImagePath: false,
            directoryVisibility: "unlisted",
        } as const;
        const [personal, custom, retired, active, neighbor] = await db
            .insert(schema.organizationTable)
            .values([
                {
                    ...fields,
                    displayName: "River personal",
                    slug: legacy,
                    autoProvisionedForUserId: userId,
                },
                { ...fields, displayName: "River custom", slug: "river" },
                {
                    ...fields,
                    displayName: "Former council",
                    slug: "council",
                    deletedAt: new Date(),
                },
                { ...fields, displayName: "Council", slug: "council" },
                { ...fields, displayName: "Neighbor", slug: "council-2" },
            ])
            .returning();
        const migration = await readFile(
            new URL(
                "../database/flyway/V0126__allocate_organization_handles.sql",
                import.meta.url,
            ),
            "utf8",
        );
        await client.begin(async (tx) => {
            await tx.unsafe(migration);
        });
        const reader = {
            db,
            displayLanguage: "en" as const,
            baseImageServiceUrl: "https://images.example.org",
            mediaOrigin: "https://api.example.org",
        };
        const read = (organizationHandle: string) =>
            organizationProfile({ reader, organizationHandle });
        expect(await read("council")).toMatchObject({
            profile: { organizationSlugId: active.slugId },
        });
        expect(await read("council-2")).toMatchObject({
            profile: { organizationSlugId: neighbor.slugId },
        });
        const handles = schema.organizationHandleTable;
        expect(
            await db
                .select({ handle: handles.handle })
                .from(handles)
                .where(eq(handles.organizationId, retired.id)),
        ).toEqual([{ handle: "council-3" }]);
        expect(await read("council-3")).toEqual({ found: false });
        const suggestion = await suggestOrganizationHandle({
            db,
            organizationHandle: "council",
        });
        expect(suggestion.organizationHandle).toBe("council-4");
        const organizationSlugId = "gardenFixture00000001A";
        const create = (organizationHandle: string) =>
            createManagedOrganization({
                db,
                userId,
                request: {
                    organizationSlugId,
                    displayName: "Community garden",
                    defaultLanguageCode: "en",
                    organizationHandle,
                },
            });
        await expect(create("council-3")).rejects.toMatchObject({
            statusCode: 422,
        });
        // A rejected handle must not consume the creation ID or publish a fallback.
        expect(await read("community-garden")).toEqual({ found: false });
        expect(await create(suggestion.organizationHandle)).toEqual({
            organizationSlugId,
            organizationHandle: "council-4",
        });
        expect(await read("council-4")).toMatchObject({
            profile: { organizationSlugId },
        });
        expect(await read("river")).toMatchObject({
            found: true,
            profile: { organizationSlugId: custom.slugId },
        });
        expect(await read("river-2")).toMatchObject({
            found: true,
            profile: { organizationSlugId: personal.slugId, projectCount: 0 },
            projects: [],
        });
        expect(await read(legacy)).toEqual({ found: false });
        const access = { db, userId, organizationSlugId: personal.slugId };
        const rename = (expectedHandle: string, organizationHandle: string) =>
            manageOrganizationHandle({
                ...access,
                change: { expectedHandle, organizationHandle },
            });
        await expect(rename("river-2", "river_trust")).rejects.toMatchObject({
            statusCode: 404,
        });
        await db
            .insert(schema.organizationMembershipTable)
            .values({ userId, organizationId: personal.id, role: "admin" });
        await db.update(schema.userTable)
            .set({ authRestrictedAt: new Date(), authRestrictionReason: "test restriction" })
            .where(eq(schema.userTable.id, userId));
        await expect(manageOrganizationHandle(access)).rejects.toMatchObject({ statusCode: 404 });
        await expect(rename("river-2", "river_trust")).rejects.toMatchObject({ statusCode: 404 });
        await db.update(schema.userTable)
            .set({ authRestrictedAt: null, authRestrictionReason: null })
            .where(eq(schema.userTable.id, userId));
        await db.transaction(async (tx) => {
            await lockAuthorizedOrganization({ tx, userId, organizationSlugId: personal.slugId });
            await expect(
                db.select({ id: schema.userTable.id })
                    .from(schema.userTable)
                    .where(eq(schema.userTable.id, userId))
                    .for("no key update", { noWait: true }),
            ).rejects.toMatchObject({ cause: { code: "55P03" } });
        });
        await expect(rename("river-2", "river")).rejects.toMatchObject({
            statusCode: 409,
        });
        const results = await Promise.allSettled([
            rename("river-2", "river_trust"),
            rename("river-2", "river_council"),
        ]);
        expect(
            results.filter((result) => result.status === "fulfilled"),
        ).toHaveLength(1);
        const { organizationHandle } = await manageOrganizationHandle(access);
        expect(await read("river-2")).toEqual({ found: false });
        const [replacement] = await db
            .insert(schema.organizationTable)
            .values({ ...fields, slug: "river-2", displayName: "Replacement" })
            .returning();
        expect(await read("river-2")).toMatchObject({
            found: true,
            profile: { organizationSlugId: replacement.slugId },
        });
        await expect(
            rename(organizationHandle, "river-2"),
        ).rejects.toMatchObject({
            statusCode: 409,
        });
        expect(
            await updateOrganizationSlug({
                db,
                currentOrganizationSlug: legacy,
                newOrganizationSlug: "vue-only",
            }),
        ).toEqual({ success: true });
        expect(await read("vue-only")).toEqual({ found: false });
        for (const directoryVisibility of ["listed", "unlisted"] as const) {
            const [project] = await db
                .insert(schema.projectTable)
                .values({
                    title: directoryVisibility,
                    slug: `legacy-${directoryVisibility}`,
                    directoryVisibility,
                })
                .returning();
            const [content] = await db
                .insert(schema.projectContentTable)
                .values({ projectId: project.id, title: directoryVisibility })
                .returning();
            await db
                .update(schema.projectTable)
                .set({ currentContentId: content.id })
                .where(eq(schema.projectTable.id, project.id));
            await db.insert(schema.projectPublicSlugTable).values({
                slug: directoryVisibility,
                projectId: project.id,
                isCurrent: true,
            });
            await db.insert(schema.projectOrganizationAttributionTable).values({
                role: "sponsor",
                organizationId: personal.id,
                projectId: project.id,
                sortOrder: 0,
            });
        }
        expect(await read(organizationHandle)).toMatchObject({
            found: true,
            profile: { projectCount: 1 },
            projects: [{ publicSlug: "listed" }],
        });
        await db
            .update(schema.organizationTable)
            .set({ deletedAt: new Date() })
            .where(eq(schema.organizationTable.id, personal.id));
        expect(await read(organizationHandle)).toEqual({ found: false });
        await db.insert(schema.organizationMembershipTable).values({
            userId,
            organizationId: replacement.id,
            role: "admin",
        });
        await expect(
            manageOrganizationHandle({
                ...access,
                organizationSlugId: replacement.slugId,
                change: { expectedHandle: "river-2", organizationHandle },
            }),
        ).rejects.toMatchObject({ statusCode: 409 });
        await db
            .update(schema.organizationTable)
            .set({ deletedAt: null })
            .where(eq(schema.organizationTable.id, personal.id));
        expect(await read(organizationHandle)).toMatchObject({
            found: true,
            profile: {
                organizationSlugId: personal.slugId,
                organizationHandle,
            },
        });
    } finally {
        await pool.end();
        await client.end({ timeout: 5 });
        await container.stop();
    }
}, 120_000);
