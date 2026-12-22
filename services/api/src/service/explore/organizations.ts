import {
    and,
    desc,
    eq,
    exists,
    ilike,
    inArray,
    isNull,
    notInArray,
    or,
    sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
    organizationHandleTable as handles,
    mediaAssetTable,
    organizationLocalizationTable as localization,
    organizationTable as organization,
    projectExternalOrganizationLocalizationTable as externalLocalization,
    projectExternalOrganizationTable as external,
    type projectOrganizationAttributionTable,
    projectTable as project,
} from "@/shared-backend/schema.js";
import {
    getDisplayLanguageFallbackChain,
    type SupportedDisplayLanguageCodes,
} from "@/shared/languages.js";
import { toUnionUndefined } from "@/shared/shared.js";
import { resolveOrganizationLogoUrl } from "@/utils/organizationLogic.js";
import { optionalHttpsUrl } from "@/utils/url.js";
import { projectCreditRows } from "../projectPublicCredits.js";
import type { ExploreReader } from "./directory.js";

/** Match resolveOrganizationLocalizationRow: a default language earlier in the
 * fallback chain wins over a stored translation in a later language. */
function localizationOrder({
    displayLanguage,
    localizedLanguage,
    defaultLanguage,
}: {
    displayLanguage: SupportedDisplayLanguageCodes;
    localizedLanguage:
        | typeof localization.languageCode
        | typeof externalLocalization.languageCode;
    defaultLanguage:
        | typeof organization.defaultLanguageCode
        | typeof external.defaultLanguageCode;
}) {
    const chain = getDisplayLanguageFallbackChain({
        languageCode: displayLanguage,
    });
    return {
        eligible: or(
            ...chain.map((language, index) =>
                and(
                    eq(localizedLanguage, language),
                    index
                        ? notInArray(defaultLanguage, chain.slice(0, index))
                        : undefined,
                ),
            ),
        ),
        order: chain.map((language) => desc(eq(localizedLanguage, language))),
    };
}

function organizationIsListed() {
    return and(
        eq(organization.directoryVisibility, "listed"),
        isNull(organization.deletedAt),
    );
}

export function localizedOrganizations({
    db,
    displayLanguage,
    listedOnly,
}: Pick<ExploreReader, "db" | "displayLanguage"> & { listedOnly: boolean }) {
    const preference = localizationOrder({
        displayLanguage,
        localizedLanguage: localization.languageCode,
        defaultLanguage: organization.defaultLanguageCode,
    });
    const localized = db
        .select()
        .from(localization)
        .where(
            and(
                eq(localization.organizationId, organization.id),
                preference.eligible,
            ),
        )
        .orderBy(...preference.order)
        .limit(1)
        .as("localized_organization");
    // Resolve before search/pagination so they use the same name as the card.
    return db
        .select({
            id: organization.id,
            slugId: organization.slugId,
            slug: organization.slug,
            displayName:
                sql<string>`coalesce(${localized.displayName}, ${organization.displayName})`.as(
                    "display_name",
                ),
            description: sql<
                string | null
            >`coalesce(${localized.description}, ${organization.description})`.as(
                "description",
            ),
            websiteUrl: sql<
                string | null
            >`coalesce(${localized.websiteUrl}, ${organization.websiteUrl})`.as(
                "website_url",
            ),
            logoMediaAssetId: sql<number | null>`case
                when ${localized.id} is null or ${localized.inheritDefaultLogo}
                    then ${organization.logoMediaAssetId}
                when ${localized.languageCode} = ${organization.defaultLanguageCode}
                    then coalesce(${localized.logoMediaAssetId}, ${organization.logoMediaAssetId})
                else ${localized.logoMediaAssetId}
            end`.as("logo_media_asset_id"),
            coverMediaAssetId: organization.coverMediaAssetId,
            defaultImagePath: sql<string | null>`${organization.imagePath}`.as(
                "default_image_path",
            ),
            defaultIsFullImagePath:
                sql<boolean>`${organization.isFullImagePath}`.as(
                    "default_is_full_image_path",
                ),
            inheritsDefaultLogo:
                sql<boolean>`coalesce(${localized.inheritDefaultLogo}, false)`.as(
                    "inherits_default_logo",
                ),
            imagePath: sql<
                string | null
            >`case when ${localized.id} is null then ${organization.imagePath} else ${localized.imagePath} end`.as(
                "image_path",
            ),
            isFullImagePath:
                sql<boolean>`coalesce(${localized.isFullImagePath}, ${organization.isFullImagePath})`.as(
                    "is_full_image_path",
                ),
        })
        .from(organization)
        .leftJoinLateral(localized, sql`true`)
        .where(
            listedOnly
                ? organizationIsListed()
                : isNull(organization.deletedAt),
        )
        .as("listed_org");
}

