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
import type { legacyImageMessages } from "../logging/messages.js";
import {
    prepareImageMaster,
    type AssetScope,
    type createManagedMedia,
} from "./managedMedia.js";
import { renderManagedImageVariants } from "./managedImageVariants.js";

type Outcome = keyof typeof legacyImageMessages;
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
}: Pick<Reference, "path" | "full"> & { baseImageServiceUrl: string }):
    | URL
    | Outcome {
    const base = new URL(baseImageServiceUrl);
    const url = URL.parse(full ? path : baseImageServiceUrl + path);
    if (!url) return "invalidUrl";
    if (url.protocol !== "https:") return "insecure";
    if (url.username || url.password) return "credentials";
    if (url.search || url.hash) return "parameters";
    if (url.origin === "https://agora-org-logos.s3.eu-west-1.amazonaws.com")
        return url;
    if (url.origin !== base.origin) return "origin";
    if (
        !url.pathname.startsWith(base.pathname) ||
        /%(?:2e|2f|5c|25)/i.test(url.pathname)
    )
        return "path";
    return url;
}

async function download(url: URL): Promise<File | Outcome> {
    const signal = AbortSignal.timeout(15000);
    try {
        const response = await fetch(url, {
            redirect: "manual",
            signal,
        });
        if (!response.ok || !response.body) {
            await response.body?.cancel();
            if ([301, 302, 303, 307, 308].includes(response.status))
                return "redirect";
            if (response.status === 401 || response.status === 403)
                return "forbidden";
            if (response.status === 404) return "missing";
            return "unavailable";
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
                return "oversized";
            }
            chunks.push(value);
        }
        return new File(chunks, "image");
    } catch {
        return signal.aborted ? "timeout" : "network";
    }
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
    mode,
    baseImageServiceUrl,
}: {
    db: Primary;
    baseImageServiceUrl: string;
} & (
    | { mode: "inspect" | "diagnose"; storage?: never }
    | {
          mode: "apply";
          storage: Pick<ReturnType<typeof createManagedMedia>, "stage">;
      }
)) {
    const outcomes = new Map<Outcome, number>();
    function count(outcome: Outcome) {
        outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
    }
    const result = {
        eligible: 0,
        imported: 0,
        skipped: 0,
        failed: 0,
        outcomes,
    };
    for await (const reference of references(db)) {
        const url = trustedSource({ ...reference, baseImageServiceUrl });
        if (typeof url === "string") {
            count(url);
            result.skipped++;
            continue;
        }
        result.eligible++;
        if (mode === "inspect") continue;
        const file = await download(url);
        if (typeof file === "string") {
            count(file);
            result.failed++;
            continue;
        }
        if (mode !== "apply") {
            const master = await prepareImageMaster(file);
            if (typeof master === "string") {
                count(master);
                result.failed++;
                continue;
            }
            try {
                await renderManagedImageVariants({
                    master,
                    purpose: reference.purpose,
                });
                count("valid");
            } catch {
                count("variants");
                result.failed++;
            }
            continue;
        }
        let failure: Outcome = "staging";
        try {
            const assetSlugId = generateRandomSlugId(16);
            await storage.stage({
                ...reference.scope,
                importedFromLegacy: true,
                assetSlugId,
                purpose: reference.purpose,
                file,
            });
            failure = "attachment";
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
                ) {
                    failure = "changed";
                    throw new Error("Legacy image changed");
                }
            });
            result.imported++;
        } catch {
            count(failure);
            result.failed++;
        }
    }
    return result;
}
