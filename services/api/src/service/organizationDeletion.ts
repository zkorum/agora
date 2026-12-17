import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { and, count, eq, isNull } from "drizzle-orm";
import type { z } from "zod";
import type * as dto from "@/shared/types/organization-deletion.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    organizationTable,
    projectOrganizationOwnershipTable as ownership,
    projectTable,
} from "@/shared-backend/schema.js";
import {
    lockOrganizationForDeletion,
    retireOrganization,
} from "./administrator/organization.js";
import { organizationsWithCapability } from "./organizationAuthorization.js";
import {
    type ProjectOwnershipDatabase,
    withProjectOwnershipTransaction,
} from "./projectOwnership.js";

const reviewLifetimeMs = 30 * 60 * 1000;
const nameDigest = (name: string) =>
    createHash("sha256").update(name).digest("hex");

function activeProjectCount({
    db,
    organizationId,
}: {
    db: PostgresTransaction;
    organizationId: number;
}) {
    return db
        .select({ projectCount: count() })
        .from(ownership)
        .innerJoin(projectTable, eq(projectTable.id, ownership.projectId))
        .where(
            and(
                eq(ownership.organizationId, organizationId),
                isNull(ownership.deletedAt),
                isNull(projectTable.deletedAt),
            ),
        );
}

type ReviewScope = z.infer<typeof dto.organizationDeletionRequest> & {
    userId: string;
};
type ProofScope = z.infer<typeof dto.organizationDeletionProofRequest> & {
    userId: string;
};

export function createOrganizationDeletion({
    db,
    signingKey,
}: {
    db: ProjectOwnershipDatabase;
    signingKey: string | undefined;
}) {
    const primary = getPrimaryDatabase(db);

    function signature({
        userId,
        organizationSlugId,
        payload,
    }: {
        userId: string;
        organizationSlugId: string;
        payload: string;
    }) {
        if (!signingKey) throw httpErrors.serviceUnavailable();
        return createHmac("sha256", Buffer.from(signingKey, "hex"))
            .update(
                JSON.stringify([
                    "organization-deletion",
                    userId,
                    organizationSlugId,
                    payload,
                ]),
            )
            .digest();
    }

    function verifyProof({
        userId,
        organizationSlugId,
        reviewProof,
    }: ProofScope) {
        const [expiry, digest, suppliedSignature] = reviewProof.split(".");
        if (!expiry || !digest || !suppliedSignature)
            throw httpErrors.notFound();
        const expected = signature({
            userId,
            organizationSlugId,
            payload: `${expiry}.${digest}`,
        });
        const supplied = Buffer.from(suppliedSignature, "hex");
        if (
            supplied.length !== expected.length ||
            !timingSafeEqual(expected, supplied)
        )
            throw httpErrors.notFound();
        if (Number(expiry) <= Date.now()) throw httpErrors.gone();
        return digest;
    }

    async function review({
        userId,
        organizationSlugId,
    }: ReviewScope): Promise<z.infer<typeof dto.organizationDeletionReview>> {
        return await primary.transaction(
            async (tx) => {
                const organization = (
                    await organizationsWithCapability({
                        db: tx,
                        userId,
                        organizationSlugId,
                        capability: "organization_delete",
                    })
                ).at(0);
                if (!organization) throw httpErrors.notFound();
                const [projects] = await activeProjectCount({
                    db: tx,
                    organizationId: organization.id,
                });
                if (projects.projectCount > 0)
                    return { kind: "blocked", ...projects };
                const payload = `${String(Date.now() + reviewLifetimeMs)}.${nameDigest(organization.name)}`;
                const proof = signature({
                    userId,
                    organizationSlugId,
                    payload,
                });
                return {
                    kind: "ready",
                    name: organization.name,
                    reviewProof: `${payload}.${proof.toString("hex")}`,
                };
            },
            { isolationLevel: "repeatable read", accessMode: "read only" },
        );
    }

    async function confirm({
        userId,
        organizationSlugId,
        reviewProof,
    }: ProofScope): Promise<
        z.infer<typeof dto.organizationDeletionConfirmation>
    > {
        verifyProof({ userId, organizationSlugId, reviewProof });
        return await withProjectOwnershipTransaction({
            db,
            retrySerializationFailure: true,
            operation: async (tx) => {
                const organizationId = await lockOrganizationForDeletion({
                    tx,
                    lookup: eq(organizationTable.slugId, organizationSlugId),
                });
                const organization = (
                    await organizationsWithCapability({
                        db: tx,
                        userId,
                        organizationSlugId,
                        capability: "organization_delete",
                    })
                ).at(0);
                if (!organization) throw httpErrors.notFound();
                const [projects] = await activeProjectCount({
                    db: tx,
                    organizationId,
                });
                if (projects.projectCount > 0)
                    return { kind: "blocked", ...projects };
                // A proof can expire while waiting for the ownership locks.
                const digest = verifyProof({
                    userId,
                    organizationSlugId,
                    reviewProof,
                });
                if (digest !== nameDigest(organization.name))
                    throw httpErrors.conflict(
                        "Organization deletion review changed",
                    );
                await retireOrganization({
                    tx,
                    organizationId,
                });
                return { kind: "deleted" };
            },
        });
    }

    async function outcome({
        userId,
        organizationSlugId,
        reviewProof,
    }: ProofScope): Promise<z.infer<typeof dto.organizationDeletionOutcome>> {
        verifyProof({ userId, organizationSlugId, reviewProof });
        const organization = (
            await primary
                .select({
                    deletedAt: organizationTable.deletedAt,
                })
                .from(organizationTable)
                .where(eq(organizationTable.slugId, organizationSlugId))
        ).at(0);
        if (!organization) throw httpErrors.notFound();
        if (organization.deletedAt !== null) return { kind: "deleted" };
        return { kind: "unconfirmed" };
    }

    return { review, confirm, outcome };
}
