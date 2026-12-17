import { httpErrors } from "@fastify/sensible";
import { dependencyCall } from "@/shared-backend/dependencyDiagnostics.js";
import {
    asc,
    and,
    eq,
    gt,
    isNotNull,
    isNull,
    lt,
    notExists,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import pLimit from "p-limit";
import { z } from "zod";
import { normalizeEmail, zodEmail } from "@/shared/types/zod-email.js";
import {
    createSnsEnvelopeSignatureVerifier,
    parseValidSnsSubscriptionUrl,
    sesEventSchema,
    snsEnvelopeSchema,
    type SesEvent,
} from "@/shared-backend/conversationEmailUpdateSnsIngress.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    organizationInvitationEmailAttemptTable as attempt,
    organizationInvitationEmailFeedbackTable as feedback,
    organizationInvitationEmailSuppressionTable as suppression,
    organizationInvitationTable as invitation,
} from "@/shared-backend/schema.js";
import { organizationInvitationEmailClaim } from "./organizationInvitationEmail.js";
import type { OrganizationInvitationSesSettings } from "./organizationInvitationEmailConfig.js";
import {
    invitationAttemptTag,
    organizationInvitationRecipientDigest,
} from "./organizationInvitationSesDelivery.js";

const uuid = z.uuid();

function feedbackRecipientDigest({
    event,
    attemptDigest,
    key,
}: {
    event: Extract<SesEvent, { eventType: "Bounce" | "Complaint" }>;
    attemptDigest: string | null;
    key: string;
}): string | undefined {
    const destinations = event.mail.destination;
    const reported =
        event.eventType === "Bounce"
            ? event.bounce.bouncedRecipients
            : event.complaint.complainedRecipients;
    // Every invitation is sent to one address. After cleanup only the signed
    // original destination can establish that address, not a forwarded mailbox.
    if (destinations !== undefined && destinations.length !== 1) return;
    const original = destinations?.at(0);
    if (attemptDigest === null && original === undefined) return;
    const address = original ?? reported.at(0)?.emailAddress;
    if (address === undefined) return attemptDigest ?? undefined;
    const recipient = zodEmail.safeParse(normalizeEmail(address));
    if (
        !recipient.success ||
        reported.some(
            ({ emailAddress }) =>
                normalizeEmail(emailAddress) !== recipient.data,
        )
    )
        return;
    const digest = organizationInvitationRecipientDigest({
        email: recipient.data,
        key,
    });
    if (attemptDigest !== null && digest !== attemptDigest) return;
    return digest;
}

export function createOrganizationInvitationFeedbackIngress({
    db,
    settings,
    verifySignature = createSnsEnvelopeSignatureVerifier(),
}: {
    db: PostgresJsDatabase;
    settings: OrganizationInvitationSesSettings;
    verifySignature?: ReturnType<typeof createSnsEnvelopeSignatureVerifier>;
}) {
    const limit = pLimit(4);
    return async (rawPayload: unknown): Promise<URL | undefined> =>
        await limit(async () => {
            const parsed = snsEnvelopeSchema.safeParse(rawPayload);
            if (!parsed.success)
                throw httpErrors.badRequest("Invalid invitation SNS envelope");
            const envelope = parsed.data;
            if (
                envelope.TopicArn !==
                settings.ORGANIZATION_INVITATION_SNS_TOPIC_ARN
            ) {
                throw httpErrors.forbidden(
                    "Unverified invitation SNS notification",
                );
            }
            await dependencyCall({
                dependency: "sns",
                operation: "VerifySignature",
                purpose: "invitation",
                run: async () => {
                    if (!(await verifySignature({ envelope }))) {
                        throw httpErrors.forbidden(
                            "Unverified invitation SNS notification",
                        );
                    }
                },
            });
            if (envelope.Type === "SubscriptionConfirmation") {
                const url = parseValidSnsSubscriptionUrl({
                    value: envelope.SubscribeURL,
                    expectedTopicArn: envelope.TopicArn,
                    expectedToken: envelope.Token,
                });
                if (
                    url?.hostname !==
                    `sns.${settings.ORGANIZATION_INVITATION_SES_REGION}.amazonaws.com`
                )
                    throw httpErrors.badRequest(
                        "Invalid invitation SNS confirmation URL",
                    );
                return url;
            }
            if (envelope.Type !== "Notification") return undefined;

            let payload: unknown;
            try {
                payload = JSON.parse(envelope.Message);
            } catch {
                throw httpErrors.badRequest("Invalid invitation SNS message");
            }
            const event = sesEventSchema.safeParse(payload);
            if (!event.success)
                throw httpErrors.badRequest("Invalid invitation SES event");
            const { mail } = event.data;
            const tags = new Map(Object.entries(mail.tags ?? {}));
            if (
                mail.sendingAccountId !==
                    settings.ORGANIZATION_INVITATION_SES_ACCOUNT_ID ||
                tags.get("ses:configuration-set")?.[0] !==
                    settings.ORGANIZATION_INVITATION_SES_CONFIGURATION_SET
            ) {
                throw httpErrors.forbidden(
                    "Unexpected invitation SES event source",
                );
            }
            const attemptId = uuid.safeParse(
                tags.get(invitationAttemptTag)?.[0],
            );
            if (!attemptId.success) return undefined;

            const kind =
                event.data.eventType === "Complaint"
                    ? "complaint"
                    : event.data.eventType === "Bounce" &&
                        event.data.bounce.bounceType === "Permanent"
                      ? "bounce"
                      : event.data.eventType === "Reject" ||
                          event.data.eventType === "Rendering Failure"
                        ? "rejected"
                        : "accepted";

            const primary = getPrimaryDatabase(db);
            // Correlate with a send we initiated before trusting the recipient.
            const matchingAttempt = (
                await primary
                    .select({ recipientDigest: attempt.recipientDigest })
                    .from(attempt)
                    .where(eq(attempt.id, attemptId.data))
            ).at(0);
            if (!matchingAttempt) return undefined;
            let recipientDigest: string | undefined;
            if (
                event.data.eventType === "Complaint" ||
                (event.data.eventType === "Bounce" && kind === "bounce")
            ) {
                recipientDigest = feedbackRecipientDigest({
                    event: event.data,
                    attemptDigest: matchingAttempt.recipientDigest,
                    key: settings.ORGANIZATION_INVITATION_SUPPRESSION_KEY,
                });
                if (recipientDigest === undefined) {
                    // A replay of an already accepted message needs no digest.
                    const duplicate = await primary
                        .select({ messageId: feedback.messageId })
                        .from(feedback)
                        .where(eq(feedback.messageId, envelope.MessageId));
                    if (duplicate.length) return undefined;
                    throw httpErrors.badRequest(
                        "Ambiguous invitation feedback recipient",
                    );
                }
            }
            await primary
                .insert(feedback)
                .values({
                    messageId: envelope.MessageId,
                    attemptId: attemptId.data,
                    kind,
                    recipientDigest,
                })
                .onConflictDoNothing();
            return undefined;
        });
}

