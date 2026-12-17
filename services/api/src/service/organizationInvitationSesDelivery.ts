import { createHmac } from "node:crypto";
import {
    type RuntimeExtension,
    SendEmailCommand,
    SESv2Client,
    SESv2ServiceException,
} from "@aws-sdk/client-sesv2";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { identifyFailure } from "@/shared-backend/dependencyDiagnostics.js";
import {
    organizationInvitationEmailAttemptTable as attempt,
    organizationInvitationEmailFeedbackTable as feedback,
    organizationInvitationEmailSuppressionTable as suppression,
    organizationInvitationTable as invitation,
    organizationTable,
} from "@/shared-backend/schema.js";
import {
    activeInvitationSource,
    claimOrganizationInvitationEmail,
    organizationInvitationEmailClaim,
    renderOrganizationInvitationEmail,
} from "./organizationInvitationEmail.js";
import type { OrganizationInvitationSesSettings } from "./organizationInvitationEmailConfig.js";
import { normalizeEmail } from "@/shared/types/zod-email.js";

const maxAttempts = 5;
const reconciliationMinutes = 30;
export const invitationAttemptTag = "agora-invitation-attempt";

export function organizationInvitationRecipientDigest({
    email,
    key,
}: {
    email: string;
    key: string;
}) {
    return createHmac("sha256", Buffer.from(key, "hex"))
        .update(normalizeEmail(email))
        .digest("hex");
}

type SendOutcome =
    | "accepted"
    | "retryable"
    | "permanent"
    | "unknown"
    | "provider_blocked";
type SendInvitation = (
    message: ReturnType<typeof renderOrganizationInvitationEmail> & {
        attemptId: string;
    },
) => Promise<SendOutcome>;

// Check the account on every renewal. IAM scopes the role to the invitation
// identity and configuration set within that account.
function requireInvitationAccount(accountId: string): RuntimeExtension {
    return {
        configure(config) {
            const provider = config.credentials();
            config.setCredentials(async (options) => {
                try {
                    // SES caches this wrapper until renewal. Await the underlying
                    // lookup then: the Node provider's background refresh can
                    // otherwise reject outside the send's error handler.
                    const credentials =
                        typeof provider === "function"
                            ? await provider({ ...options, forceRefresh: true })
                            : provider;
                    if (credentials?.accountId === accountId)
                        return credentials;
                } catch (cause) {
                    throw new InvitationCredentialsError(
                        "Invitation workload credentials unavailable",
                        { cause },
                    );
                }
                throw new InvitationCredentialsError(
                    "Invitation workload account mismatch",
                );
            });
        },
    };
}

class InvitationCredentialsError extends Error {
    override name = "CredentialsProviderError";
}

export function createOrganizationInvitationSesSender(
    settings: OrganizationInvitationSesSettings,
    onFailure?: (error: unknown) => void,
) {
    const region = settings.ORGANIZATION_INVITATION_SES_REGION;
    const accountId = settings.ORGANIZATION_INVITATION_SES_ACCOUNT_ID;
    const client = new SESv2Client({
        region,
        extensions: [requireInvitationAccount(accountId)],
        maxAttempts: 1,
    });
    const from = settings.ORGANIZATION_INVITATION_SES_FROM_ADDRESS;
    const identity = from.slice(from.lastIndexOf("@") + 1);
    const identityArn = `arn:aws:ses:${region}:${accountId}:identity/${identity}`;

    const send: SendInvitation = async ({ to, subject, text, attemptId }) => {
        try {
            const result = await client.send(
                new SendEmailCommand({
                    FromEmailAddress: from,
                    FromEmailAddressIdentityArn: identityArn,
                    Destination: { ToAddresses: [to] },
                    ConfigurationSetName:
                        settings.ORGANIZATION_INVITATION_SES_CONFIGURATION_SET,
                    EmailTags: [
                        { Name: invitationAttemptTag, Value: attemptId },
                    ],
                    Content: {
                        Simple: {
                            Subject: { Data: subject, Charset: "UTF-8" },
                            Body: { Text: { Data: text, Charset: "UTF-8" } },
                        },
                    },
                }),
                { abortSignal: AbortSignal.timeout(15_000) },
            );
            return result.MessageId === undefined ? "unknown" : "accepted";
        } catch (error) {
            onFailure?.(
                identifyFailure({
                    error,
                    dependency: "ses",
                    region,
                    purpose: "invitation",
                    contentMode: "simple",
                    operation:
                        error instanceof InvitationCredentialsError
                            ? "ResolveCredentials"
                            : "SendEmail",
                }),
            );
            if (error instanceof InvitationCredentialsError)
                return "provider_blocked";
            switch (error instanceof Error ? error.name : undefined) {
                case "TooManyRequestsException":
                case "ThrottlingException":
                case "LimitExceededException":
                    return "retryable";
                case "MessageRejected":
                    // This path requires SES production access. An identity
                    // verification failure is a deployment fault, not a bad address.
                    return error instanceof Error &&
                        /not verified/i.test(error.message)
                        ? "provider_blocked"
                        : "permanent";
                case "AccountSuspendedException":
                case "SendingPausedException":
                case "MailFromDomainNotVerifiedException":
                case "NotFoundException":
                case "BadRequestException":
                case "AccessDeniedException":
                case "AccessDenied":
                case "ExpiredToken":
                case "UnrecognizedClientException":
                case "CredentialsProviderError":
                case "InvalidClientTokenId":
                case "SignatureDoesNotMatch":
                    return "provider_blocked";
            }
            if (error instanceof SESv2ServiceException) {
                const status = error.$metadata.httpStatusCode;
                if (status === 429) return "retryable";
                if (status === 401 || status === 403) return "provider_blocked";
            }
            // A timeout, disconnect or 5xx can hide provider acceptance.
            return "unknown";
        }
    };
    return {
        send,
        close: () => {
            client.destroy();
        },
    };
}

