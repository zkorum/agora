import {
    and,
    eq,
    exists,
    gt,
    ilike,
    inArray,
    isNull,
    countDistinct,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { alias } from "drizzle-orm/pg-core";
import { httpErrors } from "@fastify/sensible";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    organizationHandleTable as handles,
    organizationTable as org,
    organizationMembershipTable as membership,
    projectTable as project,
    projectContentTable as content,
    projectPublicSlugTable as address,
} from "@/shared-backend/schema.js";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import { toUnionUndefined } from "@/shared/shared.js";
import {
    managedMediaUrl,
    resolveOrganizationLogoUrl,
} from "@/utils/organizationLogic.js";
import { optionalHttpsUrl } from "@/utils/url.js";
import {
    currentProjectAddress,
    directoryProject,
    literalSearch,
    type ExploreReader,
} from "./explore/directory.js";
import { publicOrganizationIdentities } from "./explore/organizations.js";
import {
    readCurrentDirectory,
    readOrganizationProjectPage,
} from "./exploreProjectPages.js";
import { projectCreditRows } from "./projectPublicCredits.js";
import { tryClaimPublicAddress } from "./publicAddress.js";

const pageSize = 24;
const current = eq(handles.isCurrent, true);

async function publicProfiles({
    reader,
    requestedHandle,
    after,
    query,
}: {
    reader: ExploreReader & { mediaOrigin: string };
    requestedHandle?: string;
    after?: string;
    query?: string;
}) {
    const { db } = reader;
    const profile = publicOrganizationIdentities(reader);
    const old = alias(handles, "requested_handle");
    const credit = projectCreditRows({ db });
    const projectCount = db
        .select({ count: countDistinct(project.id) })
        .from(credit)
        .innerJoin(project, eq(project.id, credit.projectId))
        .innerJoin(content, eq(content.id, project.currentContentId))
        .innerJoin(address, currentProjectAddress)
        .where(and(eq(credit.organizationId, profile.id), directoryProject()));
    const rows = await db
        .select({
            id: profile.id,
            organizationSlugId: profile.organizationSlugId,
            organizationHandle: profile.organizationHandle,
            displayName: profile.displayName,
            description: profile.description,
            websiteUrl: profile.websiteUrl,
            imagePath: profile.imagePath,
            isFullImagePath: profile.isFullImagePath,
            logoSlugId: profile.logoSlugId,
            coverSlugId: profile.coverSlugId,
            projectCount: sql<number>`(${projectCount})`.mapWith(Number),
        })
        .from(profile)
        .where(
            and(
                requestedHandle
                    ? exists(
                          db
                              .select({ id: old.organizationId })
                              .from(old)
                              .where(
                                  and(
                                      eq(old.handle, requestedHandle),
                                      eq(old.organizationId, profile.id),
                                  ),
                              ),
                      )
                    : undefined,
                query
                    ? ilike(profile.displayName, literalSearch(query))
                    : undefined,
                after ? gt(profile.organizationHandle, after) : undefined,
            ),
        )
        .orderBy(profile.organizationHandle)
        .limit(requestedHandle ? 1 : pageSize + 1);
    return rows.map(
        ({
            id,
            imagePath,
            isFullImagePath,
            logoSlugId,
            coverSlugId,
            websiteUrl,
            description,
            ...fields
        }) => ({
            id,
            coverImageUrl: coverSlugId
                ? managedMediaUrl({
                      origin: reader.mediaOrigin,
                      assetSlugId: coverSlugId,
                  })
                : undefined,
            profile: {
                ...fields,
                description: toUnionUndefined(description),
                websiteUrl: optionalHttpsUrl(websiteUrl),
                imageUrl: resolveOrganizationLogoUrl({
                    logoSlugId,
                    imagePath,
                    isFullImagePath,
                    mediaOrigin: reader.mediaOrigin,
                    baseImageServiceUrl: reader.baseImageServiceUrl,
                }),
            },
        }),
    );
}

export async function organizationDirectory(props: {
    reader: ExploreReader & { mediaOrigin: string };
    query?: string;
    after?: string;
}) {
    const rows = await publicProfiles(props);
    const organizations = rows.slice(0, pageSize).map((row) => row.profile);
    return {
        organizations,
        next:
            rows.length > pageSize
                ? organizations.at(-1)?.organizationHandle
                : undefined,
    };
}

