import { randomBytes, randomUUID } from "node:crypto";
import sensible from "@fastify/sensible";
import multipart from "@fastify/multipart";
import { pushTestSchema } from "./pushTestSchema.js";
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
import { importLegacyImage } from "../src/service/importLegacyImage.js";
import { createOrganizationProfileEditor } from "../src/service/organizationProfile.js";
import { fetchProjectAttributions } from "../src/service/projectPage.js";
import * as schema from "../src/shared-backend/schema.js";
import { organizationProfileEditState } from "../src/shared/types/organization-profile.js";

const storage = vi.hoisted(() => new Map<string, Buffer>());
vi.mock("../src/service/s3.js", () => ({
    uploadToS3: ({ s3Key, buffer }: { s3Key: string; buffer: Buffer }) => {
        storage.set(s3Key, buffer);
    },
    downloadFromS3: ({ s3Key }: { s3Key: string }) => {
        const buffer = storage.get(s3Key);
        if (!buffer) throw Object.assign(new Error(), { name: "NoSuchKey" });
        return buffer;
    },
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
        await pushTestSchema(drizzlePg({ client: pool }));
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
            create: { width: 96, height: 48, channels: 3, background: "blue" },
        })
            .extend({
                top: 72,
                bottom: 72,
                left: 48,
                right: 48,
                background: "white",
            })
            .png()
            .toBuffer();
        const upload = async (purpose?: "logo" | "cover") => {
            const assetSlugId = randomBytes(16).toString("base64url");
            const body = new FormData();
            body.set("organizationSlugId", organizationSlugId);
            body.set("assetSlugId", assetSlugId);
            if (purpose) body.set("purpose", purpose);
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
        const logo = await upload("logo");
        const cover = await upload("cover");
        expect((await asset(logo)).statusCode).toBe(404);
        expect((await asset(`${logo}/logo-v1`)).statusCode).toBe(404);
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
            .returning({
                id: schema.projectTable.id,
                slugId: schema.projectTable.slugId,
            });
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
        expect(await sharp(image.rawPayload).metadata()).toMatchObject({
            format: "webp",
            width: 192,
            height: 192,
        });
        const display = await asset(`${logo}/logo-v1`);
        expect(display.statusCode).toBe(200);
        expect(
            (await sharp(display.rawPayload).metadata()).height,
        ).toBeLessThan(80);
        expect(display.headers.etag).not.toBe(image.headers.etag);
        expect((await asset(`${logo}/unrecognized`)).statusCode).toBe(404);
        const smallCover = await asset(`${cover}/cover-800-v1`);
        expect(smallCover.rawPayload).toEqual(image.rawPayload);
        storage.delete(`managed-images/${logo}/logo-v1.webp`);
        expect(await media.backfill({ apply: false })).toBe(2);
        expect((await asset(`${logo}/logo-v1`)).rawPayload).toEqual(
            image.rawPayload,
        );
        expect(await media.backfill({ apply: true })).toBe(2);
        expect((await asset(`${logo}/logo-v1`)).rawPayload).toEqual(
            display.rawPayload,
        );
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
        expect((await asset(`${logo}/logo-v1`)).statusCode).toBe(404);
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
        await db.insert(schema.projectOrganizationOwnershipTable).values({
            projectId: project.id,
            organizationId: org.id,
        });
        const [external] = await db
            .insert(schema.projectExternalOrganizationTable)
            .values({
                projectId: project.id,
                displayName: "Legacy partner",
                defaultLanguageCode: "fr",
                imagePath: "partner.png",
            })
            .returning();
        const [partner] = await db
            .insert(schema.projectOrganizationAttributionTable)
            .values({
                projectId: project.id,
                externalOrganizationId: external.id,
                role: "partner",
                sortOrder: 1,
            })
            .returning();
        const legacyInput = {
            editors: { db, media, mediaOrigin: origin, baseImageServiceUrl },
            userId,
            file: new File([new Uint8Array(bytes)], "partner.png"),
            expectedUrl: `${baseImageServiceUrl}partner.png`,
            target: {
                projectSlugId: project.slugId,
                attributionSlugId: partner.slugId,
            },
        };
        await importLegacyImage({ ...legacyInput, apply: false });
        await importLegacyImage({ ...legacyInput, apply: true });
        const published = await fetchProjectAttributions({
            ...credit,
            publicIdentityOrigin: origin,
        });
        const url = published.find(
            (item) => item.displayName === "Legacy partner",
        )?.imageUrl;
        expect(url).toContain(`${origin}/api/v1/media/images/`);
        await expect(
            importLegacyImage({ ...legacyInput, apply: true }),
        ).rejects.toThrow("Legacy external logo changed");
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
