import { insertWithShortPublicId } from "../shortPublicId.js";
import { legacyTranslationAccess } from "../legacyFeatureAccess.js";
import { closedInvitationDelivery } from "../organizationInvitationEmail.js";
import { endLockedMembership } from "../organizationMemberRoster.js";
import { authorizeOrganizationManagement } from "../organizationAuthorization.js";
import {
    organizationInvitationTable,
    organizationLocalizationTable,
    organizationMembershipTable,
    mediaAssetTable,
    organizationTable,
    projectOrganizationAttributionTable,
    projectContactTable,
    userTable,
} from "@/shared-backend/schema.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { and, asc, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { httpErrors } from "@fastify/sensible";
import { config, log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import type {
    AdminOrganizationOption,
    AdminOrganizationProperties,
    GetAllOrganizationsResponse,
    GetOrganizationDetailsResponse,
    GetOrganizationOptionsResponse,
    GetOrganizationMembersResponse,
    GetOrganizationsByUsernameResponse,
    UpdateOrganizationSlugResponse,
    UpdateOrganizationLocalizationRequest,
    UpdateOrganizationLocalizationResponse,
} from "@/shared/types/dto.js";
import type { OrganizationProperties } from "@/shared/types/zod.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { resolveOrganizationLogoUrl } from "@/utils/organizationLogic.js";
import { optionalHttpsUrl } from "@/utils/url.js";
import { setOrganizationMembershipRole } from "../projectAccess.js";
import type { OrganizationRole } from "@/shared/organizationAccess.js";

// Keep unlisted personal organizations after listed organizations in admin pickers.
const adminOrganizationOrder = [
    asc(eq(organizationTable.directoryVisibility, "unlisted")),
    asc(organizationTable.displayName),
    asc(organizationTable.slug),
];

function buildOrganizationProperties({
    logoSlugId,
    name,
    slug,
    description,
    imagePath,
    isFullImagePath,
    websiteUrl,
    baseImageServiceUrl,
}: {
    name: string;
    slug: string;
    description: string | null;
    logoSlugId: string | null;
    imagePath: string | null;
    isFullImagePath: boolean;
    websiteUrl: string | null;
    baseImageServiceUrl: string;
}): OrganizationProperties {
    const imageUrl = resolveOrganizationLogoUrl({
        variant: "logo-v1",
        logoSlugId,
        mediaOrigin: config.serverUrl,
        imagePath,
        isFullImagePath,
        baseImageServiceUrl,
    });
    const validWebsiteUrl = optionalHttpsUrl(websiteUrl);

    return {
        name,
        slug,
        description: description ?? "",
        ...(imageUrl === undefined ? {} : { imageUrl }),
        ...(validWebsiteUrl === undefined
            ? {}
            : { websiteUrl: validWebsiteUrl }),
    };
}

function optionalText(text: string | null): string | undefined {
    return text === null || text.trim() === "" ? undefined : text;
}

function isUniqueViolation(error: unknown): boolean {
    return (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
    );
}

interface GetAllOrganizationsProps {
    db: PostgresJsDatabase;
    baseImageServiceUrl: string;
    organizationSlug?: string;
    organizationIds?: readonly number[];
}

export async function getAllOrganizations({
    db,
    baseImageServiceUrl,
    organizationSlug,
    organizationIds: allowedOrganizationIds,
}: GetAllOrganizationsProps): Promise<GetAllOrganizationsResponse> {
    const organizationTableResponse = await db
        .select({
            id: organizationTable.id,
            name: organizationTable.displayName,
            slug: organizationTable.slug,
            defaultLanguageCode: organizationTable.defaultLanguageCode,
            logoSlugId: mediaAssetTable.slugId,
            description: organizationTable.description,
            imagePath: organizationTable.imagePath,
            isFullImagePath: organizationTable.isFullImagePath,
            websiteUrl: organizationTable.websiteUrl,
        })
        .from(organizationTable)
        .leftJoin(
            mediaAssetTable,
            eq(mediaAssetTable.id, organizationTable.logoMediaAssetId),
        )
        .where(
            and(
                isNull(organizationTable.deletedAt),
                allowedOrganizationIds === undefined
                    ? undefined
                    : inArray(organizationTable.id, [
                          ...allowedOrganizationIds,
                      ]),
                organizationSlug === undefined
                    ? undefined
                    : eq(organizationTable.slug, organizationSlug),
            ),
        )
        .orderBy(...adminOrganizationOrder);

    const organizationIds = organizationTableResponse.map(
        (organization) => organization.id,
    );
    const localizationRows =
        organizationIds.length === 0
            ? []
            : await db
                  .select({
                      organizationId:
                          organizationLocalizationTable.organizationId,
                      languageCode: organizationLocalizationTable.languageCode,
                      displayName: organizationLocalizationTable.displayName,
                      description: organizationLocalizationTable.description,
                      websiteUrl: organizationLocalizationTable.websiteUrl,
                      imagePath: organizationLocalizationTable.imagePath,
                      isFullImagePath:
                          organizationLocalizationTable.isFullImagePath,
                  })
                  .from(organizationLocalizationTable)
                  .where(
                      inArray(
                          organizationLocalizationTable.organizationId,
                          organizationIds,
                      ),
                  );

    const localizationsByOrganizationId = new Map<
        number,
        AdminOrganizationProperties["localizations"]
    >();
    for (const localization of localizationRows) {
        const localizations =
            localizationsByOrganizationId.get(localization.organizationId) ??
            [];
        const websiteUrl = optionalHttpsUrl(localization.websiteUrl);
        const imagePath = optionalText(localization.imagePath);
        localizations.push({
            languageCode: localization.languageCode,
            displayName: localization.displayName,
            description: localization.description,
            ...(websiteUrl === undefined ? {} : { websiteUrl }),
            ...(imagePath === undefined ? {} : { imagePath }),
            isFullImagePath: localization.isFullImagePath,
        });
        localizationsByOrganizationId.set(
            localization.organizationId,
            localizations,
        );
    }

    const organizationList: AdminOrganizationProperties[] = [];
    for (const response of organizationTableResponse) {
        organizationList.push({
            ...buildOrganizationProperties({
                logoSlugId: response.logoSlugId,
                name: response.name,
                slug: response.slug,
                description: response.description,
                imagePath: response.imagePath,
                isFullImagePath: response.isFullImagePath,
                websiteUrl: response.websiteUrl,
                baseImageServiceUrl,
            }),
            defaultLanguageCode: response.defaultLanguageCode,
            localizations: localizationsByOrganizationId.get(response.id) ?? [],
            ...legacyTranslationAccess,
        });
    }

    return {
        organizationList: organizationList,
    };
}

export async function getOrganizationDetails({
    db,
    baseImageServiceUrl,
    organizationSlug,
}: {
    db: PostgresJsDatabase;
    baseImageServiceUrl: string;
    organizationSlug: string;
}): Promise<Omit<GetOrganizationDetailsResponse, "permissions">> {
    const response = await getAllOrganizations({
        db,
        baseImageServiceUrl,
        organizationSlug,
    });
    return { organization: response.organizationList.at(0) };
}

export async function getOrganizationOptions({
    db,
    organizationIds: allowedOrganizationIds,
}: {
    db: PostgresJsDatabase;
    organizationIds?: readonly number[];
}): Promise<GetOrganizationOptionsResponse> {
    const organizationRows = await db
        .select({
            id: organizationTable.id,
            name: organizationTable.displayName,
            slug: organizationTable.slug,
        })
        .from(organizationTable)
        .where(
            and(
                isNull(organizationTable.deletedAt),
                allowedOrganizationIds === undefined
                    ? undefined
                    : inArray(organizationTable.id, [
                          ...allowedOrganizationIds,
                      ]),
            ),
        )
        .orderBy(...adminOrganizationOrder);

    const organizationList: AdminOrganizationOption[] = organizationRows.map(
        (organization) => ({
            name: organization.name,
            slug: organization.slug,
            ...legacyTranslationAccess,
        }),
    );

    return { organizationList };
}

export async function getOrganizationMembers({
    db,
    organizationName,
}: {
    db: PostgresJsDatabase;
    organizationName: string;
}): Promise<GetOrganizationMembersResponse> {
    const memberRows = await getPrimaryDatabase(db)
        .select({
            username: userTable.username,
            role: organizationMembershipTable.role,
        })
        .from(organizationMembershipTable)
        .innerJoin(
            organizationTable,
            eq(
                organizationTable.id,
                organizationMembershipTable.organizationId,
            ),
        )
        .innerJoin(
            userTable,
            eq(userTable.id, organizationMembershipTable.userId),
        )
        .where(
            and(
                eq(organizationTable.slug, organizationName),
                isNull(organizationMembershipTable.deletedAt),
                isNull(organizationTable.deletedAt),
                eq(userTable.isDeleted, false),
            ),
        )
        .orderBy(asc(userTable.username));

    return {
        memberList: memberRows.map((member) => ({
            username: member.username,
            role: member.role,
        })),
    };
}

/** Vue's legacy lookup key. Organization handle reservations are independent. */
export async function updateOrganizationSlug({
    db,
    currentOrganizationSlug,
    newOrganizationSlug,
}: {
    db: PostgresJsDatabase;
    currentOrganizationSlug: string;
    newOrganizationSlug: string;
}): Promise<UpdateOrganizationSlugResponse> {
    if (currentOrganizationSlug === newOrganizationSlug) {
        return { success: true };
    }

    try {
        const updatedRows = await db
            .update(organizationTable)
            .set({ slug: newOrganizationSlug, updatedAt: new Date() })
            .where(
                and(
                    eq(organizationTable.slug, currentOrganizationSlug),
                    isNull(organizationTable.deletedAt),
                ),
            )
            .returning({ id: organizationTable.id });
        if (updatedRows.length === 0) {
            return { success: false, reason: "organization_not_found" };
        }

        return { success: true };
    } catch (error) {
        if (isUniqueViolation(error)) {
            return {
                success: false,
                reason: "organization_slug_already_exists",
            };
        }

        throw error;
    }
}

interface GetOrganizationsByUsernameProps {
    db: PostgresJsDatabase;
    username: string;
    baseImageServiceUrl: string;
}

interface GetOrganizationMembershipsByUserIdProps {
    db: PostgresJsDatabase;
    userId: string;
    baseImageServiceUrl: string;
}

export interface OrganizationMembership {
    organizationId: number;
    organization: OrganizationProperties;
}

export async function getOrganizationsByUsername({
    db,
    username,
    baseImageServiceUrl,
}: GetOrganizationsByUsernameProps): Promise<GetOrganizationsByUsernameResponse> {
    const user = (
        await db
            .select({ id: userTable.id })
            .from(userTable)
            .where(eq(userTable.username, username))
    ).at(0);
    if (user === undefined) throw httpErrors.notFound("User not found");
    const memberships = await getOrganizationMembershipsByUserId({
        db,
        userId: user.id,
        baseImageServiceUrl,
    });

    return {
        organizationList: memberships.map(
            (membership) => membership.organization,
        ),
    };
}

export async function getOrganizationMembershipsByUserId({
    db,
    userId,
    baseImageServiceUrl,
}: GetOrganizationMembershipsByUserIdProps): Promise<OrganizationMembership[]> {
    const organizationTableResponse = await db
        .select({
            organizationId: organizationTable.id,
            logoSlugId: mediaAssetTable.slugId,
            name: organizationTable.displayName,
            slug: organizationTable.slug,
            description: organizationTable.description,
            imagePath: organizationTable.imagePath,
            isFullImagePath: organizationTable.isFullImagePath,
            websiteUrl: organizationTable.websiteUrl,
        })
        .from(organizationMembershipTable)
        .innerJoin(
            organizationTable,
            eq(
                organizationTable.id,
                organizationMembershipTable.organizationId,
            ),
        )
        .leftJoin(
            mediaAssetTable,
            eq(mediaAssetTable.id, organizationTable.logoMediaAssetId),
        )
        .where(
            and(
                eq(organizationMembershipTable.userId, userId),
                eq(organizationTable.directoryVisibility, "listed"),
                isNull(organizationMembershipTable.deletedAt),
                isNull(organizationTable.deletedAt),
            ),
        );

    return organizationTableResponse.map((response) => ({
        organizationId: response.organizationId,
        organization: buildOrganizationProperties({
            logoSlugId: response.logoSlugId,
            name: response.name,
            slug: response.slug,
            description: response.description,
            imagePath: response.imagePath,
            isFullImagePath: response.isFullImagePath,
            websiteUrl: response.websiteUrl,
            baseImageServiceUrl,
        }),
    }));
}

interface MembershipEdit {
    db: PostgresJsDatabase;
    userId: string;
    username: string;
    organizationName: string;
}

export async function removeUserOrganizationMapping({
    db,
    userId,
    username,
    organizationName,
}: MembershipEdit): Promise<void> {
    const primaryDb = getPrimaryDatabase(db);
    await primaryDb.transaction(async (transaction) => {
        const targetUserId = await lockMembershipAccount({
            db: transaction,
            username,
        });
        const organizationId = await lockOrganizationForMembershipEdit({
            db: transaction,
            userId,
            organizationSlug: organizationName,
        });
        const membership = (
            await transaction
                .select({ id: organizationMembershipTable.id })
                .from(organizationMembershipTable)
                .where(
                    and(
                        eq(organizationMembershipTable.userId, targetUserId),
                        eq(
                            organizationMembershipTable.organizationId,
                            organizationId,
                        ),
                        isNull(organizationMembershipTable.deletedAt),
                    ),
                )
                .limit(1)
                .for("update")
        ).at(0);
        if (membership === undefined) {
            throw httpErrors.notFound("Organization mapping does not exist");
        }

        await endLockedMembership({
            tx: transaction,
            organizationId,
            targetUserId,
            membershipId: membership.id,
        });
    });
}

export async function addUserOrganizationMapping({
    db,
    userId,
    username,
    organizationName,
    role,
}: MembershipEdit & { role: OrganizationRole }): Promise<void> {
    const primaryDb = getPrimaryDatabase(db);
    await primaryDb.transaction(async (transaction) => {
        const targetUserId = await lockMembershipAccount({
            db: transaction,
            username,
        });
        const organizationId = await lockOrganizationForMembershipEdit({
            db: transaction,
            userId,
            organizationSlug: organizationName,
        });
        await setOrganizationMembershipRole({
            db: transaction,
            userId: targetUserId,
            organizationId,
            role,
        });
    });
}

interface CreateOrganizationProps {
    db: PostgresJsDatabase;
    organizationName: string;
    organizationSlug: string;
    defaultLanguageCode: SupportedDisplayLanguageCodes;
    imagePath: string | undefined;
    isFullImagePath: boolean;
    websiteUrl: string | undefined;
    description: string;
    adminUserId: string;
}

export async function createOrganization({
    db,
    organizationName,
    organizationSlug,
    defaultLanguageCode,
    imagePath,
    isFullImagePath,
    websiteUrl,
    description,
    adminUserId,
}: CreateOrganizationProps) {
    try {
        await db.transaction(async (tx) => {
            const normalizedImagePath =
                imagePath === undefined || imagePath.trim() === ""
                    ? null
                    : imagePath;
            const normalizedWebsiteUrl = websiteUrl ?? null;
            const insertedOrganization = await insertWithShortPublicId(
                (slugId) =>
                    tx
                        .insert(organizationTable)
                        .values({
                            slugId,
                            slug: organizationSlug,
                            displayName: organizationName,
                            defaultLanguageCode,
                            directoryVisibility: "listed",
                            imagePath: normalizedImagePath,
                            isFullImagePath: isFullImagePath,
                            websiteUrl: normalizedWebsiteUrl,
                            description: description,
                        })
                        .onConflictDoNothing({
                            target: organizationTable.slugId,
                        })
                        .returning({ organizationId: organizationTable.id }),
            );

            await tx.insert(organizationLocalizationTable).values({
                organizationId: insertedOrganization.organizationId,
                languageCode: defaultLanguageCode,
                displayName: organizationName,
                description,
                websiteUrl: normalizedWebsiteUrl,
                imagePath: normalizedImagePath,
                isFullImagePath,
            });
            await tx.insert(organizationMembershipTable).values({
                organizationId: insertedOrganization.organizationId,
                userId: adminUserId,
                role: "admin",
            });
        });
    } catch (err: unknown) {
        if (isUniqueViolation(err)) {
            throw httpErrors.conflict("Organization slug already exists");
        }

        logApiError({
            logger: log,
            level: "error",
            event: {
                event: "application_error",
                failure: "organizationProfile",
            },
            error: err,
        });
        throw httpErrors.internalServerError(
            "Database error while setting user organization profile",
        );
    }
}

export async function updateOrganizationLocalization({
    db,
    data,
}: {
    db: PostgresJsDatabase;
    data: UpdateOrganizationLocalizationRequest;
}): Promise<UpdateOrganizationLocalizationResponse> {
    const imagePath =
        data.imagePath === undefined || data.imagePath.trim() === ""
            ? null
            : data.imagePath;
    const websiteUrl = data.websiteUrl ?? null;

    await db.transaction(async (tx) => {
        const organizationRows = await tx
            .select({ organizationId: organizationTable.id })
            .from(organizationTable)
            .where(
                and(
                    eq(organizationTable.slug, data.organizationSlug),
                    isNull(organizationTable.deletedAt),
                ),
            )
            .limit(1)
            // Both editors lock the organization before its localization rows.
            .for("update");
        const organization = organizationRows.at(0);
        if (organization === undefined) {
            throw httpErrors.notFound("Organization not found");
        }

        await tx
            .insert(organizationLocalizationTable)
            .values({
                organizationId: organization.organizationId,
                languageCode: data.languageCode,
                displayName: data.displayName,
                description: data.description,
                websiteUrl,
                imagePath,
                isFullImagePath: data.isFullImagePath,
            })
            .onConflictDoUpdate({
                target: [
                    organizationLocalizationTable.organizationId,
                    organizationLocalizationTable.languageCode,
                ],
                set: {
                    displayName: data.displayName,
                    description: data.description,
                    websiteUrl,
                    imagePath,
                    isFullImagePath: data.isFullImagePath,
                    // A legacy logo chosen for this language replaces inheritance.
                    inheritDefaultLogo: imagePath === null ? undefined : false,
                    updatedAt: new Date(),
                },
            });

        if (data.setAsDefault) {
            await tx
                .update(organizationTable)
                .set({
                    defaultLanguageCode: data.languageCode,
                    displayName: data.displayName,
                    description: data.description,
                    websiteUrl,
                    imagePath,
                    isFullImagePath: data.isFullImagePath,
                    updatedAt: new Date(),
                })
                .where(eq(organizationTable.id, organization.organizationId));
        }
    });

    return { success: true };
}

export async function lockOrganizationForDeletion({
    tx,
    lookup,
}: {
    tx: PostgresTransaction;
    lookup: SQL;
}) {
    const active = and(lookup, isNull(organizationTable.deletedAt));
    // Membership fences write accounts before organizations. Lock those
    // parents before deletion takes the organization/project locks too.
    await tx
        .select({ id: userTable.id })
        .from(userTable)
        .innerJoin(
            organizationMembershipTable,
            eq(organizationMembershipTable.userId, userTable.id),
        )
        .innerJoin(
            organizationTable,
            eq(
                organizationTable.id,
                organizationMembershipTable.organizationId,
            ),
        )
        .where(and(active, isNull(organizationMembershipTable.deletedAt)))
        .orderBy(userTable.id)
        .for("update", { of: userTable });
    const organization = (
        await tx
            .select({ id: organizationTable.id })
            .from(organizationTable)
            .where(active)
            .for("update")
    ).at(0);
    if (organization === undefined)
        throw httpErrors.notFound("Organization not found");
    return organization.id;
}

export async function retireOrganization({
    tx,
    organizationId,
}: {
    tx: PostgresTransaction;
    organizationId: number;
}) {
    const now = new Date();
    await tx
        .update(organizationInvitationTable)
        .set({ status: "revoked", ...closedInvitationDelivery })
        .where(
            and(
                eq(organizationInvitationTable.organizationId, organizationId),
                eq(organizationInvitationTable.status, "pending"),
            ),
        );
    await tx
        .update(organizationTable)
        .set({
            directoryVisibility: "unlisted",
            deletedAt: now,
            updatedAt: now,
            logoMediaAssetId: null,
            coverMediaAssetId: null,
        })
        .where(
            and(
                eq(organizationTable.id, organizationId),
                isNull(organizationTable.deletedAt),
            ),
        );
    await tx
        .update(organizationLocalizationTable)
        .set({ logoMediaAssetId: null, updatedAt: now })
        .where(
            eq(organizationLocalizationTable.organizationId, organizationId),
        );
    await tx
        .update(projectOrganizationAttributionTable)
        .set({ deletedAt: now })
        .where(
            and(
                eq(
                    projectOrganizationAttributionTable.organizationId,
                    organizationId,
                ),
                isNull(projectOrganizationAttributionTable.deletedAt),
            ),
        );
    await tx
        .update(projectContactTable)
        .set({ organizationId: null, updatedAt: now })
        .where(eq(projectContactTable.organizationId, organizationId));
    await tx
        .update(organizationMembershipTable)
        .set({ deletedAt: now, updatedAt: now })
        .where(
            and(
                eq(organizationMembershipTable.organizationId, organizationId),
                isNull(organizationMembershipTable.deletedAt),
            ),
        );
}

async function lockOrganizationForMembershipEdit({
    db,
    userId,
    organizationSlug,
}: {
    db: PostgresTransaction;
    userId: string;
    organizationSlug: string;
}): Promise<number> {
    const organizationTableResponse = await db
        .select({
            organizationId: organizationTable.id,
        })
        .from(organizationTable)
        .where(
            and(
                eq(organizationTable.slug, organizationSlug),
                isNull(organizationTable.deletedAt),
            ),
        )
        .limit(1)
        // The membership fence writes this parent. Take its final lock mode now
        // rather than upgrading concurrent SHARE locks inside the trigger.
        .for("update");

    const organization = organizationTableResponse.at(0);
    if (organization === undefined) {
        throw httpErrors.notFound("Organization not found");
    }

    // Membership changes serialize on this parent. A separate read after the
    // lock sees any demotion committed while this request was waiting.
    await authorizeOrganizationManagement({
        db,
        userId,
        organizationSlug,
        capability: "organization_manage_members",
    });
    return organization.organizationId;
}

async function lockMembershipAccount({
    db,
    username,
}: {
    db: PostgresTransaction;
    username: string;
}): Promise<string> {
    const user = (
        await db
            .select({ id: userTable.id })
            .from(userTable)
            .where(eq(userTable.username, username))
            .for("update")
    ).at(0);
    if (user === undefined) throw httpErrors.notFound("User not found");
    return user.id;
}