export async function organizationProfile({
    reader: { db, ...settings },
    organizationHandle,
    query,
    after,
}: {
    reader: Omit<ExploreReader, "db"> & { db: PostgresJsDatabase };
    organizationHandle: string;
    query?: string;
    after?: string;
}) {
    return await readCurrentDirectory({
        db,
        settings,
        read: async (reader) => {
            const rows = await publicProfiles({
                reader,
                requestedHandle: organizationHandle,
            });
            const row = rows.at(0);
            if (!row) return { found: false as const };
            // One project may credit the same organization in multiple roles.
            const credit = projectCreditRows({ db: reader.db });
            const credited = reader.db
                .select({ id: credit.projectId })
                .from(credit)
                .where(
                    and(
                        eq(credit.organizationId, row.id),
                        eq(credit.projectId, project.id),
                    ),
                );
            const page = await readOrganizationProjectPage({
                reader,
                organizationSlugId: row.profile.organizationSlugId,
                scope: exists(credited),
                query,
                after,
            });
            return {
                found: true as const,
                profile: { ...row.profile, coverImageUrl: row.coverImageUrl },
                ...page,
            };
        },
    });
}

interface HandleAccess {
    db: PostgresJsDatabase;
    organizationSlugId: string;
    userId: string;
}
export async function lockAuthorizedOrganization({
    tx,
    organizationSlugId,
    userId,
}: Omit<HandleAccess, "db"> & { tx: PostgresTransaction }) {
    const organizations = await tx
        .select({ id: org.id })
        .from(org)
        .where(and(eq(org.slugId, organizationSlugId), isNull(org.deletedAt)))
        .for("update");
    const organization = organizations.at(0);
    if (organization) {
        const grants = await tx
            .select({ id: membership.id })
            .from(membership)
            .where(
                and(
                    eq(membership.organizationId, organization.id),
                    eq(membership.userId, userId),
                    isNull(membership.deletedAt),
                    inArray(
                        membership.role,
                        organizationRolesWithCapability(
                            "organization_manage_profile",
                        ),
                    ),
                ),
            )
            .for("share");
        if (grants.length > 0) return organization.id;
    }
    throw httpErrors.notFound();
}

/** The caller holds the organization row lock and has read its current handle. */
export async function tryMakeOrganizationHandleCurrent({
    tx,
    organizationId,
    handle,
}: {
    tx: PostgresTransaction;
    organizationId: number;
    handle: string;
}): Promise<boolean> {
    return await tryClaimPublicAddress({
        tx,
        claim: async (savepoint) => {
            await savepoint
                .update(handles)
                .set({ handle })
                .where(
                    and(eq(handles.organizationId, organizationId), current),
                );
        },
    });
}

export async function manageOrganizationHandle({
    db,
    userId,
    organizationSlugId,
    change,
}: HandleAccess & {
    change?: { expectedHandle: string; organizationHandle: string };
}) {
    if (!change) {
        const rows = await getPrimaryDatabase(db)
            .select({ organizationHandle: handles.handle })
            .from(org)
            .innerJoin(
                handles,
                and(eq(handles.organizationId, org.id), current),
            )
            .innerJoin(membership, eq(membership.organizationId, org.id))
            .where(
                and(
                    eq(org.slugId, organizationSlugId),
                    isNull(org.deletedAt),
                    eq(membership.userId, userId),
                    isNull(membership.deletedAt),
                    inArray(
                        membership.role,
                        organizationRolesWithCapability(
                            "organization_manage_profile",
                        ),
                    ),
                ),
            );
        const row = rows.at(0);
        if (!row) throw httpErrors.notFound();
        return row;
    }
    return getPrimaryDatabase(db).transaction(async (tx) => {
        const id = await lockAuthorizedOrganization({
            tx,
            organizationSlugId,
            userId,
        });
        const rows = await tx
            .select({ organizationHandle: handles.handle })
            .from(handles)
            .where(and(eq(handles.organizationId, id), current));
        const row = rows.at(0);
        if (!row) throw httpErrors.notFound();
        if (row.organizationHandle !== change.expectedHandle)
            throw httpErrors.conflict("Organization handle changed");
        if (row.organizationHandle === change.organizationHandle) return row;
        if (
            !(await tryMakeOrganizationHandleCurrent({
                tx,
                organizationId: id,
                handle: change.organizationHandle,
            }))
        )
            throw httpErrors.conflict("Organization handle already reserved");
        return { organizationHandle: change.organizationHandle };
    });
}
