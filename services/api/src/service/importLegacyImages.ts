import { and, eq, exists, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { generateRandomSlugId } from "@/shared/slugId.js";
import { organizationImageMaxBytes } from "@/shared/types/organization-profile.js";
import type {
    getPrimaryDatabase,
    PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    mediaAssetTable as media,
    organizationTable as org,
    organizationLocalizationTable as locale,
    projectTable as project,
    projectContentTable as content,
    projectContentBannerLocalizationTable as banner,
    projectExternalOrganizationTable as external,
    projectExternalOrganizationLocalizationTable as translation,
} from "@/shared-backend/schema.js";
import { activeExternalOrganization } from "@/shared-backend/projectImageReferences.js";
import type { AssetScope, createManagedMedia } from "./managedMedia.js";

type Primary = ReturnType<typeof getPrimaryDatabase>;
interface Reference {
    scope: AssetScope;
    purpose: "logo" | "cover";
    path: string;
    full: boolean;
    attach: (input: {
        tx: PostgresTransaction;
        id: number;
    }) => Promise<{ id: number }[]>;
}

function trustedSource({
    path,
    full,
    baseImageServiceUrl,
}: Pick<Reference, "path" | "full"> & { baseImageServiceUrl: string }) {
    const base = new URL(baseImageServiceUrl);
    const url = URL.parse(full ? path : baseImageServiceUrl + path);
    if (
        url?.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
    )
        return;
    if (url.origin === "https://agora-org-logos.s3.eu-west-1.amazonaws.com")
        return url;
    if (
        url.origin === base.origin &&
        url.pathname.startsWith(base.pathname) &&
        !/%(?:2e|2f|5c|25)/i.test(url.pathname)
    )
        return url;
}

async function download(url: URL) {
    const response = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(15000),
    });
    if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Error("Legacy image unavailable");
    }
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    const reader = response.body.getReader();
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > organizationImageMaxBytes) {
            await reader.cancel();
            throw new Error("Legacy image too large");
        }
        chunks.push(value);
    }
    return new File(chunks, "image");
}

