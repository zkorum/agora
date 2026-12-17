import { randomBytes, randomUUID } from "node:crypto";
import sensible from "@fastify/sensible";
import multipart from "@fastify/multipart";
import { pushSchema } from "drizzle-kit/api-postgres";
import { eq } from "drizzle-orm";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import Fastify from "fastify";
import {
    serializerCompiler,
    validatorCompiler,
} from "fastify-type-provider-zod";
import { Pool } from "pg";
import postgres from "postgres";
import sharp from "sharp";
import { GenericContainer } from "testcontainers";
import { expect, it, vi } from "vitest";
import { organizationHandleRoutes } from "../src/controller/organizationHandle.js";
import { organizationProfileRoutes } from "../src/controller/organizationProfile.js";
import { createManagedMedia } from "../src/service/managedMedia.js";
import { createOrganizationProfileEditor } from "../src/service/organizationProfile.js";
import { fetchProjectAttributions } from "../src/service/projectPage.js";
import * as schema from "../src/shared-backend/schema.js";
import { organizationProfileEditState } from "../src/shared/types/organization-profile.js";

const storage = vi.hoisted(() => new Map<string, Buffer>());
vi.mock("../src/service/s3.js", () => ({
    uploadToS3: ({ s3Key, buffer }: { s3Key: string; buffer: Buffer }) => {
        storage.set(s3Key, buffer);
    },
    downloadFromS3: ({ s3Key }: { s3Key: string }) => storage.get(s3Key),
}));

