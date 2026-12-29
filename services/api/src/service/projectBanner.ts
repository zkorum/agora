import { createHash } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { and, eq, isNull } from "drizzle-orm";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    mediaAssetTable as mediaAsset,
    projectContentTable as content,
    projectTable as project,
} from "@/shared-backend/schema.js";
import type { SaveProjectBannerRequest } from "@/shared/types/project-banner.js";
import { toUnionUndefined } from "@/shared/shared.js";
import {
    managedMediaUrl,
    resolvePublicImageUrl,
} from "@/utils/organizationLogic.js";
import { projectManagementMembership } from "./draftManagementAccess.js";
import { resolveProjectBannerGradient } from "./projectBannerGradient.js";
import { attachStagedMedia, type createManagedMedia } from "./managedMedia.js";
import {
    withProjectOwnershipTransaction,
    type ProjectOwnershipDatabase,
} from "./projectOwnership.js";

interface Scope {
    userId: string;
    projectSlugId: string;
}

async function readDefaultBanner({
    tx,
    userId,
    projectSlugId,
    lock = false,
}: Scope & { tx: PostgresTransaction; lock?: boolean }) {
    const query = tx
        .select({
            projectId: project.id,
            title: project.title,
            currentContentId: project.currentContentId,
            bannerGradient: content.bannerGradient,
            bannerPath: content.bannerPath,
            bannerIsFullPath: content.bannerIsFullPath,
            assetSlugId: mediaAsset.slugId,
        })
        .from(project)
        .leftJoin(content, eq(content.id, project.currentContentId))
        .leftJoin(mediaAsset, eq(mediaAsset.id, content.bannerMediaAssetId))
        .where(
            and(
                eq(project.slugId, projectSlugId),
                isNull(project.deletedAt),
                isNull(content.deletedAt),
                projectManagementMembership({ db: tx, userId }),
            ),
        );
    const rows = await (lock ? query.for("update", { of: project }) : query);
    const row = rows.at(0);
    if (!row) throw httpErrors.notFound("Project not found");
    return row;
}

export function createProjectBannerEditor({
    db,
    media,
    mediaOrigin,
    baseImageServiceUrl,
}: {
    db: ProjectOwnershipDatabase;
    media: ReturnType<typeof createManagedMedia>;
    mediaOrigin: string;
    baseImageServiceUrl: string;
}) {
    const primary = getPrimaryDatabase(db);

    function present({
        projectId,
        bannerGradient,
        bannerPath,
        bannerIsFullPath,
        assetSlugId,
    }: Pick<
        Awaited<ReturnType<typeof readDefaultBanner>>,
        | "projectId"
        | "bannerGradient"
        | "bannerPath"
        | "bannerIsFullPath"
        | "assetSlugId"
    >) {
        const revision = createHash("sha256")
            .update(
                JSON.stringify([
                    bannerPath,
                    bannerPath !== null && bannerIsFullPath,
                    assetSlugId,
                    bannerGradient,
                ]),
            )
            .digest("hex");
        const url = assetSlugId
            ? managedMediaUrl({ origin: mediaOrigin, assetSlugId })
            : resolvePublicImageUrl({
                  imagePath: bannerPath,
                  isFullImagePath: bannerIsFullPath ?? false,
                  baseImageServiceUrl,
              });
        return {
            revision,
            uploadsEnabled: media.enabled,
            automaticGradient: resolveProjectBannerGradient({ projectId }),
            gradient: toUnionUndefined(bannerGradient),
            banner: url
                ? { url, assetSlugId: assetSlugId ?? undefined }
                : undefined,
        };
    }

    return {
        read(scope: Scope) {
            return primary.transaction(
                async (tx) =>
                    present(await readDefaultBanner({ tx, ...scope })),
                { accessMode: "read only" },
            );
        },
        async upload({
            file,
            assetSlugId,
            ...scope
        }: Scope & { file: File; assetSlugId: string }) {
            const { projectId } = await primary.transaction((tx) =>
                readDefaultBanner({ tx, ...scope }),
            );
            return await media.stage({
                purpose: "cover",
                file,
                assetSlugId,
                projectId,
                userId: scope.userId,
            });
        },
        save({
            input,
            userId,
        }: {
            input: SaveProjectBannerRequest;
            userId: string;
        }) {
            return withProjectOwnershipTransaction({
                db,
                retrySerializationFailure: true,
                operation: async (tx) => {
                    const scope = {
                        userId,
                        projectSlugId: input.projectSlugId,
                    };
                    const row = await readDefaultBanner({
                        tx,
                        ...scope,
                        lock: true,
                    });
                    const state = present(row);
                    if (state.revision !== input.expectedRevision)
                        throw httpErrors.conflict("Project banner changed");

                    const assetSlugId =
                        input.change.kind === "replace"
                            ? input.change.assetSlugId
                            : null;
                    const bannerMediaAssetId =
                        assetSlugId === null
                            ? null
                            : await attachStagedMedia({
                                  tx,
                                  userId,
                                  projectId: row.projectId,
                                  assetSlugId,
                              });
                    const values = {
                        bannerGradient:
                            input.change.kind === "gradient"
                                ? input.change.gradient
                                : null,
                        bannerMediaAssetId,
                        bannerPath: null,
                        bannerIsFullPath: false,
                    };
                    if (row.currentContentId !== null) {
                        await tx
                            .update(content)
                            .set(values)
                            .where(eq(content.id, row.currentContentId));
                    } else if (input.change.kind !== "remove") {
                        // Older projects can still have only a title on the project row.
                        const created = (
                            await tx
                                .insert(content)
                                .values({
                                    ...values,
                                    projectId: row.projectId,
                                    title: row.title,
                                })
                                .returning({ id: content.id })
                        ).at(0);
                        if (!created) throw httpErrors.internalServerError();
                        await tx
                            .update(project)
                            .set({ currentContentId: created.id })
                            .where(eq(project.id, row.projectId));
                    } else {
                        return state;
                    }
                    return present({
                        ...values,
                        assetSlugId,
                        projectId: row.projectId,
                    });
                },
            });
        },
    };
}
