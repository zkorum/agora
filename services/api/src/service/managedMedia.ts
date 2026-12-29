import { and, eq, exists, gt, isNotNull, isNull, or, sql } from "drizzle-orm";
import { httpErrors } from "@fastify/sensible";
import sharp from "sharp";
import {
    managedImageObjectKey,
    managedImageVariantKey,
    type ManagedImageVariant,
} from "@/shared-backend/managedImageStorage.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    mediaAssetTable as media,
    organizationTable as org,
    organizationLocalizationTable as locale,
} from "@/shared-backend/schema.js";
import { projectImageReferences } from "@/shared-backend/projectImageReferences.js";
import { downloadFromS3, uploadToS3 } from "./s3.js";
import {
    renderManagedImageVariants,
    type DisplayImage,
    type ImagePurpose,
} from "./managedImageVariants.js";

interface Settings {
    bucketName: string;
    region: string;
}
const maxPixels = 16_000_000;
const uploadLifetimeMs = 24 * 60 * 60 * 1000;
const contentType = "image/webp";
export type AssetScope = { organizationId: number } | { projectId: number };
type StagedAsset = AssetScope & { userId: string; assetSlugId: string };

async function uploadDisplayImages({
    settings,
    assetSlugId,
    images,
}: {
    settings: Settings;
    assetSlugId: string;
    images: readonly DisplayImage[];
}) {
    const abortSignal = AbortSignal.timeout(10_000);
    for (const { variant, buffer } of images) {
        await uploadToS3({
            ...settings,
            s3Key: managedImageVariantKey({ assetSlugId, variant }),
            buffer,
            contentType,
            abortSignal,
        });
    }
}

export function createManagedMedia({
    db,
    settings,
}: {
    db: Parameters<typeof getPrimaryDatabase>[0];
    settings: Settings | undefined;
}) {
    const primary = getPrimaryDatabase(db);
    const { banners, logos } = projectImageReferences(primary);
    const cover = or(
        and(isNull(org.deletedAt), eq(org.coverMediaAssetId, media.id)),
        exists(banners),
    );
    const logo = or(
        and(
            isNull(org.deletedAt),
            or(
                eq(org.logoMediaAssetId, media.id),
                exists(
                    primary
                        .select({ id: locale.id })
                        .from(locale)
                        .where(
                            and(
                                eq(locale.organizationId, org.id),
                                eq(locale.logoMediaAssetId, media.id),
                            ),
                        ),
                ),
            ),
        ),
        exists(logos),
    );
    const published = and(
        isNull(media.retiredAt),
        isNotNull(media.readyAt),
        or(cover, logo),
    );
    return {
        enabled: settings !== undefined,
        async backfill({
            apply,
            repair = false,
        }: {
            apply: boolean;
            repair?: boolean;
        }) {
            if (!settings)
                throw httpErrors.serviceUnavailable(
                    "Image storage is unavailable",
                );
            const pending = and(
                published,
                repair ? undefined : isNull(media.displayVariants),
            );
            if (!apply) {
                const count = await primary.$count(
                    primary
                        .select({ id: media.id })
                        .from(media)
                        .leftJoin(org, eq(org.id, media.organizationId))
                        .where(pending)
                        .as("pending_images"),
                );
                return { count, failed: 0 };
            }
            let after = 0;
            let count = 0;
            let failed = 0;
            for (;;) {
                const batch = await primary
                    .select({
                        id: media.id,
                        assetSlugId: media.slugId,
                        cover: sql<boolean>`${cover}`,
                    })
                    .from(media)
                    .leftJoin(org, eq(org.id, media.organizationId))
                    .where(and(gt(media.id, after), pending))
                    .orderBy(media.id)
                    .limit(100);
                if (!batch.length) return { count, failed };
                for (const asset of batch) {
                    after = asset.id;
                    count++;
                    try {
                        const { assetSlugId } = asset;
                        const master = await downloadFromS3({
                            ...settings,
                            s3Key: managedImageObjectKey(assetSlugId),
                        });
                        const images = await renderManagedImageVariants({
                            master,
                            purpose: asset.cover ? "cover" : "logo",
                        });
                        await primary.transaction(async (tx) => {
                            const active = await tx
                                .update(media)
                                .set({
                                    displayVariants: images.map(
                                        (image) => image.variant,
                                    ),
                                })
                                .where(
                                    and(
                                        eq(media.id, asset.id),
                                        isNull(media.retiredAt),
                                        repair
                                            ? undefined
                                            : isNull(media.displayVariants),
                                    ),
                                )
                                .returning({ id: media.id });
                            if (!active.length) return;
                            await uploadDisplayImages({
                                settings,
                                assetSlugId,
                                images,
                            });
                        });
                    } catch {
                        failed++;
                    }
                }
            }
        },
        async stage({
            file,
            purpose,
            assetSlugId,
            userId,
            importedFromLegacy = false,
            ...scope
        }: (
            | (StagedAsset & { importedFromLegacy?: false })
            | (AssetScope & {
                  importedFromLegacy: true;
                  userId?: undefined;
                  assetSlugId: string;
                  purpose: ImagePurpose;
              })
        ) & { file: File; purpose?: ImagePurpose }) {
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
                    importedFromLegacy,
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
            let displayVariants: string[] | undefined;
            if (purpose) {
                const images = await renderManagedImageVariants({
                    master: buffer,
                    purpose,
                });
                await uploadDisplayImages({ settings, assetSlugId, images });
                displayVariants = images.map((image) => image.variant);
            }
            const ready = await primary
                .update(media)
                .set({ readyAt: new Date(), displayVariants })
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
        async published({
            assetSlugId,
            variant: requested,
        }: {
            assetSlugId: string;
            variant?: ManagedImageVariant;
        }) {
            if (!settings) return undefined;
            const rows = await primary
                .select({ displayVariants: media.displayVariants })
                .from(media)
                .leftJoin(org, eq(org.id, media.organizationId))
                .where(and(eq(media.slugId, assetSlugId), published));
            const asset = rows.at(0);
            if (!asset) return undefined;
            const variant =
                requested &&
                asset.displayVariants?.includes(requested) === false
                    ? undefined
                    : requested;
            return {
                contentType,
                variant,
                async load() {
                    if (variant) {
                        try {
                            const buffer = await downloadFromS3({
                                ...settings,
                                s3Key: managedImageVariantKey({
                                    assetSlugId,
                                    variant,
                                }),
                            });
                            return { buffer, variant };
                        } catch (error) {
                            if (
                                !(error instanceof Error) ||
                                ![
                                    "NoSuchKey",
                                    "AccessDenied",
                                    "NotFound",
                                ].includes(error.name)
                            )
                                throw error;
                        }
                    }
                    const buffer = await downloadFromS3({
                        ...settings,
                        s3Key: managedImageObjectKey(assetSlugId),
                    });
                    return { buffer, variant: undefined };
                },
            };
        },
    };
}

export async function attachStagedMedia({
    tx,
    assetSlugId,
    userId,
    ...scope
}: StagedAsset & { tx: PostgresTransaction }) {
    const rows = await tx
        .update(media)
        .set({ attachedAt: new Date() })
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
        .returning({ id: media.id });
    const asset = rows.at(0);
    if (!asset) throw httpErrors.gone("Image upload is unavailable");
    return asset.id;
}
