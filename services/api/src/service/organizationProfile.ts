import { createHash } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { and, asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { z } from "zod";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    mediaAssetTable,
    organizationHandleTable as handles,
    organizationLocalizationTable as locale,
    organizationTable as org,
} from "@/shared-backend/schema.js";
import type {
    organizationProfileEditState,
    saveOrganizationProfileRequest,
    uploadOrganizationImageRequest,
} from "@/shared/types/organization-profile.js";
import {
    managedMediaUrl,
    resolvePublicImageUrl,
} from "@/utils/organizationLogic.js";
import { optionalHttpsUrl } from "@/utils/url.js";
import { lockAuthorizedOrganization } from "./organizationHandles.js";
import { attachStagedMedia, type createManagedMedia } from "./managedMedia.js";

type State = z.infer<typeof organizationProfileEditState>;
type Save = z.infer<typeof saveOrganizationProfileRequest>;
type Access = Pick<Save, "organizationSlugId"> & { userId: string };
const logo = alias(mediaAssetTable, "profile_logo");
const cover = alias(mediaAssetTable, "profile_cover");
const fingerprint = (value: unknown) =>
    createHash("sha256")
        .update(JSON.stringify(value ?? null))
        .digest("base64url");
const slots = [
    "original",
    "localizations",
    "logo",
    "cover",
    "websiteUrl",
] as const;