export async function applyNextOrganizationInvitationFeedback(
    db: PostgresJsDatabase,
) {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const event = (
            await tx
                .select({
                    messageId: feedback.messageId,
                    kind: feedback.kind,
                    attemptId: attempt.id,
                    invitationId: attempt.invitationId,
                    recipientDigest: sql<
                        string | null
                    >`coalesce(${feedback.recipientDigest}, ${attempt.recipientDigest})`,
                    attemptCreatedAt: attempt.createdAt,
                })
                .from(feedback)
                .innerJoin(attempt, eq(attempt.id, feedback.attemptId))
                .where(isNull(feedback.processedAt))
                .orderBy(asc(feedback.createdAt), asc(feedback.messageId))
                .limit(1)
                .for("update", { of: feedback, skipLocked: true })
        ).at(0);
        if (!event) return false;

        if (
            event.recipientDigest !== null &&
            (event.kind === "bounce" || event.kind === "complaint")
        ) {
            await tx
                .insert(suppression)
                .values({
                    recipientDigest: event.recipientDigest,
                    reason: event.kind,
                })
                .onConflictDoNothing();
        }
        await tx
            .update(invitation)
            .set({
                deliveryLeaseToken: null,
                nextDeliveryAt: null,
                lastSentAt:
                    event.kind === "rejected"
                        ? undefined
                        : event.attemptCreatedAt,
            })
            .where(
                and(
                    organizationInvitationEmailClaim({
                        id: event.invitationId,
                        token: event.attemptId,
                    }),
                    gt(invitation.expiresAt, sql`clock_timestamp()`),
                ),
            );
        await tx
            .update(feedback)
            .set({ processedAt: sql`clock_timestamp()`, recipientDigest: null })
            .where(eq(feedback.messageId, event.messageId));
        return true;
    });
}

export async function scrubOldOrganizationInvitationAttemptDigests(
    db: PostgresJsDatabase,
) {
    const primary = getPrimaryDatabase(db);
    const old = primary.$with("old_invitation_attempts").as(
        primary
            .select({ id: attempt.id })
            .from(attempt)
            .where(
                and(
                    isNotNull(attempt.recipientDigest),
                    notExists(
                        primary
                            .select({ id: feedback.messageId })
                            .from(feedback)
                            .where(
                                and(
                                    eq(feedback.attemptId, attempt.id),
                                    isNull(feedback.processedAt),
                                ),
                            ),
                    ),
                    lt(
                        attempt.createdAt,
                        sql`statement_timestamp() - interval '30 days'`,
                    ),
                ),
            )
            .orderBy(asc(attempt.createdAt), asc(attempt.id))
            .limit(500)
            .for("update", { skipLocked: true }),
    );
    await primary
        .with(old)
        .update(attempt)
        .set({ recipientDigest: null })
        .from(old)
        .where(eq(attempt.id, old.id));
}