/** A public profile requires an active organization and a current handle.
 * Members can still manage an organization without a public address. */
export function organizationIdentityQuery(
    reader: Pick<ExploreReader, "db" | "displayLanguage">,
) {
    const org = localizedOrganizations({ ...reader, listedOnly: false });
    const logo = alias(mediaAssetTable, "public_organization_logo");
    const cover = alias(mediaAssetTable, "public_organization_cover");
    const query = reader.db
        .select({
            id: org.id,
            organizationSlugId: org.slugId,
            organizationHandle: handles.handle,
            displayName: org.displayName,
            description: org.description,
            websiteUrl: org.websiteUrl,
            logoSlugId: sql<string | null>`${logo.slugId}`.as("logo_slug_id"),
            coverSlugId: sql<string | null>`${cover.slugId}`.as(
                "cover_slug_id",
            ),
            imagePath: sql<
                string | null
            >`case when ${org.inheritsDefaultLogo} then ${org.defaultImagePath} else ${org.imagePath} end`.as(
                "image_path",
            ),
            isFullImagePath:
                sql<boolean>`case when ${org.inheritsDefaultLogo} then ${org.defaultIsFullImagePath} else ${org.isFullImagePath} end`.as(
                    "is_full_image_path",
                ),
        })
        .from(org)
        .leftJoin(logo, eq(logo.id, org.logoMediaAssetId))
        .leftJoin(cover, eq(cover.id, org.coverMediaAssetId));
    const currentHandle = and(
        eq(handles.organizationId, org.id),
        eq(handles.isCurrent, true),
    );
    return { query, currentHandle };
}

/** Profile pages and registered project credits use the same public identity. */
export function publicOrganizationIdentities(
    reader: Pick<ExploreReader, "db" | "displayLanguage">,
) {
    const { query, currentHandle } = organizationIdentityQuery(reader);
    return query
        .innerJoin(handles, currentHandle)
        .as("public_organization_identity");
}

