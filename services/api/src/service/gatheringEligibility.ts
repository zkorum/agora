import {
    and,
    eq,
    exists,
    inArray,
    isNotNull,
    isNull,
    or,
    sql,
    type SQL,
} from "drizzle-orm";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    conversationTable,
    gatheringAnswerTable as answer,
    gatheringFieldTable as field,
    gatheringResponseContentTable,
    gatheringResponseTable,
    userTable,
    organizationMembershipTable,
    organizationTable,
    projectOrganizationOwnershipTable,
} from "@/shared-backend/schema.js";
import {
    organizationRolesWithCapability,
    type ProjectCapability,
} from "@/shared/organizationAccess.js";
import type { SqlExpression } from "@/utils/sqlExpression.js";

/** Keep capability checks in the statement reading private data, not in an earlier snapshot. */
export function gatheringProjectCapabilityCondition({
    db,
    userId,
    projectId,
    capabilities,
}: {
    db: ReplicaDatabase;
    userId: string | undefined;
    projectId: number | SqlExpression<number>;
    capabilities: readonly [ProjectCapability, ...ProjectCapability[]];
}) {
    if (userId === undefined) return sql`false`;
    return exists(
        db
            .select({ id: organizationMembershipTable.id })
            .from(organizationMembershipTable)
            .innerJoin(
                organizationTable,
                and(
                    eq(
                        organizationTable.id,
                        organizationMembershipTable.organizationId,
                    ),
                    isNull(organizationTable.deletedAt),
                ),
            )
            .innerJoin(
                userTable,
                and(
                    eq(userTable.id, organizationMembershipTable.userId),
                    eq(userTable.isDeleted, false),
                    isNull(userTable.authRestrictedAt),
                ),
            )
            .innerJoin(
                projectOrganizationOwnershipTable,
                and(
                    eq(
                        projectOrganizationOwnershipTable.organizationId,
                        organizationMembershipTable.organizationId,
                    ),
                    eq(projectOrganizationOwnershipTable.projectId, projectId),
                    isNull(projectOrganizationOwnershipTable.deletedAt),
                ),
            )
            .where(
                and(
                    eq(organizationMembershipTable.userId, userId),
                    isNull(organizationMembershipTable.deletedAt),
                    inArray(organizationMembershipTable.role, [
                        ...new Set(
                            capabilities.flatMap(
                                organizationRolesWithCapability,
                            ),
                        ),
                    ]),
                ),
            ),
    );
}

/** Selection belongs to this round, even after its independent copy was withdrawn. */
export async function selectedForAmendment({
    tx,
    conversationId,
    userId,
}: {
    tx: ReplicaDatabase;
    conversationId: number;
    userId: string;
}) {
    const rows = await tx
        .select({ id: gatheringResponseTable.id })
        .from(gatheringResponseTable)
        .where(
            and(
                eq(gatheringResponseTable.conversationId, conversationId),
                eq(gatheringResponseTable.authorId, userId),
                isNotNull(gatheringResponseTable.baselineContentId),
                isNull(gatheringResponseTable.accountHiddenAt),
            ),
        )
        .limit(1);
    return rows.length > 0;
}

/** Shared by response readers and display counts; never treat detached authors as public content. */
export function gatheringResponseEligibility(db: ReplicaDatabase) {
    return and(
        isNull(gatheringResponseTable.deletedAt),
        isNull(gatheringResponseTable.accountHiddenAt),
        isNotNull(gatheringResponseTable.currentContentId),
        or(
            eq(gatheringResponseTable.isSeed, true),
            inArray(
                gatheringResponseTable.authorId,
                db
                    .select({ id: userTable.id })
                    .from(userTable)
                    .where(
                        and(
                            eq(userTable.isDeleted, false),
                            isNull(userTable.authRestrictedAt),
                        ),
                    ),
            ),
        ),
    );
}

export function gatheringOwnResponseCondition(userId: string | undefined) {
    return userId === undefined
        ? sql`false`
        : and(
              eq(gatheringResponseTable.authorId, userId),
              eq(gatheringResponseTable.isSeed, false),
          );
}

