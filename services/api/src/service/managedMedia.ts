import { and, eq, exists, gt, isNotNull, isNull, or, sql } from "drizzle-orm";
import { httpErrors } from "@fastify/sensible";
import sharp from "sharp";
import { managedImageObjectKey } from "@/shared-backend/managedImageStorage.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    mediaAssetTable as media,
    organizationTable as org,
    organizationLocalizationTable as locale,
    projectContentTable as content,
    projectTable as project,
    projectExternalOrganizationTable as external,
    projectOrganizationAttributionTable as credit,
} from "@/shared-backend/schema.js";
import { downloadFromS3, uploadToS3 } from "./s3.js";

interface Settings {
    bucketName: string;
    region: string | undefined;
}
const maxPixels = 16_000_000;
const uploadLifetimeMs = 24 * 60 * 60 * 1000;
const contentType = "image/webp";
type AssetScope = { organizationId: number } | { projectId: number };
type StagedAsset = AssetScope & { userId: string; assetSlugId: string };

export function createManagedMedia({
    db,
    settings,
}: {
    db: Parameters<typeof getPrimaryDatabase>[0];
    settings: Settings | undefined;
}) {
    const primary = getPrimaryDatabase(db);
    return {
        enabled: settings !== undefined,
        async stage({
            file,
            assetSlugId,
            userId,
            ...scope
        }: StagedAsset & { file: File }) {
            if (!settings)
                throw httpErrors.serviceUnavailable(
                    "Image uploads are unavailable",
                );
            let buffer: Buffer;
            try {
                const image = sharp(Buffer.from(await file.arrayBuffer()), {
                    limitInputPixels: maxPixels,
                    failOn: "warning",
                });
                const { format, pages } = await image.metadata();
                if (
                    !["jpeg", "png", "webp"].includes(format) ||
                    (pages ?? 1) !== 1
                )
                    throw new Error("Unsupported image");
                buffer = await image
                    .autoOrient()
                    .resize({
                        width: 2400,
                        height: 2400,
                        fit: "inside",
                        withoutEnlargement: true,
                    })
                    .webp()
                    .toBuffer();
            } catch {
                throw httpErrors.badRequest(
                    "Choose a valid JPEG, PNG or WebP image",
                );
            }
            const inserted = await primary
                .insert(media)
                .values({
                    ...scope,
                    slugId: assetSlugId,
                    uploadedByUserId: userId,
                    expiresAt: new Date(Date.now() + uploadLifetimeMs),
                })
                .onConflictDoNothing()
                .returning({ id: media.id });
            const asset = inserted.at(0);
            if (!asset)
                throw httpErrors.conflict("Image upload already exists");
            await uploadToS3({
                ...settings,
                s3Key: managedImageObjectKey(assetSlugId),
                buffer,
                contentType,
            });
            const ready = await primary
                .update(media)
                .set({ readyAt: new Date() })
                .where(
                    and(
                        eq(media.id, asset.id),
                        isNull(media.retiredAt),
                        gt(media.expiresAt, sql`clock_timestamp()`),
                    ),
                )
                .returning({ id: media.id });
            if (!ready.length)
                throw httpErrors.conflict("Image upload expired");
            return { assetSlugId };
        },
        async published(assetSlugId: string) {
            if (!settings) return undefined;
            const rows = await primary
                .select({ id: media.id })
                .from(media)
                .leftJoin(org, eq(org.id, media.organizationId))
                .where(
                    and(
                        eq(media.slugId, assetSlugId),
                        isNull(media.retiredAt),
                        isNotNull(media.readyAt),
                        or(
                            exists(
                                primary.select({ id: content.id })
                                    .from(project)
                                    .innerJoin(content, eq(content.id, project.currentContentId))
                                    .where(and(
                                        eq(media.projectId, project.id),
                                        eq(content.bannerMediaAssetId, media.id),
                                        isNull(project.deletedAt),
                                        isNull(content.deletedAt),
                                    )),
                            ),
                            and(
                                isNull(org.deletedAt),
                                or(
                                    eq(org.logoMediaAssetId, media.id),
                                    eq(org.coverMediaAssetId, media.id),
                                    exists(
                                        primary
                                            .select({ id: locale.id })
                                            .from(locale)
                                            .where(
                                                and(
                                                    eq(
                                                        locale.organizationId,
                                                        org.id,
                                                    ),
                                                    eq(
                                                        locale.logoMediaAssetId,
                                                        media.id,
                                                    ),
                                                ),
                                            ),
                                    ),
                                ),
                            ),
                            exists(
                                primary
                                    .select({ id: credit.id })
                                    .from(external)
                                    .innerJoin(
                                        credit,
                                        eq(
                                            credit.externalOrganizationId,
                                            external.id,
                                        ),
                                    )
                                    .innerJoin(
                                        project,
                                        eq(project.id, credit.projectId),
                                    )
                                    .where(
                                        and(
                                            eq(media.projectId, project.id),
                                            eq(
                                                external.logoMediaAssetId,
                                                media.id,
                                            ),
                                            isNull(project.deletedAt),
                                            isNull(external.deletedAt),
                                            isNull(credit.deletedAt),
                                        ),
                                    ),
                            ),
                        ),
                    ),
                );
            if (!rows.length) return undefined;
            return {
                contentType,
                load: () =>
                    downloadFromS3({
                        ...settings,
                        s3Key: managedImageObjectKey(assetSlugId),
                    }),
            };
        },
    };
}

/** The asset row is the shared lock between publication and storage cleanup. */
export async function lockStagedMedia({
    tx,
    assetSlugId,
    userId,
    ...scope
}: StagedAsset & { tx: PostgresTransaction }) {
    const rows = await tx
        .select({ id: media.id })
        .from(media)
        .where(
            and(
                eq(media.slugId, assetSlugId),
                eq(media.uploadedByUserId, userId),
                "organizationId" in scope
                    ? eq(media.organizationId, scope.organizationId)
                    : eq(media.projectId, scope.projectId),
                isNotNull(media.readyAt),
                isNull(media.retiredAt),
                isNull(media.attachedAt),
                gt(media.expiresAt, sql`clock_timestamp()`),
            ),
        )
        .for("update");
    const asset = rows.at(0);
    if (!asset) throw httpErrors.gone("Image upload is unavailable");
    await tx
        .update(media)
        .set({ attachedAt: new Date() })
        .where(eq(media.id, asset.id));
    return asset.id;
}
