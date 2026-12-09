import {
    and,
    asc,
    countDistinct,
    desc,
    eq,
    exists,
    gt,
    ilike,
    inArray,
    isNull,
    notInArray,
    or,
    sql,
} from "drizzle-orm";
import {
    organizationLocalizationTable as localization,
    organizationTable as organization,
    projectContentTable as content,
    projectExternalOrganizationLocalizationTable as externalLocalization,
    projectExternalOrganizationTable as external,
    projectOrganizationAttributionTable as credit,
    projectTable as project,
} from "@/shared-backend/schema.js";
import {
    getDisplayLanguageFallbackChain,
    type SupportedDisplayLanguageCodes,
} from "@/shared/languages.js";
import { toUnionUndefined } from "@/shared/shared.js";
import { resolvePublicImageUrl } from "@/utils/organizationLogic.js";
import { optionalHttpsUrl } from "@/utils/url.js";
import {
    directoryProject,
    literalSearch,
    type ExploreReader,
} from "./directory.js";

export interface OrganizationCursor {
    displayName: string;
    organizationSlug: string;
}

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

export function projectCreditedToOrganization({
    db,
    slug,
}: {
    db: ExploreReader["db"];
    slug: string;
}) {
    return db
        .select({ id: credit.projectId })
        .from(credit)
        .innerJoin(organization, eq(organization.id, credit.organizationId))
        .where(
            and(
                eq(credit.projectId, project.id),
                isNull(credit.deletedAt),
                eq(organization.slug, slug),
                organizationIsListed(),
            ),
        );
}

function listedOrganizations({ db, displayLanguage }: ExploreReader) {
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
        .where(organizationIsListed())
        .as("listed_org");
}

function publicCredits(reader: ExploreReader) {
    const { db, displayLanguage } = reader;
    const org = listedOrganizations(reader);
    const preference = localizationOrder({
        displayLanguage,
        localizedLanguage: externalLocalization.languageCode,
        defaultLanguage: external.defaultLanguageCode,
    });
    const localized = db
        .select({
            name: externalLocalization.displayName,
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
            displayName: org.displayName,
            imagePath: org.imagePath,
            isFullImagePath: org.isFullImagePath,
            organizationSlug: sql<string | null>`${org.slug}`.as(
                "organization_slug",
            ),
        })
        .from(credit)
        .innerJoin(org, eq(org.id, credit.organizationId))
        .where(isNull(credit.deletedAt));
    const externalCredits = db
        .select({
            ...fields,
            displayName:
                sql<string>`coalesce(${localized.name}, ${external.displayName})`.as(
                    "display_name",
                ),
            imagePath: sql<
                string | null
            >`case when ${localized.name} is null then ${external.imagePath} else ${localized.imagePath} end`.as(
                "image_path",
            ),
            isFullImagePath:
                sql<boolean>`coalesce(${localized.isFullImagePath}, ${external.isFullImagePath})`.as(
                    "is_full_image_path",
                ),
            organizationSlug: sql<string | null>`null::text`.as(
                "organization_slug",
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
        .where(isNull(credit.deletedAt));
    return registeredCredits.unionAll(externalCredits).as("public_credit");
}

export function matchesPublicCredit({
    reader,
    pattern,
}: {
    reader: ExploreReader;
    pattern: string;
}) {
    const publicCredit = publicCredits(reader);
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
    role: typeof credit.$inferSelect.role;
    displayName: string;
    organizationSlug: string | undefined;
    imageUrl: string | undefined;
}

export async function readProjectCredits({
    reader,
    projectIds,
}: {
    reader: ExploreReader;
    projectIds: number[];
}) {
    const grouped = new Map<number, ExploreCredit[]>();
    if (!projectIds.length) return grouped;
    const publicCredit = publicCredits(reader);
    const rows = await reader.db
        .select()
        .from(publicCredit)
        .where(inArray(publicCredit.projectId, projectIds))
        .orderBy(publicCredit.role, publicCredit.sortOrder);
    for (const row of rows) {
        const attribution = {
            role: row.role,
            displayName: row.displayName,
            organizationSlug: toUnionUndefined(row.organizationSlug),
            imageUrl: resolvePublicImageUrl({
                imagePath: row.imagePath,
                isFullImagePath: row.isFullImagePath,
                baseImageServiceUrl: reader.baseImageServiceUrl,
            }),
        };
        const group = grouped.get(row.projectId);
        if (group) group.push(attribution);
        else grouped.set(row.projectId, [attribution]);
    }
    return grouped;
}

export async function readExploreOrganizations({
    reader,
    slug,
    query,
    cursor,
    limit,
}: {
    reader: ExploreReader;
    slug?: string;
    query?: string;
    cursor?: OrganizationCursor;
    limit: number;
}) {
    const { db, baseImageServiceUrl, displayLanguage } = reader;
    const org = listedOrganizations(reader);
    // Both sorting and continuation must use the same ICU collation as each other.
    const nameOrder = sql<string>`${org.displayName} collate ${sql.identifier(`${displayLanguage}-x-icu`)}`;
    const projectCount = db
        .select({ count: countDistinct(project.id) })
        .from(credit)
        .innerJoin(project, eq(project.id, credit.projectId))
        .innerJoin(content, eq(content.id, project.currentContentId))
        .where(
            and(
                eq(credit.organizationId, org.id),
                isNull(credit.deletedAt),
                directoryProject(),
            ),
        );
    const rows = await db
        .select({
            organizationSlug: org.slug,
            displayName: org.displayName,
            description: org.description,
            websiteUrl: org.websiteUrl,
            imagePath: org.imagePath,
            isFullImagePath: org.isFullImagePath,
            projectCount: sql<number>`(${projectCount})`.mapWith(Number),
        })
        .from(org)
        .where(
            and(
                slug !== undefined ? eq(org.slug, slug) : undefined,
                query?.trim()
                    ? ilike(org.displayName, literalSearch(query))
                    : undefined,
                cursor
                    ? or(
                          gt(nameOrder, cursor.displayName),
                          and(
                              eq(nameOrder, cursor.displayName),
                              gt(org.slug, cursor.organizationSlug),
                          ),
                      )
                    : undefined,
            ),
        )
        .orderBy(asc(nameOrder), asc(org.slug))
        .limit(limit + 1);
    const organizations = rows.slice(0, limit).map((row) => ({
        organizationSlug: row.organizationSlug,
        displayName: row.displayName,
        description: toUnionUndefined(row.description),
        websiteUrl: optionalHttpsUrl(row.websiteUrl),
        imageUrl: resolvePublicImageUrl({
            imagePath: row.imagePath,
            isFullImagePath: row.isFullImagePath,
            baseImageServiceUrl,
        }),
        projectCount: row.projectCount,
    }));
    const last = organizations.at(-1);
    return {
        organizations,
        nextCursor:
            last && rows.length > limit
                ? {
                      displayName: last.displayName,
                      organizationSlug: last.organizationSlug,
                  }
                : undefined,
    };
}
