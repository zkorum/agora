import { httpErrors } from "@fastify/sensible";
import { and, desc, eq, gt, inArray, isNull, lt, ne, or } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    organizationTable,
    premiumFeatureEntitlementTable,
    userTable,
} from "@/shared-backend/schema.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import type {
    CreatePremiumFeatureEntitlementRequest,
    ListPremiumFeatureEntitlementsResponse,
    PremiumFeatureEntitlementItem,
    UpdatePremiumFeatureEntitlementRequest,
} from "@/shared/types/dto.js";
import { zodPremiumFeature, type PremiumFeature } from "@/shared/types/zod.js";
type PremiumFeatureEntitlementUpdateValues = Partial<
    typeof premiumFeatureEntitlementTable.$inferInsert
>;

const premiumFeatureSortValues = {
    survey: 0,
    analysis_variants: 1,
    dynamic_translation: 2,
    conversation_email_update: 3,
} satisfies Record<PremiumFeature, number>;

function toUnionUndefined<T>(value: T | null): T | undefined {
    return value ?? undefined;
}

function getFeatureSortValue(feature: PremiumFeature): number {
    return premiumFeatureSortValues[feature];
}

function uniqueSortedFeatures<T extends PremiumFeature>(features: T[]): T[] {
    return Array.from(new Set(features)).sort(
        (left, right) => getFeatureSortValue(left) - getFeatureSortValue(right),
    );
}

async function resolveEntitlementSubject({
    db,
    subject,
}: {
    db: PostgresJsDatabase;
    subject: CreatePremiumFeatureEntitlementRequest["subject"];
}): Promise<{ organizationId: number }> {
    if ("username" in subject) {
        // Recording a historical grant must not provision an organization or membership.
        const rows = await db
            .select({ organizationId: organizationTable.id })
            .from(organizationTable)
            .innerJoin(
                userTable,
                eq(userTable.id, organizationTable.autoProvisionedForUserId),
            )
            .where(
                and(
                    eq(userTable.username, subject.username),
                    isNull(organizationTable.deletedAt),
                ),
            )
            .limit(1);
        const organization = rows.at(0);
        if (!organization)
            throw httpErrors.notFound("Personal organization not found");
        return organization;
    }

    const organizations = await db
        .select({ organizationId: organizationTable.id })
        .from(organizationTable)
        .where(
            and(
                eq(organizationTable.slug, subject.organizationName),
                eq(organizationTable.directoryVisibility, "listed"),
                isNull(organizationTable.deletedAt),
            ),
        )
        .limit(1);

    const organization = organizations.at(0);
    if (organization === undefined) {
        throw httpErrors.notFound("Organization not found");
    }

    return { organizationId: organization.organizationId };
}

async function assertNoOverlappingPremiumFeatureEntitlements({
    db,
    organizationId,
    features,
    startsAt,
    expiresAt,
    excludedEntitlementId,
}: {
    db: PostgresJsDatabase;
    organizationId: number;
    features: PremiumFeature[];
    startsAt: Date;
    expiresAt: Date | null;
    excludedEntitlementId?: number;
}): Promise<void> {
    const overlapConditions = [
        eq(premiumFeatureEntitlementTable.organizationId, organizationId),
        inArray(premiumFeatureEntitlementTable.feature, features),
        isNull(premiumFeatureEntitlementTable.revokedAt),
        or(
            isNull(premiumFeatureEntitlementTable.expiresAt),
            gt(premiumFeatureEntitlementTable.expiresAt, startsAt),
        ),
    ];

    if (expiresAt !== null) {
        overlapConditions.push(
            lt(premiumFeatureEntitlementTable.startsAt, expiresAt),
        );
    }

    if (excludedEntitlementId !== undefined) {
        overlapConditions.push(
            ne(premiumFeatureEntitlementTable.id, excludedEntitlementId),
        );
    }

    const rows = await db
        .select({ feature: premiumFeatureEntitlementTable.feature })
        .from(premiumFeatureEntitlementTable)
        .where(and(...overlapConditions))
        .limit(1);

    const overlappingEntitlement = rows.at(0);
    if (overlappingEntitlement !== undefined) {
        throw httpErrors.conflict(
            `Premium feature entitlement already exists within that period for ${overlappingEntitlement.feature}`,
        );
    }
}

function toEntitlementItem(row: {
    id: number;
    userId: string | null;
    username: string | null;
    organizationId: number;
    organizationName: string | null;
    feature: (typeof premiumFeatureEntitlementTable.$inferSelect)["feature"];
    startsAt: Date;
    expiresAt: Date | null;
    revokedAt: Date | null;
    adminNote: string | null;
    createdAt: Date;
    updatedAt: Date;
}): PremiumFeatureEntitlementItem {
    return {
        id: row.id,
        userId: toUnionUndefined(row.userId),
        username: toUnionUndefined(row.username),
        organizationId: toUnionUndefined(row.organizationId),
        organizationName: toUnionUndefined(row.organizationName),
        feature: zodPremiumFeature.parse(row.feature),
        startsAt: row.startsAt,
        expiresAt: toUnionUndefined(row.expiresAt),
        revokedAt: toUnionUndefined(row.revokedAt),
        adminNote: toUnionUndefined(row.adminNote),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    };
}