function publicCredits({
    reader,
    source,
}: {
    reader: ExploreReader;
    source?: "public" | "explicit";
}) {
    const { db, displayLanguage } = reader;
    const credit = projectCreditRows({ db, source });
    const identity = publicOrganizationIdentities(reader);
    const preference = localizationOrder({
        displayLanguage,
        localizedLanguage: externalLocalization.languageCode,
        defaultLanguage: external.defaultLanguageCode,
    });
    const localized = db
        .select({
            languageCode: externalLocalization.languageCode,
            name: externalLocalization.displayName,
            websiteUrl: externalLocalization.websiteUrl,
            imagePath: externalLocalization.imagePath,
            isFullImagePath: externalLocalization.isFullImagePath,
        })
        .from(externalLocalization)
        .where(
            and(
                eq(externalLocalization.externalOrganizationId, external.id),
                isNull(externalLocalization.deletedAt),
                preference.eligible,
            ),
        )
        .orderBy(...preference.order)
        .limit(1)
        .as("external_localization");
    const fields = {
        projectId: credit.projectId,
        role: credit.role,
        sortOrder: credit.sortOrder,
    };
    const registeredCredits = db
        .select({
            ...fields,
            displayName: identity.displayName,
            websiteUrl: sql<string | null>`null::text`.as("website_url"),
            imagePath: identity.imagePath,
            isFullImagePath: identity.isFullImagePath,
            organizationSlugId: sql<
                string | null
            >`${identity.organizationSlugId}`.as("organization_slug_id"),
            organizationHandle: sql<
                string | null
            >`${identity.organizationHandle}`.as("organization_handle"),
            logoSlugId: identity.logoSlugId,
        })
        .from(credit)
        .innerJoin(identity, eq(identity.id, credit.organizationId));
    // Name-only variants inherit the main logo, but localized paths take priority.
    const externalCredits = db
        .select({
            ...fields,
            displayName:
                sql<string>`coalesce(${localized.name}, ${external.displayName})`.as(
                    "display_name",
                ),
            websiteUrl: sql<
                string | null
            >`coalesce(${localized.websiteUrl}, ${external.websiteUrl})`.as(
                "website_url",
            ),
            imagePath: sql<
                string | null
            >`coalesce(${localized.imagePath}, ${external.imagePath})`.as(
                "image_path",
            ),
            isFullImagePath:
                sql<boolean>`case when ${localized.imagePath} is null then ${external.isFullImagePath} else ${localized.isFullImagePath} end`.as(
                    "is_full_image_path",
                ),
            organizationSlugId: sql<string | null>`null::text`.as(
                "organization_slug_id",
            ),
            organizationHandle: sql<string | null>`null::text`.as(
                "organization_handle",
            ),
            logoSlugId: sql<
                string | null
            >`case when ${localized.languageCode} <> ${external.defaultLanguageCode} and ${localized.imagePath} is not null then null else ${mediaAssetTable.slugId} end`.as(
                "logo_slug_id",
            ),
        })
        .from(credit)
        .innerJoin(
            external,
            and(
                eq(external.id, credit.externalOrganizationId),
                eq(external.projectId, credit.projectId),
                isNull(external.deletedAt),
            ),
        )
        .leftJoinLateral(localized, sql`true`)
        .leftJoin(
            mediaAssetTable,
            eq(mediaAssetTable.id, external.logoMediaAssetId),
        );
    return registeredCredits.unionAll(externalCredits).as("public_credit");
}

export function matchesPublicCredit({
    reader,
    pattern,
}: {
    reader: ExploreReader;
    pattern: string;
}) {
    const publicCredit = publicCredits({ reader });
    return exists(
        reader.db
            .select({ id: publicCredit.projectId })
            .from(publicCredit)
            .where(
                and(
                    eq(publicCredit.projectId, project.id),
                    ilike(publicCredit.displayName, pattern),
                ),
            ),
    );
}

interface ExploreCredit {
    role: typeof projectOrganizationAttributionTable.$inferSelect.role;
    displayName: string;
    organizationHandle: string | undefined;
    organizationSlugId?: string;
    websiteUrl?: string;
    imageUrl: string | undefined;
}

export async function readProjectCredits({
    reader,
    projectIds,
    source,
}: {
    reader: ExploreReader;
    projectIds: number[];
    source?: "public" | "explicit";
}) {
    const grouped = new Map<number, ExploreCredit[]>();
    if (!projectIds.length) return grouped;
    const publicCredit = publicCredits({ reader, source });
    const rows = await reader.db
        .select()
        .from(publicCredit)
        .where(inArray(publicCredit.projectId, projectIds))
        .orderBy(publicCredit.role, publicCredit.sortOrder);
    for (const row of rows) {
        const attribution = {
            role: row.role,
            displayName: row.displayName,
            organizationHandle: toUnionUndefined(row.organizationHandle),
            organizationSlugId: toUnionUndefined(row.organizationSlugId),
            websiteUrl: optionalHttpsUrl(row.websiteUrl),
            imageUrl: resolveOrganizationLogoUrl({
                logoSlugId: row.logoSlugId,
                imagePath: row.imagePath,
                isFullImagePath: row.isFullImagePath,
                baseImageServiceUrl: reader.baseImageServiceUrl,
                mediaOrigin: reader.mediaOrigin,
            }),
        };
        const group = grouped.get(row.projectId);
        if (group) group.push(attribution);
        else grouped.set(row.projectId, [attribution]);
    }
    return grouped;
}