/** Hidden and moved responses cannot be offered or copied, even to a facilitator. */
export function gatheringResponseEligibleForCopy(db: ReplicaDatabase) {
    return and(
        gatheringResponseEligibility(db),
        isNull(gatheringResponseTable.moderation),
        // Older all-optional forms accepted a completely blank response.
        exists(db.select({ id: answer.contentId }).from(answer).where(and(
            eq(answer.contentId, gatheringResponseTable.currentContentId),
            sql`${answer.value} ~ '[^[:space:]]'`,
        ))),
    );
}

/** The (config_id, id) index scopes a whole-source scan to this Gathering.
 * Return the current immutable version, not amendment baseline content. */
export function eligibleGatheringResponseVersions({
    db,
    conversationId,
}: {
    db: ReplicaDatabase;
    conversationId: number;
}) {
    return db
        .select({
            id: gatheringResponseContentTable.responseId,
            isSeed: gatheringResponseTable.isSeed,
            configId: gatheringResponseTable.configId,
            responseSlugId: gatheringResponseTable.slugId,
            contentId: gatheringResponseContentTable.id,
            sourceVersion: gatheringResponseContentTable.publicId,
        })
        .from(conversationTable)
        .innerJoin(
            gatheringResponseTable,
            and(
                eq(
                    gatheringResponseTable.configId,
                    conversationTable.gatheringConfigId,
                ),
                eq(gatheringResponseTable.conversationId, conversationTable.id),
            ),
        )
        .innerJoin(
            gatheringResponseContentTable,
            and(
                eq(
                    gatheringResponseContentTable.id,
                    gatheringResponseTable.currentContentId,
                ),
                eq(
                    gatheringResponseContentTable.responseId,
                    gatheringResponseTable.id,
                ),
                eq(
                    gatheringResponseContentTable.configId,
                    gatheringResponseTable.configId,
                ),
            ),
        )
        .where(
            and(
                eq(conversationTable.id, conversationId),
                gatheringResponseEligibleForCopy(db),
            ),
        )
        .as("eligible_gathering_responses");
}

export function currentGatheringVersionCount({
    db,
    sourceId,
    versions,
}: {
    db: PostgresJsDatabase;
    sourceId: number;
    versions: string[];
}) {
    const eligible = eligibleGatheringResponseVersions({
        db,
        conversationId: sourceId,
    });
    return db.$count(eligible, inArray(eligible.sourceVersion, versions));
}

export async function gatheringSelectionIsCurrent(
    params: Parameters<typeof currentGatheringVersionCount>[0],
) {
    return (
        (await currentGatheringVersionCount(params)) === params.versions.length
    );
}

/** Read only current, copyable versions. Start from their frozen fields so a
 * missing answer cannot silently shorten an import or a suggestion. */
export async function readLinkedGatheringFields({
    db,
    conversationId,
    versions,
    sourceAccess,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    versions: string[];
    sourceAccess?: SQL;
}) {
    const eligible = eligibleGatheringResponseVersions({
        db,
        conversationId,
    });
    const rows = await db
        .select({
            version: eligible.sourceVersion,
            label: field.label,
            value: answer.value,
        })
        .from(eligible)
        .innerJoin(field, eq(field.configId, eligible.configId))
        .leftJoin(
            answer,
            and(
                eq(answer.contentId, eligible.contentId),
                eq(answer.fieldId, field.id),
            ),
        )
        .where(and(inArray(eligible.sourceVersion, versions), sourceAccess))
        .orderBy(eligible.contentId, field.position);
    const byVersion = new Map<string, { label: string; value: string }[]>();
    for (const row of rows) {
        if (row.value === null)
            throw new Error(
                "Gathering response version is missing a field answer",
            );
        const fields = byVersion.get(row.version) ?? [];
        fields.push({ label: row.label, value: row.value });
        byVersion.set(row.version, fields);
    }
    return byVersion;
}