export async function dispatchOrganizationInvitation({
    db,
    settings,
    isPaused,
    send,
}: {
    db: PostgresJsDatabase;
    settings: OrganizationInvitationSesSettings;
    isPaused: () => boolean;
    send: SendInvitation;
}): Promise<SendOutcome | "idle" | "skipped" | "superseded" | "exhausted"> {
    if (isPaused()) return "idle";
    const primary = getPrimaryDatabase(db);
    const claim = await claimOrganizationInvitationEmail({
        db: primary,
        leaseMinutes: reconciliationMinutes,
        authorize: async ({ tx, job, token }) => {
            if (isPaused()) return "pause";
            if (job.previousLeaseToken !== null) {
                const pending = await tx
                    .select({ id: feedback.messageId })
                    .from(feedback)
                    .where(
                        and(
                            eq(feedback.attemptId, job.previousLeaseToken),
                            isNull(feedback.processedAt),
                        ),
                    )
                    .limit(1);
                if (pending.length) return "pause";
            }
            if (job.attempts >= maxAttempts) return "skip";
            const recipientDigest = organizationInvitationRecipientDigest({
                email: job.email,
                key: settings.ORGANIZATION_INVITATION_SUPPRESSION_KEY,
            });
            const blocked = await tx
                .select({ recipientDigest: suppression.recipientDigest })
                .from(suppression)
                .where(eq(suppression.recipientDigest, recipientDigest));
            if (blocked.length) return "skip";
            await tx
                .insert(attempt)
                .values({ id: token, invitationId: job.id, recipientDigest });
            return "send";
        },
    });
    if (claim.kind !== "claimed") return claim.kind;

    const { job, token } = claim;
    const ownsClaim = organizationInvitationEmailClaim({ id: job.id, token });
    const ready = await primary
        .select({ id: invitation.id })
        .from(invitation)
        .innerJoin(
            organizationTable,
            eq(invitation.organizationId, organizationTable.id),
        )
        .innerJoin(attempt, eq(attempt.id, token))
        .leftJoin(
            suppression,
            eq(suppression.recipientDigest, attempt.recipientDigest),
        )
        .where(
            and(
                ownsClaim,
                activeInvitationSource(primary),
                isNull(organizationTable.deletedAt),
                isNull(suppression.recipientDigest),
                gt(invitation.expiresAt, sql`clock_timestamp()`),
            ),
        );
    if (isPaused() || !ready.length) {
        await primary
            .update(invitation)
            .set({
                deliveryLeaseToken: null,
                deliveryAttempts: sql`${invitation.deliveryAttempts} - 1`,
                nextDeliveryAt: sql`clock_timestamp()`,
            })
            .where(ownsClaim);
        return "superseded";
    }

    const outcome = await send({
        ...renderOrganizationInvitationEmail({
            frontendOrigin: new URL(
                settings.ORGANIZATION_INVITATION_FRONTEND_ORIGIN,
            ),
            job,
        }),
        attemptId: token,
    });
    // Keep the claim through the reconciliation window. Signed feedback may
    // settle it before another attempt is authorized.
    if (outcome === "unknown") return outcome;

    if (outcome === "provider_blocked") {
        await primary
            .update(invitation)
            .set({
                deliveryLeaseToken: null,
                deliveryAttempts: sql`${invitation.deliveryAttempts} - 1`,
                nextDeliveryAt: sql`clock_timestamp() + interval '5 minutes'`,
            })
            .where(ownsClaim);
        return outcome;
    }

    const retrySeconds =
        (60 + Math.floor(Math.random() * 60)) * 2 ** job.attempts;
    const retryAt = sql`clock_timestamp() + ${retrySeconds} * interval '1 second'`;
    const result = await primary
        .update(invitation)
        .set({
            deliveryLeaseToken: null,
            nextDeliveryAt:
                outcome === "retryable" && job.attempts + 1 < maxAttempts
                    ? sql`case when ${retryAt} < ${invitation.expiresAt} then ${retryAt} end`
                    : null,
            lastSentAt:
                outcome === "accepted" ? sql`clock_timestamp()` : undefined,
        })
        .where(ownsClaim);
    if (!result.count) return "superseded";
    return outcome === "retryable" && job.attempts + 1 >= maxAttempts
        ? "exhausted"
        : outcome;
}
