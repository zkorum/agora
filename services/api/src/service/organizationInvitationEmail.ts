import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    organizationInvitationTable as invitation,
    organizationTable,
} from "@/shared-backend/schema.js";

/** Every terminal transition must discard the address and release any in-flight delivery. */
export const closedInvitationDelivery = {
    recipientEmail: null,
    nextDeliveryAt: null,
    deliveryLeaseToken: null,
};

/** Call from a delivery runner with a configured frontend origin, never a request URL. */
export async function deliverNextOrganizationInvitation({
    db,
    frontendOrigin,
    deliver,
}: {
    db: PostgresJsDatabase;
    frontendOrigin: URL;
    deliver: (message: {
        to: string;
        subject: string;
        text: string;
    }) => Promise<void>;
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
    const primary = getPrimaryDatabase(db);
    const token = randomUUID();
    const job = await primary.transaction(async (tx) => {
        const row = (
            await tx
                .select({
                    id: invitation.id,
                    email: invitation.recipientEmail,
                    organization: organizationTable.displayName,
                })
                .from(invitation)
                .innerJoin(
                    organizationTable,
                    eq(organizationTable.id, invitation.organizationId),
                )
                .where(
                    and(
                        eq(invitation.status, "pending"),
                        isNull(organizationTable.deletedAt),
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
        if (!row?.email) return undefined;
        await tx
            .update(invitation)
            .set({
                deliveryLeaseToken: token,
                deliveryAttempts: sql`${invitation.deliveryAttempts} + 1`,
                nextDeliveryAt: sql`clock_timestamp() + interval '10 minutes'`,
            })
            .where(eq(invitation.id, row.id));
        return { ...row, email: row.email };
    });
    if (!job) return "idle";
    const ownsClaim = and(
        eq(invitation.id, job.id),
        eq(invitation.deliveryLeaseToken, token),
        eq(invitation.status, "pending"),
    );
    // Delivery is at-least-once if the provider accepts the email but its response
    // is lost. Repeated messages link to the same revocable, single-use offer.
    const url = new URL(`/invitations/${job.id}`, frontendOrigin.origin);
    try {
        await deliver({
            to: job.email,
            subject: "An invitation to join an organization on Agora",
            text: `You have been invited to join ${job.organization} on Agora.\n\nReview your invitation: ${url.href}\n\nSign in with the invited email to accept or decline. Opening the link does not add you to the organization.`,
        });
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
    await primary
        .update(invitation)
        .set({
            deliveryLeaseToken: null,
            nextDeliveryAt: null,
            lastSentAt: sql`clock_timestamp()`,
        })
        .where(ownsClaim);
    return "sent";
}
