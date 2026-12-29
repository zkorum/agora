/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { and, eq, exists, isNull, or } from "drizzle-orm";
import type { ReplicaDatabase } from "./dbTypes.js";
import {
    mediaAssetTable as media,
    projectTable as project,
    projectContactTable as contact,
    projectContentTable as content,
    projectContentBannerLocalizationTable as banner,
    projectExternalOrganizationTable as external,
    projectExternalOrganizationLocalizationTable as translation,
    projectOrganizationAttributionTable as credit,
} from "./schema.js";

type Reader = Pick<ReplicaDatabase, "select">;

export function activeExternalOrganization(db: Reader) {
    return and(
        isNull(external.deletedAt),
        exists(
            db
                .select({ id: project.id })
                .from(project)
                .where(
                    and(
                        eq(project.id, external.projectId),
                        isNull(project.deletedAt),
                    ),
                ),
        ),
        or(
            exists(
                db
                    .select({ id: credit.id })
                    .from(credit)
                    .where(
                        and(
                            eq(credit.projectId, external.projectId),
                            eq(credit.externalOrganizationId, external.id),
                            isNull(credit.deletedAt),
                        ),
                    ),
            ),
            exists(
                db
                    .select({ id: contact.id })
                    .from(contact)
                    .where(
                        and(
                            eq(contact.projectId, external.projectId),
                            eq(contact.externalOrganizationId, external.id),
                            isNull(contact.deletedAt),
                        ),
                    ),
            ),
        ),
    );
}

export function projectImageReferences(db: Reader) {
    const banners = db
        .select({ id: content.id })
        .from(project)
        .innerJoin(content, eq(content.id, project.currentContentId))
        .where(
            and(
                eq(project.id, media.projectId),
                isNull(project.deletedAt),
                isNull(content.deletedAt),
                or(
                    eq(content.bannerMediaAssetId, media.id),
                    exists(
                        db
                            .select({ id: banner.id })
                            .from(banner)
                            .where(
                                and(
                                    eq(banner.projectContentId, content.id),
                                    eq(banner.bannerMediaAssetId, media.id),
                                    isNull(banner.deletedAt),
                                ),
                            ),
                    ),
                ),
            ),
        );
    const logos = db
        .select({ id: external.id })
        .from(external)
        .where(
            and(
                eq(external.projectId, media.projectId),
                activeExternalOrganization(db),
                or(
                    eq(external.logoMediaAssetId, media.id),
                    exists(
                        db
                            .select({ id: translation.id })
                            .from(translation)
                            .where(
                                and(
                                    eq(
                                        translation.externalOrganizationId,
                                        external.id,
                                    ),
                                    eq(translation.logoMediaAssetId, media.id),
                                    isNull(translation.deletedAt),
                                ),
                            ),
                    ),
                ),
            ),
        );
    return { banners, logos };
}