it("publishes only attached images and preserves a concurrent cover change", async () => {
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
    const server = Fastify();
    try {
        await (await pushSchema(schema, drizzlePg({ client: pool }))).apply();
        const db = drizzle({ client });
        const userId = randomUUID();
        const manager = randomUUID();
        await db.insert(schema.userTable).values([
            { id: userId, username: "test-admin" },
            { id: manager, username: "test-manager" },
        ]);
        const [org] = await db
            .insert(schema.organizationTable)
            .values({
                slug: "old-vue-slug",
                displayName: "Original",
                description: "French original",
                defaultLanguageCode: "fr",
                directoryVisibility: "unlisted",
                imagePath: "old.png",
                isFullImagePath: false,
            })
            .returning();
        const { slugId: organizationSlugId } = org;
        await db.insert(schema.organizationHandleTable).values([
            { organizationId: org.id, handle: "stable-name", isCurrent: true },
            { organizationId: org.id, handle: "old-address", isCurrent: false },
        ]);
        await db.insert(schema.organizationMembershipTable).values([
            { organizationId: org.id, userId, role: "admin" },
            { organizationId: org.id, userId: manager, role: "manager" },
        ]);
        await server.register(sensible);
        await server.register(multipart);
        server.setSerializerCompiler(serializerCompiler);
        server.setValidatorCompiler(validatorCompiler);
        const origin = "https://api.example.test";
        const baseImageServiceUrl = "https://img.example.test/";
        const media = createManagedMedia({
            db,
            settings: { bucketName: "test", region: "us-east-1" },
        });
        const editor = createOrganizationProfileEditor({
            db,
            media,
            origin,
            baseImageServiceUrl,
        });
        server.register(organizationProfileRoutes, {
            prefix: "/api/v1",
            editor,
            media,
            auth: {
                requireAuthenticatedUserId: async (req) =>
                    req.headers["x-actor"] === "admin" ? userId : manager,
            },
        });
        server.register(organizationHandleRoutes, {
            prefix: "/api/v1/organization",
            db,
            baseImageServiceUrl,
            mediaOrigin: origin,
            auth: { requireAuthenticatedUserId: async () => userId },
        });
        const path = "/api/v1/organization/profile/edit";
        const post = (part: string, input: object, actor = "admin") =>
            server.inject({
                method: "POST",
                url: `${path}/${part}`,
                headers: { "x-actor": actor },
                payload: { organizationSlugId, ...input },
            });
        const read = async () =>
            organizationProfileEditState.parse((await post("get", {})).json());
        const bytes = await sharp({
            create: { width: 4, height: 4, channels: 3, background: "blue" },
        })
            .png()
            .toBuffer();
        const upload = async () => {
            const assetSlugId = randomBytes(16).toString("base64url");
            const body = new FormData();
            body.set("organizationSlugId", organizationSlugId);
            body.set("assetSlugId", assetSlugId);
            body.set(
                "file",
                new File([new Uint8Array(bytes)], "logo.png", {
                    type: "image/png",
                }),
            );
            const request = new Request("https://unused.test", {
                method: "POST",
                body,
            });
            const response = await server.inject({
                method: "POST",
                url: `${path}/upload`,
                headers: {
                    "x-actor": "admin",
                    "content-type": request.headers.get("content-type") ?? "",
                },
                payload: Buffer.from(await request.arrayBuffer()),
            });
            expect(response.statusCode, response.body).toBe(200);
            return assetSlugId;
        };
        const asset = (slug: string) =>
            server.inject({ url: `/api/v1/media/images/${slug}` });
        const first = await read();
        expect(first.logo?.url).toBe(`${baseImageServiceUrl}old.png`);
        const websiteUrl = "https://council.example.org";
        const website = await post("save", {
            expectedRevision: first.revision,
            websiteUrl,
        });
        expect(website.statusCode, website.body).toBe(200);
        expect((await read()).websiteUrl).toBe(websiteUrl);
        expect(
            (
                await post("save", {
                    expectedRevision: first.revision,
                    websiteUrl: "",
                })
            ).statusCode,
        ).toBe(409);
        const cleared = await post("save", {
            expectedRevision: (await read()).revision,
            websiteUrl: "",
        });
        expect(cleared.statusCode, cleared.body).toBe(200);
        expect((await read()).websiteUrl).toBeUndefined();
        const logo = await upload();
        const cover = await upload();
        expect((await asset(logo)).statusCode).toBe(404);
        expect(
            (
                await post(
                    "save",
                    {
                        expectedRevision: first.revision,
                        logo: { kind: "replace", assetSlugId: logo },
                    },
                    "manager",
                )
            ).statusCode,
        ).toBe(404);
        expect((await post("get", {}, "manager")).statusCode).toBe(404);
        expect(
            (
                await post("save", {
                    expectedRevision: first.revision,
                    cover: { kind: "replace", assetSlugId: cover },
                })
            ).statusCode,
        ).toBe(200);
        const saved = await post("save", {
            expectedRevision: first.revision,
            logo: { kind: "replace", assetSlugId: logo },
            original: { displayName: "Nouveau nom", description: "Le profil" },
            localizations: [
                {
                    languageCode: "en",
                    displayName: "New name",
                    description: "The profile",
                },
            ],
        });
        expect(saved.statusCode, saved.body).toBe(200);
        const persisted = await read();
        expect(persisted).toMatchObject({
            logo: { assetSlugId: logo },
            cover: { assetSlugId: cover },
        });
        const publicReply = await server.inject({
            method: "POST",
            url: "/api/v1/organization/profile",
            payload: { organizationHandle: "old-address" },
        });
        expect(publicReply.json()).toMatchObject({
            found: true,
            profile: {
                displayName: "New name",
                organizationHandle: "stable-name",
                imageUrl: persisted.logo?.url,
                coverImageUrl: persisted.cover?.url,
            },
        });
        const [project] = await db
            .insert(schema.projectTable)
            .values({
                slug: "council-work",
                title: "Council work",
                directoryVisibility: "listed",
            })
            .returning({ id: schema.projectTable.id });
        await db.insert(schema.projectOrganizationAttributionTable).values({
            projectId: project.id,
            organizationId: org.id,
            role: "partner",
        });
        const credit = {
            db,
            projectId: project.id,
            baseImageServiceUrl,
            defaultLanguageCode: "fr",
            effectiveLanguageCode: "en",
        } as const;
        const [participant] = await fetchProjectAttributions({
            ...credit,
            publicIdentityOrigin: origin,
        });
        expect(participant).toMatchObject({
            organizationHandle: "stable-name",
            displayName: "New name",
            imageUrl: persisted.logo?.url,
        });
        const [legacy] = await fetchProjectAttributions(credit);
        expect(legacy.displayName).toBe("New name");
        expect(legacy.organizationHandle).toBeUndefined();
        expect(legacy.imageUrl).toBeUndefined();
        const image = await asset(logo);
        expect(image.statusCode).toBe(200);
        expect((await sharp(image.rawPayload).metadata()).format).toBe("webp");
        expect(
            (
                await post("save", {
                    expectedRevision: first.revision,
                    logo: { kind: "remove" },
                })
            ).statusCode,
        ).toBe(409);
        expect(
            (
                await post("save", {
                    expectedRevision: persisted.revision,
                    logo: { kind: "remove" },
                })
            ).statusCode,
        ).toBe(200);
        expect((await asset(logo)).statusCode).toBe(404);
        expect((await asset(cover)).statusCode).toBe(200);
        const expiredUpload = await upload();
        await db
            .update(schema.mediaAssetTable)
            .set({ expiresAt: new Date(0) })
            .where(eq(schema.mediaAssetTable.slugId, expiredUpload));
        const afterRemoval = await read();
        const freshLogo = await upload();
        expect(
            (
                await post("save", {
                    expectedRevision: afterRemoval.revision,
                    original: { displayName: "Uncommitted", description: "" },
                    logo: { kind: "replace", assetSlugId: freshLogo },
                    cover: { kind: "replace", assetSlugId: expiredUpload },
                })
            ).statusCode,
        ).toBe(410);
        expect(await read()).toEqual(afterRemoval);
        expect((await asset(freshLogo)).statusCode).toBe(404);
        expect(
            (
                await post("save", {
                    expectedRevision: afterRemoval.revision,
                    logo: { kind: "replace", assetSlugId: freshLogo },
                })
            ).statusCode,
        ).toBe(200);
        const revokedUpload = await upload();
        const current = await read();
        await db
            .update(schema.organizationMembershipTable)
            .set({ role: "manager" })
            .where(eq(schema.organizationMembershipTable.userId, userId));
        expect(
            (
                await post("save", {
                    expectedRevision: current.revision,
                    cover: { kind: "replace", assetSlugId: revokedUpload },
                })
            ).statusCode,
        ).toBe(404);
        expect((await asset(revokedUpload)).statusCode).toBe(404);
        expect((await asset(cover)).statusCode).toBe(200);
        expect(
            await db
                .select({ slug: schema.organizationTable.slug })
                .from(schema.organizationTable)
                .where(eq(schema.organizationTable.id, org.id)),
        ).toEqual([{ slug: "old-vue-slug" }]);
    } finally {
        await server.close();
        await client.end();
        await pool.end();
        await container.stop();
    }
}, 120_000);
