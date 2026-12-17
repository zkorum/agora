import { randomUUID } from "node:crypto";
import { and, asc, eq, exists, gt, isNull, lte, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
    type ReplicaDatabase,
} from "@/shared-backend/db.js";
import {
    organizationInvitationTable as invitation,
    organizationTable,
    projectOrganizationOwnershipTable as ownership,
    projectTable,
} from "@/shared-backend/schema.js";

/** Every terminal transition must discard the address and release any in-flight delivery. */
export const closedInvitationDelivery = {
    recipientEmail: null,
    nextDeliveryAt: null,
    deliveryLeaseToken: null,
};

interface InvitationEmailJob {
    id: string;
    invitationSlugId: string;
    email: string;
    organization: string;
    attempts: number;
    previousLeaseToken: string | null;
    invitingOwnershipId: number | null;
}

export function activeInvitationSource(db: ReplicaDatabase) {
    return or(
        isNull(invitation.invitingOwnershipId),
        exists(
            db
                .select({ id: ownership.id })
                .from(ownership)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, ownership.projectId),
                )
                .where(
                    and(
                        eq(ownership.id, invitation.invitingOwnershipId),
                        eq(ownership.organizationId, invitation.organizationId),
                        isNull(ownership.deletedAt),
                        isNull(projectTable.deletedAt),
                    ),
                ),
        ),
    );
}

export async function claimOrganizationInvitationEmail({
    db,
    invitationSlugId,
    leaseMinutes,
    authorize,
}: {
    db: PostgresJsDatabase;
    invitationSlugId?: string;
    leaseMinutes: number;
    authorize?: (claim: {
        tx: PostgresTransaction;
        job: InvitationEmailJob;
        token: string;
    }) => Promise<"send" | "skip" | "pause">;
}): Promise<
    | { kind: "claimed"; job: InvitationEmailJob; token: string }
    | { kind: "idle" | "skipped" }
> {
    const primary = getPrimaryDatabase(db);
    const token = randomUUID();
    return await primary.transaction(async (tx) => {
        const row = (
            await tx
                .select({
                    id: invitation.id,
                    invitationSlugId: invitation.slugId,
                    email: invitation.recipientEmail,
                    organization: organizationTable.displayName,
                    invitingOwnershipId: invitation.invitingOwnershipId,
                    attempts: invitation.deliveryAttempts,
                    previousLeaseToken: invitation.deliveryLeaseToken,
                })
                .from(invitation)
                .innerJoin(
                    organizationTable,
                    eq(organizationTable.id, invitation.organizationId),
                )
                .where(
                    and(
                        invitationSlugId === undefined
                            ? undefined
                            : eq(invitation.slugId, invitationSlugId),
                        eq(invitation.status, "pending"),
                        isNull(organizationTable.deletedAt),
                        activeInvitationSource(tx),
                        gt(invitation.expiresAt, sql`clock_timestamp()`),
                        lte(
                            invitation.nextDeliveryAt,
                            sql`statement_timestamp()`,
                        ),
                    ),
                )
                .orderBy(asc(invitation.nextDeliveryAt), asc(invitation.id))
                .limit(1)
                .for("update", { of: invitation, skipLocked: true })
        ).at(0);
        if (!row?.email) return { kind: "idle" };
        const job = { ...row, email: row.email };
        const admission = await authorize?.({ tx, job, token });
        if (admission === "pause") return { kind: "idle" };
        if (admission === "skip") {
            await tx
                .update(invitation)
                .set({ deliveryLeaseToken: null, nextDeliveryAt: null })
                .where(eq(invitation.id, job.id));
            return { kind: "skipped" };
        }
        await tx
            .update(invitation)
            .set({
                deliveryLeaseToken: token,
                deliveryAttempts: sql`${invitation.deliveryAttempts} + 1`,
                nextDeliveryAt: sql`clock_timestamp() + ${leaseMinutes} * interval '1 minute'`,
            })
            .where(eq(invitation.id, row.id));
        return { kind: "claimed", job, token };
    });
}

export function organizationInvitationEmailClaim({
    id,
    token,
}: {
    id: string;
    token: string;
}) {
    return and(
        eq(invitation.id, id),
        eq(invitation.deliveryLeaseToken, token),
        eq(invitation.status, "pending"),
    );
}

export function renderOrganizationInvitationEmail({
    frontendOrigin,
    job,
}: {
    frontendOrigin: URL;
    job: InvitationEmailJob;
}) {
    const ownershipOffer = job.invitingOwnershipId !== null;
    const url = new URL(
        `/invitations/${ownershipOffer ? "project-ownership/" : ""}${job.invitationSlugId}`,
        frontendOrigin.origin,
    );
    if (ownershipOffer)
        return {
            to: job.email,
            subject: "An invitation to co-own a project on Agora",
            text: `${job.organization} has invited your organization to co-own a project on Agora.\n\nReview your invitation: ${url.href}\n\nSign in with the invited email. To accept, choose an organization you administer or create one. Opening this link does not grant access.`,
        };
    return {
        to: job.email,
        subject: "An invitation to join an organization on Agora",
        text: `You have been invited to join ${job.organization} on Agora.\n\nReview your invitation: ${url.href}\n\nSign in with the invited email to accept or decline. Opening the link does not add you to the organization.`,
    };
}

/** Targeted mock capture and service tests use the same claim and message as SES. */
export async function deliverNextOrganizationInvitation({
    db,
    frontendOrigin,
    deliver,
    invitationSlugId,
}: {
    db: PostgresJsDatabase;
    frontendOrigin: URL;
    invitationSlugId?: string;
    deliver: (
        message: ReturnType<typeof renderOrganizationInvitationEmail>,
    ) => Promise<void>;
}): Promise<"idle" | "sent" | "retry_scheduled" | "superseded"> {
    if (
        frontendOrigin.protocol !== "https:" ||
        frontendOrigin.username ||
        frontendOrigin.password
    ) {
        throw new Error(
            "Invitation delivery requires a trusted HTTPS frontend origin",
        );
    }
    const claim = await claimOrganizationInvitationEmail({
        db,
        invitationSlugId,
        leaseMinutes: 10,
    });
    if (claim.kind !== "claimed") return "idle";
    const { job, token } = claim;
    const primary = getPrimaryDatabase(db);
    const ownsClaim = organizationInvitationEmailClaim({ id: job.id, token });
    try {
        await deliver(
            renderOrganizationInvitationEmail({ frontendOrigin, job }),
        );
    } catch {
        const scheduled = await primary
            .update(invitation)
            .set({
                deliveryLeaseToken: null,
                nextDeliveryAt: sql`clock_timestamp() + least(${invitation.deliveryAttempts}, 12) * interval '5 minutes'`,
            })
            .where(ownsClaim);
        return scheduled.count ? "retry_scheduled" : "superseded";
    }
    const sent = await primary
        .update(invitation)
        .set({
            deliveryLeaseToken: null,
            nextDeliveryAt: null,
            lastSentAt: sql`clock_timestamp()`,
        })
        .where(ownsClaim);
    return sent.count ? "sent" : "superseded";
}