async function* references(db: Primary): AsyncGenerator<Reference> {
    const activeProject = and(
        isNull(project.deletedAt),
        isNull(content.deletedAt),
        eq(project.currentContentId, content.id),
    );
    const activeExternal = activeExternalOrganization(db);
    const currentBanner = exists(
        db
            .select({ id: content.id })
            .from(content)
            .innerJoin(project, eq(project.id, content.projectId))
            .where(and(activeProject, eq(content.id, banner.projectContentId))),
    );
    const currentContent = exists(
        db
            .select({ id: project.id })
            .from(project)
            .where(
                and(
                    eq(project.id, content.projectId),
                    eq(project.currentContentId, content.id),
                    isNull(project.deletedAt),
                ),
            ),
    );
    const activeTranslation = and(
        isNull(translation.deletedAt),
        exists(
            db
                .select({ id: external.id })
                .from(external)
                .where(
                    and(
                        eq(external.id, translation.externalOrganizationId),
                        activeExternal,
                    ),
                ),
        ),
    );
    const activeLocale = and(
        eq(locale.inheritDefaultLogo, false),
        exists(
            db
                .select({ id: org.id })
                .from(org)
                .where(
                    and(
                        eq(org.id, locale.organizationId),
                        isNull(org.deletedAt),
                    ),
                ),
        ),
    );
    const translatedProject = db
        .select({ id: external.projectId })
        .from(external)
        .where(eq(external.id, translation.externalOrganizationId));
    for (const { table, active, ownerId } of [
        { table: org, active: isNull(org.deletedAt), ownerId: org.id },
        { table: locale, active: activeLocale, ownerId: locale.organizationId },
        {
            table: external,
            active: activeExternal,
            ownerId: external.projectId,
        },
        {
            table: translation,
            active: activeTranslation,
            ownerId: sql<number>`(${translatedProject})`,
        },
    ]) {
        const eligible = and(
            active,
            isNotNull(table.imagePath),
            isNull(table.logoMediaAssetId),
        );
        const rows = await db
            .select({
                id: table.id,
                path: table.imagePath,
                full: table.isFullImagePath,
                owner: ownerId,
            })
            .from(table)
            .where(eligible);
        for (const { id: rowId, path, full, owner } of rows) {
            if (!path) continue;
            yield {
                path,
                full,
                purpose: "logo",
                scope:
                    table === org || table === locale
                        ? { organizationId: owner }
                        : { projectId: owner },
                attach: async ({ tx, id }) =>
                    await tx
                        .update(table)
                        .set({ logoMediaAssetId: id })
                        .where(
                            and(
                                eligible,
                                eq(table.id, rowId),
                                eq(ownerId.getSQL(), owner),
                                eq(table.imagePath, path),
                                eq(table.isFullImagePath, full),
                            ),
                        )
                        .returning({ id: table.id }),
            };
        }
    }
    const bannerProject = db
        .select({ id: content.projectId })
        .from(content)
        .where(eq(content.id, banner.projectContentId));
    for (const { table, active, ownerId } of [
        { table: content, active: currentContent, ownerId: content.projectId },
        {
            table: banner,
            active: currentBanner,
            ownerId: sql<number>`(${bannerProject})`,
        },
    ]) {
        const eligible = and(
            isNull(table.deletedAt),
            isNull(table.bannerMediaAssetId),
            isNotNull(table.bannerPath),
            active,
        );
        const rows = await db
            .select({
                id: table.id,
                path: table.bannerPath,
                full: table.bannerIsFullPath,
                projectId: ownerId,
            })
            .from(table)
            .where(eligible);
        for (const { id: rowId, path, full, projectId } of rows) {
            if (!path) continue;
            yield {
                path,
                full,
                purpose: "cover",
                scope: { projectId },
                attach: async ({ tx, id }) =>
                    await tx
                        .update(table)
                        .set({ bannerMediaAssetId: id })
                        .where(
                            and(
                                eligible,
                                eq(table.id, rowId),
                                eq(ownerId.getSQL(), projectId),
                                eq(table.bannerPath, path),
                                eq(table.bannerIsFullPath, full),
                            ),
                        )
                        .returning({ id: table.id }),
            };
        }
    }
}

export async function importLegacyImages({
    db,
    storage,
    apply,
    baseImageServiceUrl,
}: {
    db: Primary;
    storage: ReturnType<typeof createManagedMedia>;
    apply: boolean;
    baseImageServiceUrl: string;
}) {
    const result = { eligible: 0, imported: 0, skipped: 0, failed: 0 };
    for await (const reference of references(db)) {
        const url = trustedSource({ ...reference, baseImageServiceUrl });
        if (!url) {
            result.skipped++;
            continue;
        }
        result.eligible++;
        if (!apply) continue;
        try {
            const assetSlugId = generateRandomSlugId(16);
            await storage.stage({
                ...reference.scope,
                importedFromLegacy: true,
                assetSlugId,
                purpose: reference.purpose,
                file: await download(url),
            });
            await db.transaction(async (tx) => {
                const attached = await tx
                    .update(media)
                    .set({ attachedAt: new Date() })
                    .where(
                        and(
                            eq(media.slugId, assetSlugId),
                            eq(media.importedFromLegacy, true),
                            isNotNull(media.readyAt),
                            isNull(media.attachedAt),
                            isNull(media.retiredAt),
                            gt(media.expiresAt, sql`clock_timestamp()`),
                        ),
                    )
                    .returning({ id: media.id });
                const asset = attached.at(0);
                if (
                    !asset ||
                    !(await reference.attach({ tx, id: asset.id })).length
                )
                    throw new Error("Legacy image changed");
            });
            result.imported++;
        } catch {
            result.failed++;
        }
    }
    return result;
}