export function createOrganizationProfileEditor({
    db,
    media,
    origin,
    baseImageServiceUrl,
}: {
    db: Parameters<typeof getPrimaryDatabase>[0];
    media: ReturnType<typeof createManagedMedia>;
    origin: string;
    baseImageServiceUrl: string;
}) {
    const primary = getPrimaryDatabase(db);
    async function read({
        tx,
        organizationId,
    }: {
        tx: PostgresTransaction;
        organizationId: number;
    }) {
        const organizations = await tx
            .select({
                organizationHandle: handles.handle,
                defaultLanguageCode: org.defaultLanguageCode,
                displayName: org.displayName,
                websiteUrl: org.websiteUrl,
                description: org.description,
                imagePath: org.imagePath,
                isFullImagePath: org.isFullImagePath,
                logoSlugId: logo.slugId,
                coverSlugId: cover.slugId,
            })
            .from(org)
            .innerJoin(
                handles,
                and(
                    eq(handles.organizationId, org.id),
                    eq(handles.isCurrent, true),
                ),
            )
            .leftJoin(logo, eq(logo.id, org.logoMediaAssetId))
            .leftJoin(cover, eq(cover.id, org.coverMediaAssetId))
            .where(eq(org.id, organizationId));
        const row = organizations.at(0);
        if (!row) throw httpErrors.notFound();
        const rows = await tx
            .select({
                languageCode: locale.languageCode,
                displayName: locale.displayName,
                description: locale.description,
            })
            .from(locale)
            .where(eq(locale.organizationId, organizationId))
            .orderBy(asc(locale.languageCode))
            .for("update");
        const image = (assetSlugId: string) => ({
            assetSlugId,
            url: managedMediaUrl({ origin, assetSlugId }),
        });
        const legacyUrl = resolvePublicImageUrl({
            ...row,
            baseImageServiceUrl,
        });
        const state = {
            organizationHandle: row.organizationHandle,
            websiteUrl: optionalHttpsUrl(row.websiteUrl),
            defaultLanguageCode: row.defaultLanguageCode,
            original: {
                displayName: row.displayName,
                description: row.description ?? "",
            },
            localizations: rows.filter(
                (entry) => entry.languageCode !== row.defaultLanguageCode,
            ),
            logo: row.logoSlugId
                ? image(row.logoSlugId)
                : legacyUrl
                  ? { url: legacyUrl }
                  : undefined,
            cover: row.coverSlugId ? image(row.coverSlugId) : undefined,
            uploadsEnabled: media.enabled,
        };
        const revision = [
            fingerprint(row.defaultLanguageCode),
            ...slots.map((slot) => fingerprint(state[slot])),
        ].join(".");
        return { rows, state: { ...state, revision } satisfies State };
    }

    return {
        get(access: Access) {
            return primary.transaction(async (tx) => {
                const organizationId = await lockAuthorizedOrganization({
                    tx,
                    ...access,
                });
                return (await read({ tx, organizationId })).state;
            });
        },
        async upload({
            file,
            assetSlugId,
            purpose,
            ...access
        }: z.infer<typeof uploadOrganizationImageRequest> & {
            userId: string;
        }) {
            const organizationId = await primary.transaction((tx) =>
                lockAuthorizedOrganization({ tx, ...access }),
            );
            return await media.stage({
                file,
                purpose,
                assetSlugId,
                organizationId,
                userId: access.userId,
            });
        },
        save({ input, userId }: { input: Save; userId: string }) {
            return primary.transaction(async (tx) => {
                const organizationId = await lockAuthorizedOrganization({
                    tx,
                    organizationSlugId: input.organizationSlugId,
                    userId,
                });
                const { state, rows } = await read({ tx, organizationId });
                const expected = input.expectedRevision.split(".");
                const current = state.revision.split(".");
                if (
                    expected[0] !== current[0] ||
                    slots.some(
                        (slot, index) =>
                            input[slot] !== undefined &&
                            expected[index + 1] !== current[index + 1],
                    )
                )
                    throw httpErrors.conflict("Organization profile changed");
                const localizations = input.localizations ?? [];
                const languages = new Set(
                    localizations.map((entry) => entry.languageCode),
                );
                if (
                    languages.size !== localizations.length ||
                    languages.has(state.defaultLanguageCode)
                )
                    throw httpErrors.badRequest(
                        "Invalid organization localization languages",
                    );
                const resolveChange = async (
                    change: NonNullable<Save["logo"]>,
                ) =>
                    change.kind === "remove"
                        ? null
                        : await attachStagedMedia({
                              tx,
                              organizationId,
                              userId,
                              assetSlugId: change.assetSlugId,
                          });
                const logoMediaAssetId =
                    input.logo && (await resolveChange(input.logo));
                const coverMediaAssetId =
                    input.cover && (await resolveChange(input.cover));
                const removeLogo = input.logo?.kind === "remove";
                const websiteUrl =
                    input.websiteUrl === "" ? null : input.websiteUrl;
                if (
                    input.original ||
                    input.logo ||
                    input.cover ||
                    websiteUrl !== undefined
                ) {
                    await tx
                        .update(org)
                        .set({
                            ...input.original,
                            websiteUrl,
                            logoMediaAssetId,
                            coverMediaAssetId,
                            ...(removeLogo
                                ? { imagePath: null, isFullImagePath: false }
                                : {}),
                            updatedAt: new Date(),
                        })
                        .where(eq(org.id, organizationId));
                }
                if (input.original || input.logo || websiteUrl !== undefined) {
                    await tx
                        .update(locale)
                        .set({
                            ...input.original,
                            websiteUrl,
                            ...(input.logo
                                ? {
                                      logoMediaAssetId: null,
                                      inheritDefaultLogo: true,
                                      imagePath: null,
                                      isFullImagePath: false,
                                  }
                                : {}),
                            updatedAt: new Date(),
                        })
                        .where(
                            and(
                                eq(locale.organizationId, organizationId),
                                eq(
                                    locale.languageCode,
                                    state.defaultLanguageCode,
                                ),
                            ),
                        );
                }
                for (const { languageCode, ...text } of localizations) {
                    if (
                        rows.some(
                            (entry) => entry.languageCode === languageCode,
                        )
                    ) {
                        await tx
                            .update(locale)
                            .set({ ...text, updatedAt: new Date() })
                            .where(
                                and(
                                    eq(locale.organizationId, organizationId),
                                    eq(locale.languageCode, languageCode),
                                ),
                            );
                    } else {
                        const inserted = await tx
                            .insert(locale)
                            .values({
                                ...text,
                                organizationId,
                                languageCode,
                                inheritDefaultLogo: true,
                            })
                            .onConflictDoNothing()
                            .returning({ id: locale.id });
                        if (!inserted.length)
                            throw httpErrors.conflict(
                                "Organization profile changed",
                            );
                    }
                }
                return (await read({ tx, organizationId })).state;
            });
        },
    };
}