export async function listPremiumFeatureEntitlements({
    db,
}: {
    db: PostgresJsDatabase;
}): Promise<ListPremiumFeatureEntitlementsResponse> {
    const rows = await db
        .select({
            id: premiumFeatureEntitlementTable.id,
            userId: organizationTable.autoProvisionedForUserId,
            username: userTable.username,
            organizationId: premiumFeatureEntitlementTable.organizationId,
            organizationName: organizationTable.displayName,
            feature: premiumFeatureEntitlementTable.feature,
            startsAt: premiumFeatureEntitlementTable.startsAt,
            expiresAt: premiumFeatureEntitlementTable.expiresAt,
            revokedAt: premiumFeatureEntitlementTable.revokedAt,
            adminNote: premiumFeatureEntitlementTable.adminNote,
            createdAt: premiumFeatureEntitlementTable.createdAt,
            updatedAt: premiumFeatureEntitlementTable.updatedAt,
        })
        .from(premiumFeatureEntitlementTable)
        .innerJoin(
            organizationTable,
            eq(
                organizationTable.id,
                premiumFeatureEntitlementTable.organizationId,
            ),
        )
        .leftJoin(
            userTable,
            eq(userTable.id, organizationTable.autoProvisionedForUserId),
        )
        .where(
            inArray(
                premiumFeatureEntitlementTable.feature,
                zodPremiumFeature.options,
            ),
        )
        .orderBy(desc(premiumFeatureEntitlementTable.updatedAt));

    return { entitlements: rows.map(toEntitlementItem) };
}

export async function createPremiumFeatureEntitlement({
    db,
    data,
    adminUserId,
    now,
}: {
    db: PostgresJsDatabase;
    data: CreatePremiumFeatureEntitlementRequest;
    adminUserId: string;
    now: Date;
}): Promise<void> {
    const subject = await resolveEntitlementSubject({
        db,
        subject: data.subject,
    });
    const features = uniqueSortedFeatures(data.features);
    if (features.length === 0) {
        throw httpErrors.badRequest("At least one premium feature is required");
    }

    const startsAt = new Date(data.startsAt);
    const expiresAt =
        data.expiresAt !== undefined ? new Date(data.expiresAt) : null;

    await assertNoOverlappingPremiumFeatureEntitlements({
        db,
        organizationId: subject.organizationId,
        features,
        startsAt,
        expiresAt,
    });

    await db.transaction(async (tx) => {
        for (const feature of features) {
            await tx.insert(premiumFeatureEntitlementTable).values({
                organizationId: subject.organizationId,
                feature,
                startsAt,
                expiresAt,
                adminNote: data.adminNote ?? null,
                createdByUserId: adminUserId,
                updatedByUserId: adminUserId,
                createdAt: now,
                updatedAt: now,
            });
        }
    });
}

function supportedEntitlementId(entitlementId: number) {
    return and(
        eq(premiumFeatureEntitlementTable.id, entitlementId),
        inArray(
            premiumFeatureEntitlementTable.feature,
            zodPremiumFeature.options,
        ),
    );
}

export async function updatePremiumFeatureEntitlement({
    db,
    data,
    adminUserId,
    now,
}: {
    db: PostgresJsDatabase;
    data: UpdatePremiumFeatureEntitlementRequest;
    adminUserId: string;
    now: Date;
}): Promise<void> {
    const existingRows = await getPrimaryDatabase(db)
        .select({
            organizationId: premiumFeatureEntitlementTable.organizationId,
            feature: premiumFeatureEntitlementTable.feature,
            revokedAt: premiumFeatureEntitlementTable.revokedAt,
        })
        .from(premiumFeatureEntitlementTable)
        .where(supportedEntitlementId(data.entitlementId))
        .limit(1);
    const existingEntitlement = existingRows.at(0);
    if (existingEntitlement === undefined) {
        throw httpErrors.notFound("Premium entitlement not found");
    }
    const startsAt = new Date(data.startsAt);
    const expiresAt =
        data.expiresAt !== undefined ? new Date(data.expiresAt) : null;
    const updateValues: PremiumFeatureEntitlementUpdateValues = {
        startsAt,
        expiresAt,
        adminNote: data.adminNote ?? null,
        updatedByUserId: adminUserId,
        updatedAt: now,
    };

    if (data.revokedAt !== undefined) {
        updateValues.revokedAt =
            data.revokedAt === null ? null : new Date(data.revokedAt);
    }

    const finalRevokedAt =
        data.revokedAt === undefined
            ? existingEntitlement.revokedAt
            : updateValues.revokedAt;
    if (finalRevokedAt == null) {
        await assertNoOverlappingPremiumFeatureEntitlements({
            db,
            organizationId: existingEntitlement.organizationId,
            features: [zodPremiumFeature.parse(existingEntitlement.feature)],
            startsAt,
            expiresAt,
            excludedEntitlementId: data.entitlementId,
        });
    }

    const updatedRows = await db
        .update(premiumFeatureEntitlementTable)
        .set(updateValues)
        .where(supportedEntitlementId(data.entitlementId))
        .returning({ id: premiumFeatureEntitlementTable.id });
    if (updatedRows.length === 0) {
        throw httpErrors.notFound("Premium entitlement not found");
    }
}

export async function revokePremiumFeatureEntitlement({
    db,
    entitlementId,
    adminUserId,
    now,
}: {
    db: PostgresJsDatabase;
    entitlementId: number;
    adminUserId: string;
    now: Date;
}): Promise<void> {
    const revokedRows = await db
        .update(premiumFeatureEntitlementTable)
        .set({
            revokedAt: now,
            updatedByUserId: adminUserId,
            updatedAt: now,
        })
        .where(supportedEntitlementId(entitlementId))
        .returning({ id: premiumFeatureEntitlementTable.id });
    if (revokedRows.length === 0) {
        throw httpErrors.notFound("Premium entitlement not found");
    }
}
