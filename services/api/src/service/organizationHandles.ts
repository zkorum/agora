import {
    and,
    count,
    desc,
    eq,
    exists,
    gt,
    ilike,
    inArray,
    isNotNull,
    isNull,
    sql,
    sum,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { alias } from "drizzle-orm/pg-core";
import { httpErrors } from "@fastify/sensible";
import {
    getPrimaryDatabase,
    getReplicaDatabase,
    type PostgresTransaction,
    type ReplicaDatabase,
} from "@/shared-backend/db.js";
import {
    organizationHandleTable as handles,
    organizationTable as org,
    organizationMembershipTable as membership,
    userTable,
    projectTable as project,
    projectContentTable as content,
} from "@/shared-backend/schema.js";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import { toUnionUndefined } from "@/shared/shared.js";
import {
    managedMediaUrl,
    resolveOrganizationLogoUrl,
} from "@/utils/organizationLogic.js";
import { optionalHttpsUrl } from "@/utils/url.js";
import { publicProjectParticipation } from "./conversationDisplayCounts.js";
import {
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
import { activeManagementAccount } from "./authUtil.js";

const pageSize = 24;
const current = eq(handles.isCurrent, true);

function directoryCredits(db: ReplicaDatabase) {
    const credit = projectCreditRows({ db });
    // Looking up the current revision by both IDs as an ordinary join makes
    // PostgreSQL estimate one eligible project and repeatedly scan all credits.
    const revision = db
        .select({ id: content.id })
        .from(content)
        .where(
            and(eq(content.id, project.currentContentId), directoryProject()),
        )
        .limit(1)
        .as("directory_revision");
    // A project can credit the same organization in several roles.
    return db
        .selectDistinct({
            organizationId: credit.organizationId,
            projectId: project.id,
        })
        .from(credit)
        .innerJoin(project, eq(project.id, credit.projectId))
        .innerJoinLateral(revision, sql`true`)
        .where(isNotNull(credit.organizationId))
        .as("directory_credits");
}

function rankedOrganizations({
    db,
    after,
}: {
    db: ReplicaDatabase;
    after?: string;
}) {
    const credits = directoryCredits(db);
    const participation = publicProjectParticipation(db);
    const total =
        sql<number>`coalesce(${sum(participation.participationCount)}, 0)`.mapWith(
            Number,
        );
    // The directory cursor is a handle. Locate it in the same ranked snapshot
    // without exposing participant totals or repeating the aggregation.
    const pastCursor = after
        ? sql<boolean>`bool_or(${eq(handles.handle, after)}) over (
              order by ${desc(total)}, ${handles.handle}
              rows between unbounded preceding and 1 preceding
          )`
        : sql<boolean>`true`;
    const ranked = db
        .select({
            organizationId: handles.organizationId,
            handle: handles.handle,
            projectCount: count(credits.projectId).as("project_count"),
            participationCount: total.as("participation_count"),
            pastCursor: pastCursor.as("past_cursor"),
        })
        .from(handles)
        .innerJoin(org, eq(org.id, handles.organizationId))
        .leftJoin(credits, eq(credits.organizationId, handles.organizationId))
        .leftJoin(participation, eq(participation.projectId, credits.projectId))
        .where(and(current, isNull(org.deletedAt)))
        .groupBy(handles.organizationId, handles.handle)
        .as("ranked_organizations");
    return db
        .select()
        .from(ranked)
        .where(eq(ranked.pastCursor, true))
        .orderBy(desc(ranked.participationCount), ranked.handle)
        .limit(pageSize + 1)
        .as("organization_page");
}

function publicProfileRows({
    reader,
    requestedHandle,
    after,
    query,
}: {
    reader: ExploreReader;
    requestedHandle?: string;
    after?: string;
    query?: string;
}) {
    const { db } = reader;
    const profile = publicOrganizationIdentities(reader);
    const fields = {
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
    };
    if (!requestedHandle && !query) {
        const ranked = rankedOrganizations({ db, after });
        return db
            .select({ ...fields, projectCount: ranked.projectCount })
            .from(profile)
            .innerJoin(ranked, eq(ranked.organizationId, profile.id))
            .orderBy(desc(ranked.participationCount), ranked.handle);
    }
    const old = alias(handles, "requested_handle");
    const credits = directoryCredits(db);
    return db
        .select({
            ...fields,
            projectCount: db.$count(
                credits,
                eq(credits.organizationId, profile.id),
            ),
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
}

async function publicProfiles(props: Parameters<typeof publicProfileRows>[0]) {
    const { reader } = props;
    const rows = await publicProfileRows(props);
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
    reader: Omit<ExploreReader, "db"> & { db: PostgresJsDatabase };
    query?: string;
    after?: string;
}) {
    const rows = await publicProfiles({
        ...props,
        reader: { ...props.reader, db: getReplicaDatabase(props.reader.db) },
    });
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

function profileGrant(userId: string) {
    return and(
        eq(membership.userId, userId),
        isNull(membership.deletedAt),
        inArray(
            membership.role,
            organizationRolesWithCapability("organization_manage_profile"),
        ),
    );
}

export async function lockAuthorizedOrganization({
    tx,
    organizationSlugId,
    userId,
}: Omit<HandleAccess, "db"> & { tx: PostgresTransaction }) {
    const account = tx
        .select({ id: userTable.id })
        .from(userTable)
        .where(and(eq(userTable.id, userId), activeManagementAccount()))
        .for("share");
    const organizations = await tx
        .select({ id: org.id })
        .from(org)
        .where(
            and(
                eq(org.slugId, organizationSlugId),
                isNull(org.deletedAt),
                exists(account),
            ),
        )
        .for("update");
    const organization = organizations.at(0);
    if (organization) {
        const grants = await tx
            .select({ id: membership.id })
            .from(membership)
            .where(
                and(
                    eq(membership.organizationId, organization.id),
                    profileGrant(userId),
                ),
            )
            .for("share", { of: membership });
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
            .innerJoin(userTable, eq(userTable.id, membership.userId))
            .where(
                and(
                    activeManagementAccount(),
                    eq(org.slugId, organizationSlugId),
                    isNull(org.deletedAt),
                    profileGrant(userId),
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
